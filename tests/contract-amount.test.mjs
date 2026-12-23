import assert from "node:assert/strict";
import test from "node:test";

import { GET } from "../src/app/api/trabajos/[id]/contrato/route.ts";
import {
	getContractAmount,
	isContractOutdated,
} from "../src/features/documents/contract-amount.ts";

test("con la venta abierta, el contrato exige el total vigente de la cotización", () => {
	const open = { isClosed: false, agreedAmount: 1000 };
	assert.deepEqual(getContractAmount({ ...open, quotationTotal: 1000 }), { status: "ok", amount: 1000 });
	const stale = getContractAmount({ ...open, quotationTotal: 1500 });
	assert.equal(stale.status, "stale");
	assert.match(stale.error, /cambió de \$1,000\.00 a \$1,500\.00\. Confirma la venta/);
	assert.equal(getContractAmount({ ...open, quotationTotal: null }).status, "unknown");
});

test("una venta cerrada conserva su monto acordado aunque la cotización cambie", () => {
	assert.deepEqual(
		getContractAmount({ isClosed: true, agreedAmount: 900, quotationTotal: 1500 }),
		{ status: "ok", amount: 900 },
	);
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
		trabajos: { venta_completed_at: null },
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
