import assert from "node:assert/strict";
import test from "node:test";
import { crc32, deflateSync } from "node:zlib";

import { GET } from "../src/app/api/trabajos/[id]/contrato/route.ts";
import SigningPage from "../src/app/firma/[token]/page.tsx";
import { GET as readContract, POST as sign } from "../src/app/api/firma/[token]/route.ts";
import { DELETE as revokeLink, GET as linkState, POST as createLink } from "../src/app/api/trabajos/[id]/firma/route.ts";
import {
	getContractAmount,
	isContractOutdated,
	needsNewSignature,
} from "../src/features/documents/contract-amount.ts";
import { hashSigningToken } from "../src/features/documents/contract-signing.ts";

/** PNG de 3x3 con todos los puntos del mismo gris. */
function drawSignature(gray) {
	const chunk = (type, data) => {
		const out = Buffer.alloc(12 + data.length);
		out.writeUInt32BE(data.length, 0);
		out.write(type, 4);
		data.copy(out, 8);
		out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
		return out;
	};
	const header = Buffer.from([0, 0, 0, 3, 0, 0, 0, 3, 8, 6, 0, 0, 0]);
	const row = Buffer.from([0, ...Array(3).fill([gray, gray, gray, 255]).flat()]);
	const png = Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(Buffer.concat([row, row, row]))),
		chunk("IEND", Buffer.alloc(0)),
	]);
	return `data:image/png;base64,${png.toString("base64")}`;
}
const drawnSignature = drawSignature(0);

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
function useSigningLink({ total, status = "open", saleError = null, links }) {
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
		// Del más nuevo al más viejo, como los pide la ruta.
		contract_signing_requests: links?.map((row) => ({ ...link, ...row })) ?? [link],
	};
	const writes = [];
	const client = {
		from(table) {
			let found = [rows[table]].flat();
			const query = {
				eq: (column, value) => {
					if (column === "status") found = found.filter((row) => row.status === value);
					return query;
				},
				update: (values) => (writes.push(["update", values.status]), query),
				insert: (values) => (writes.push(["insert", values.contract_snapshot.agreedAmount]), query),
				maybeSingle: async () => ({ data: found[0] ?? null, error: table === "trabajo_sale_stage" ? saleError : null }),
				then: (resolve, reject) => Promise.resolve({ error: null }).then(resolve, reject),
			};
			for (const method of ["select", "order", "limit"]) query[method] = () => query;
			return query;
		},
		storage: { from: () => ({ download: async (path) => ({ data: new Blob([path]) }), upload: async () => ({ error: { message: "llegó a guardar" } }) }) },
	};
	globalThis.__ecotiendaSupabaseAdmin = client;
	globalThis.__ecotiendaSupabase = client;
	return writes;
}

function signRequest(signature = drawnSignature) {
	return new Request("https://example.test", {
		method: "POST",
		body: JSON.stringify({ signerName: "Ana Prueba", consent: true, signature }),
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

test("un contrato firmado solo se repite si ya hay otro monto confirmado", () => {
	assert.equal(needsNewSignature(1000, { status: "ok", amount: 1500 }), true);
	assert.equal(needsNewSignature(1000, { status: "ok", amount: 1000 }), false);
	assert.equal(needsNewSignature(1000, { status: "stale", error: "" }), false);
	assert.equal(needsNewSignature(1000, { status: "inactive", error: "" }), false);
	assert.equal(needsNewSignature(1000, { status: "unknown", error: "" }), false);
});

test("un contrato firmado con otro monto se puede volver a firmar sin perder el primero", async () => {
	const params = { params: Promise.resolve({ id: "t1" }) };
	const create = () => createLink(new Request("https://example.test", { method: "POST" }), params);
	const read = (query = "") => linkState(new Request(`https://example.test/${query}`), params);
	const signed = { status: "signed", signed_pdf_path: "t1/primero.pdf", signer_name: "Ana Prueba", signed_at: "2026-12-02T10:00:00Z" };
	const signedLinks = [signed];

	let writes = useSigningLink({ total: 1000, links: signedLinks });
	assert.equal((await create()).status, 409);
	assert.deepEqual(writes, []);
	assert.equal((await (await read()).json()).signed.outdated, false);

	writes = useSigningLink({ total: 1500, links: signedLinks });
	const { signed: old } = await (await read()).json();
	assert.deepEqual([old.outdated, old.amount], [true, 1000]);
	assert.equal((await create()).status, 200);
	assert.deepEqual(writes, [["insert", 1500]]);

	// Con el enlace nuevo enviado, el primero todavía se descarga.
	useSigningLink({ total: 1500, links: [{ contract_snapshot: { clientName: "Ana Prueba", agreedAmount: 1500 } }, signed] });
	assert.equal((await (await read()).json()).request.status, "pending");
	assert.equal(await (await read("?download=1")).text(), "t1/primero.pdf");
	assert.equal((await create()).status, 409);
});

/** Una tabla de enlaces de verdad: filtra, cambia filas y solo acepta un pendiente. */
function useLinkTable(links, { total = 1000 } = {}) {
	useSigningLink({ total });
	const client = globalThis.__ecotiendaSupabaseAdmin;
	const from = client.from;
	let reads = 0;
	const hooks = { afterRead: () => {} };
	const addDefaults = (link) => ({
		trabajo_id: "t1", status: "pending", expires_at: new Date(Date.now() + 86400000).toISOString(),
		contract_snapshot: { clientName: "Ana Prueba", agreedAmount: 1000 }, ...link,
	});
	const rows = links.map(addDefaults);
	client.from = (table) => {
		if (table !== "contract_signing_requests") return from(table);
		let found = rows;
		let change = null;
		const run = () => {
			if (change) for (const row of found) Object.assign(row, change);
			return found[0] ? structuredClone(found[0]) : null;
		};
		const query = {
			select: () => query, limit: () => query,
			order: () => ((found = found.toReversed()), query),
			eq: (column, value) => ((found = found.filter((row) => row[column] === value)), query),
			update: (values) => ((change = values), query),
			insert: async (values) => {
				if (rows.some((row) => row.status === "pending")) return { error: { code: "23505" } };
				rows.push(addDefaults({ id: `nuevo${rows.length}`, ...values }));
				return { error: null };
			},
			maybeSingle: async () => {
				const data = run();
				if (!change) hooks.afterRead(++reads);
				return { data, error: null };
			},
			then: (resolve, reject) => Promise.resolve({ data: run(), error: null }).then(resolve, reject),
		};
		return query;
	};
	return { rows, hooks };
}

const revoke = (requestId) =>
	revokeLink(new Request(`https://example.test/?request=${requestId}`, { method: "DELETE" }), { params: Promise.resolve({ id: "t1" }) });
const statuses = (rows) => rows.map((row) => row.status);

test("revocar desde una pestaña vieja no cancela el enlace nuevo de otra persona", async () => {
	const { rows } = useLinkTable([{ id: "viejo", status: "revoked" }, { id: "nuevo" }]);
	const refused = await revoke("viejo");
	assert.equal(refused.status, 409);
	assert.match((await refused.json()).error, /ya no estaba activo/);
	assert.deepEqual(statuses(rows), ["revoked", "pending"]);
	assert.equal((await revoke("nuevo")).status, 200);
	assert.deepEqual(statuses(rows), ["revoked", "revoked"]);
});

test("revocar un enlace que el cliente ya firmó lo dice y no cambia nada", async () => {
	const { rows } = useLinkTable([{ id: "s1", status: "signed" }]);
	const refused = await revoke("s1");
	assert.equal(refused.status, 409);
	assert.match((await refused.json()).error, /ya firmó/);
	assert.deepEqual(statuses(rows), ["signed"]);
});

test("dos personas que reemplazan un enlace viejo a la vez dejan un solo enlace, y sirve", async () => {
	const { rows, hooks } = useLinkTable([{ id: "viejo" }], { total: 1500 });
	const create = () => createLink(new Request("https://example.test", { method: "POST" }), { params: Promise.resolve({ id: "t1" }) });
	// La otra persona termina cuando la primera ya leyó el enlace viejo.
	hooks.afterRead = (reads) => {
		if (reads !== 1) return;
		Object.assign(rows[0], { status: "revoked" });
		rows.push({ ...rows[0], id: "de-otra-persona", status: "pending" });
	};
	const answer = await create();
	assert.equal(answer.status, 409);
	assert.match((await answer.json()).error, /Ya existe un enlace de firma activo/);
	assert.deepEqual(statuses(rows), ["revoked", "pending"]);
});

test("consultar el estado vence solo el enlace que se leyó, no uno nuevo", async () => {
	const { rows, hooks } = useLinkTable([{ id: "viejo", expires_at: new Date(Date.now() - 1000).toISOString() }]);
	hooks.afterRead = (reads) => {
		if (reads !== 1) return;
		Object.assign(rows[0], { status: "expired" });
		rows.push({ ...rows[0], id: "de-otra-persona", status: "pending" });
	};
	const answer = await linkState(new Request("https://example.test"), { params: Promise.resolve({ id: "t1" }) });
	assert.equal((await answer.json()).request.id, "viejo");
	assert.deepEqual(statuses(rows), ["expired", "pending"]);
});

/**
 * Un enlace por firmar, con Storage y con `claim_contract_signing_request` como en la base
 * (contract-signing.db.test.mjs prueba la función real). `hooks.claim` corta la conexión.
 */
function openLinkForSigning(link = {}) {
	// eslint-disable-next-line react-hooks/rules-of-hooks -- es un ayudante de estas pruebas, no un hook
	const { rows, hooks } = useLinkTable([{ id: "s1", token_hash: hashSigningToken("abc"), signed_pdf_path: null, ...link }]);
	const files = new Map();
	const client = globalThis.__ecotiendaSupabaseAdmin;
	client.storage = {
		from: () => ({
			upload: async (path, pdf) => {
				const error = files.has(path) ? { message: "The resource already exists" } : null;
				if (!error) files.set(path, Buffer.from(pdf));
				await hooks.afterUpload?.();
				return { error };
			},
			remove: async (paths) => (paths.forEach((path) => files.delete(path)), { error: null }),
			download: async (path) => (files.has(path) ? { data: new Blob([files.get(path)]), error: null } : { data: null, error: { message: "Object not found" } }),
		}),
	};
	const claim = async (_name, args) => {
		const row = rows.find((found) => found.token_hash === args.p_token_hash && found.status === "pending" && new Date(found.expires_at) > new Date());
		if (!row) return { data: null, error: { code: "P0001", message: "invalid_or_used_token" } };
		Object.assign(row, { status: "signed", signature_sha256: args.p_signature_sha256, signed_pdf_path: args.p_signed_pdf_path });
		return { data: row, error: null };
	};
	client.rpc = (name, args) => (hooks.claim ? hooks.claim(() => claim(name, args)) : claim(name, args));
	return { rows, hooks, files, client };
}

const connectionLost = { data: null, error: { code: "", message: "TypeError: fetch failed" } };
const linkParams = { params: Promise.resolve({ token: "abc" }) };
const signLink = (signature) => sign(signRequest(signature), linkParams);
async function assertSignedPdfDownloads({ rows, files }) {
	assert.equal(rows[0].status, "signed");
	assert.deepEqual([...files.keys()], [rows[0].signed_pdf_path]);
	const pdf = await readContract(new Request("https://example.test"), linkParams);
	assert.equal(pdf.status, 200);
	assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), files.get(rows[0].signed_pdf_path));
}

test("si la firma se guarda pero se pierde la respuesta, el PDF se conserva", async () => {
	const state = openLinkForSigning();
	state.hooks.claim = async (claim) => (await claim(), connectionLost);
	assert.equal((await signLink()).status, 200);
	await assertSignedPdfDownloads(state);
});

test("si tampoco se puede comprobar cómo quedó, no se borra nada y reintentar lo confirma", async () => {
	const state = openLinkForSigning();
	const { from } = state.client;
	state.hooks.claim = async (claim) => {
		await claim();
		state.client.from = () => {
			const query = { select: () => query, eq: () => query, maybeSingle: async () => connectionLost };
			return query;
		};
		return connectionLost;
	};
	assert.equal((await signLink()).status, 503);
	// Sin conexión con la base no se dice que el enlace venció.
	assert.equal((await signLink()).status, 503);
	assert.equal((await readContract(new Request("https://example.test"), linkParams)).status, 503);
	state.client.from = from;
	assert.equal((await signLink()).status, 200);
	await assertSignedPdfDownloads(state);
	// Quien no hizo esa firma no recibe un «listo».
	assert.equal((await signLink(drawSignature(90))).status, 409);
	await assertSignedPdfDownloads(state);
});

test("una firma que llega a la base después del error conserva su PDF", async () => {
	const state = openLinkForSigning();
	let late;
	state.hooks.claim = async (claim) => ((late = claim), connectionLost);
	assert.equal((await signLink()).status, 503);
	await late();
	await assertSignedPdfDownloads(state);
});

test("si el proceso se corta entre subir el PDF y registrar la firma, el enlace sigue sirviendo", async () => {
	const state = openLinkForSigning();
	state.hooks.afterUpload = () => {
		throw new Error("proceso cortado");
	};
	await assert.rejects(signLink());
	const [leftover] = state.files.keys();
	assert.equal(state.rows[0].status, "pending");
	state.hooks.afterUpload = undefined;
	assert.equal((await signLink()).status, 200);
	assert.notEqual(state.rows[0].signed_pdf_path, leftover);
	state.files.delete(leftover);
	await assertSignedPdfDownloads(state);
});

test("un enlace que ya estaba trabado por un archivo sobrante se puede firmar", async () => {
	const state = openLinkForSigning();
	state.files.set("t1/s1.pdf", Buffer.from("sobrante"));
	assert.equal((await signLink()).status, 200);
	state.files.delete("t1/s1.pdf");
	await assertSignedPdfDownloads(state);
});

for (const [name, second, statuses] of [
	["dos firmas distintas a la vez: queda una entera y la otra se rechaza", drawSignature(90), [200, 409]],
	["la misma firma enviada dos veces a la vez queda una sola vez", drawnSignature, [200, 200]],
]) {
	test(name, async () => {
		const state = openLinkForSigning();
		// Las dos suben su PDF antes de que alguna registre la firma.
		let uploads = 0;
		let bothUploaded;
		const ready = new Promise((resolve) => (bothUploaded = resolve));
		state.hooks.afterUpload = () => (++uploads === 2 && bothUploaded(), ready);
		const answers = await Promise.all([signLink(), signLink(second)]);
		assert.deepEqual(answers.map((answer) => answer.status).sort(), statuses);
		await assertSignedPdfDownloads(state);
	});
}

test("un enlace revocado o vencido no se firma, tampoco si cambia mientras se firma", async () => {
	const closed = { revoked: { status: "revoked" }, expired: { expires_at: new Date(Date.now() - 1000).toISOString() } };
	for (const change of Object.values(closed)) {
		const before = openLinkForSigning(change);
		assert.equal((await signLink()).status, 410);
		assert.equal(before.files.size, 0);

		const during = openLinkForSigning();
		during.hooks.afterUpload = () => void Object.assign(during.rows[0], change);
		assert.equal((await signLink()).status, 410);
		assert.notEqual(during.rows[0].status, "signed");
		assert.equal(during.files.size, 0);
	}
});

test("si se pierde la conexión y otra firma ya ganó, solo se borra el archivo propio", async () => {
	const state = openLinkForSigning();
	assert.equal((await signLink(drawSignature(90))).status, 200);
	Object.assign(state.rows[0], { status: "pending" });
	state.hooks.claim = async () => (Object.assign(state.rows[0], { status: "signed" }), connectionLost);
	assert.equal((await signLink()).status, 409);
	await assertSignedPdfDownloads(state);
});

test("quien recarga la página después de firmar ve que quedó, y sin conexión no se le dice que el enlace ya no sirve", async () => {
	const open = async () => (await SigningPage(linkParams)).props.children.at(-1).props.signed;
	const { rows, client } = openLinkForSigning();
	assert.equal(await open(), false);
	await signLink();
	assert.equal(await open(), true);
	Object.assign(rows[0], { status: "revoked" });
	await assert.rejects(open(), /NEXT_NOT_FOUND/);
	client.from = () => {
		const query = { select: () => query, eq: () => query, maybeSingle: async () => connectionLost };
		return query;
	};
	await assert.rejects(open(), /No se pudo consultar/);
});
