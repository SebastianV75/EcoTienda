import assert from "node:assert/strict";
import test from "node:test";
import { crc32, deflateSync } from "node:zlib";

import { GET } from "../src/app/api/trabajos/[id]/contrato/route.ts";
import { GET as readContract, POST as sign } from "../src/app/api/firma/[token]/route.ts";
import { POST as createLink } from "../src/app/api/trabajos/[id]/firma/route.ts";
import {
	getContractAmount,
	isContractOutdated,
} from "../src/features/documents/contract-amount.ts";

/** PNG de 3x3 con todos los puntos negros. */
const drawnSignature = (() => {
	const chunk = (type, data) => {
		const out = Buffer.alloc(12 + data.length);
		out.writeUInt32BE(data.length, 0);
		out.write(type, 4);
		data.copy(out, 8);
		out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
		return out;
	};
	const header = Buffer.from([0, 0, 0, 3, 0, 0, 0, 3, 8, 6, 0, 0, 0]);
	const row = Buffer.from([0, ...Array(3).fill([0, 0, 0, 255]).flat()]);
	const png = Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(Buffer.concat([row, row, row]))),
		chunk("IEND", Buffer.alloc(0)),
	]);
	return `data:image/png;base64,${png.toString("base64")}`;
})();

test("con la venta abierta, el contrato exige el total vigente de la cotización", () => {
	const open = { trabajoStatus: "open", isClosed: false, agreedAmount: 1000 };
	assert.deepEqual(getContractAmount({ ...open, quotationTotal: 1000 }), { status: "ok", amount: 1000 });
	const stale = getContractAmount({ ...open, quotationTotal: 1500 });
	assert.equal(stale.status, "stale");
	assert.match(stale.error, /cambió de \$1,000\.00 a \$1,500\.00\. Confirma la venta/);
	assert.equal(getContractAmount({ ...open, quotationTotal: null }).status, "unknown");
});

test("una venta cerrada conserva su monto acordado aunque la cotización cambie", () => {
	assert.deepEqual(
		getContractAmount({ trabajoStatus: "open", isClosed: true, agreedAmount: 900, quotationTotal: 1500 }),
		{ status: "ok", amount: 900 },
	);
});

test("una venta no realizada o archivada no tiene contrato, salvo que después se cierre", () => {
	const sale = { agreedAmount: 1000, quotationTotal: 1000 };
	const status = (trabajoStatus, isClosed) => getContractAmount({ ...sale, trabajoStatus, isClosed }).status;
	assert.equal(status("lost", false), "inactive");
	assert.equal(status("lost", true), "ok");
	assert.equal(status("archived", false), "inactive");
	assert.equal(status("archived", true), "inactive");
});

test("un enlace de firma deja de servir cuando cambia su monto", () => {
	assert.equal(isContractOutdated(1000, { status: "ok", amount: 1000 }), false);
	assert.equal(isContractOutdated(1000, { status: "ok", amount: 900 }), true);
	assert.equal(isContractOutdated(1000, { status: "stale", error: "" }), true);
	// Un fallo al leer no cancela un enlace bueno.
	assert.equal(isContractOutdated(1000, { status: "unknown", error: "" }), false);
});

test("la descarga del contrato se niega mientras el monto está viejo", async () => {
	const venta = { agreed_amount: 1000, confirmed_on: "2026-12-02", completed_at: null };
	globalThis.__ecotiendaTrabajosData = { trabajoLookups: [], trabajosById: new Map([["t1", { venta }]]) };
	const rows = {
		trabajos: { status: "open", venta_completed_at: null },
		trabajo_sale_stage: venta,
		quotations: { subtotal: 1000, items: [{ amount: 1500 }] },
	};
	globalThis.__ecotiendaSupabase = {
		from(table) {
			const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: rows[table], error: null }) };
			return query;
		},
	};
	const response = await GET(new Request("https://example.test"), { params: Promise.resolve({ id: "t1" }) });
	assert.equal(response.status, 409);
	assert.match((await response.json()).error, /Confirma la venta con el monto vigente/);
});

/** Un trabajo con enlace de firma por $1,000 y la venta abierta. */
function useSigningLink({ total, status = "open", saleError = null }) {
	const venta = { agreed_amount: total, confirmed_on: "2026-12-02", completed_at: null };
	const link = {
		id: "s1", trabajo_id: "t1", status: "pending",
		expires_at: new Date(Date.now() + 86400000).toISOString(),
		contract_snapshot: { clientName: "Ana Prueba", agreedAmount: 1000 },
	};
	globalThis.__ecotiendaTrabajosData = {
		trabajoLookups: [],
		trabajosById: new Map([["t1", { intake_name: "Ana Prueba", venta, document_overrides: [] }]]),
	};
	const rows = {
		trabajos: { status, venta_completed_at: null },
		trabajo_sale_stage: venta,
		quotations: { subtotal: total, items: [{ amount: total }] },
		contract_signing_requests: link,
	};
	const writes = [];
	const client = {
		from(table) {
			const query = {
				update: (values) => (writes.push(["update", values.status]), query),
				insert: (values) => (writes.push(["insert", values.contract_snapshot.agreedAmount]), query),
				maybeSingle: async () => ({ data: rows[table] ?? null, error: table === "trabajo_sale_stage" ? saleError : null }),
				then: (resolve, reject) => Promise.resolve({ error: null }).then(resolve, reject),
			};
			for (const method of ["select", "eq", "in", "order", "limit"]) query[method] = () => query;
			return query;
		},
		storage: { from: () => ({ upload: async () => ({ error: { message: "llegó a guardar" } }) }) },
	};
	globalThis.__ecotiendaSupabaseAdmin = client;
	globalThis.__ecotiendaSupabase = client;
	return writes;
}

function signRequest() {
	return new Request("https://example.test", {
		method: "POST",
		body: JSON.stringify({ signerName: "Ana Prueba", consent: true, signature: drawnSignature }),
	});
}

test("el cliente solo firma si el monto sigue vigente y se pudo comprobar", async () => {
	const params = { params: Promise.resolve({ token: "abc" }) };
	useSigningLink({ total: 1500 });
	assert.equal((await sign(signRequest(), params)).status, 410);
	useSigningLink({ total: 1000, saleError: { message: "sin conexión" } });
	assert.equal((await sign(signRequest(), params)).status, 503);
	// Con el monto vigente pasa la revisión y llega a guardar el PDF.
	useSigningLink({ total: 1000 });
	assert.equal((await sign(signRequest(), params)).status, 500);
});

test("crear un enlace reemplaza al que quedó con otro monto, no al vigente", async () => {
	const create = () => createLink(new Request("https://example.test", { method: "POST" }), { params: Promise.resolve({ id: "t1" }) });
	let writes = useSigningLink({ total: 1500 });
	assert.equal((await create()).status, 200);
	assert.deepEqual(writes, [["update", "revoked"], ["insert", 1500]]);
	writes = useSigningLink({ total: 1000 });
	assert.equal((await create()).status, 409);
	assert.deepEqual(writes, []);
});

for (const status of ["lost", "archived"]) {
	test(`el enlace de un trabajo ${status} no se abre, no se firma ni se vuelve a crear`, async () => {
		const params = { params: Promise.resolve({ token: "abc" }) };
		const writes = useSigningLink({ total: 1000, status });
		assert.equal((await readContract(new Request("https://example.test"), params)).status, 404);
		const signed = await sign(signRequest(), params);
		assert.equal(signed.status, 410);
		assert.match((await signed.json()).error, /ya no está disponible/);
		const created = await createLink(new Request("https://example.test", { method: "POST" }), { params: Promise.resolve({ id: "t1" }) });
		assert.equal(created.status, 409);
		assert.deepEqual(writes, []);
	});
}
