import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";

import { GET } from "../src/app/api/quotations/[id]/pdf/route.ts";

const STALE_PDF = "%PDF-1.7 version anterior";

/** Base simulada: `storage` guarda un PDF anterior que nunca debe descargarse. */
function useDatabase({ productName = "Panel 620 W", itemsError = null, company = null, companyError = null } = {}) {
	const quotation = {
		id: "q1",
		quotation_number: "EcoCotizacion-007",
		pdf_url: "https://example.test/EcoCotizacion-007.pdf",
		project: "Cliente de prueba",
		subtotal: 20,
		total: 20,
		created_at: "2026-12-01T18:00:00Z",
		trabajo: null,
	};
	const rows = {
		quotations: { data: quotation, error: null },
		quotation_items: {
			data: [
				{ type: "product", product_name: productName, quantity: 2, unit: "pz", unit_price: 10, amount: 20, sort_order: 0 },
			],
			error: itemsError,
		},
		company_settings: { data: company, error: companyError },
	};
	const writes = [];
	globalThis.__ecotiendaSupabase = {
		from(table) {
			const query = {
				select: () => query,
				eq: () => query,
				order: () => query,
				single: () => query,
				maybeSingle: () => query,
				update(values) {
					writes.push({ table, values });
					return query;
				},
				then: (resolve, reject) => Promise.resolve(rows[table]).then(resolve, reject),
			};
			return query;
		},
		storage: {
			from: () => ({
				download: async () => ({ data: new Blob([STALE_PDF]), error: null }),
				upload: async () => ({ data: null, error: { message: "sin conexión" } }),
			}),
		},
	};
	return writes;
}

const download = () =>
	GET(new Request("https://example.test/api/quotations/q1/pdf"), {
		params: Promise.resolve({ id: "q1" }),
	});

/** Devuelve el texto dibujado; pdf-lib lo escribe en hexadecimal WinAnsi. */
function drawnText(bytes) {
	const pdf = Buffer.from(bytes);
	const latin = pdf.toString("latin1");
	let text = "";
	for (const match of latin.matchAll(/stream\r?\n/g)) {
		const start = match.index + match[0].length;
		const end = latin.indexOf("endstream", start);
		let content;
		try {
			content = inflateSync(pdf.subarray(start, end)).toString("latin1");
		} catch {
			continue;
		}
		for (const [, hex] of content.matchAll(/<([0-9A-F]+)> Tj/g)) {
			text += `${Buffer.from(hex, "hex").toString("latin1")}\n`;
		}
	}
	return text;
}

test("la descarga usa los datos actuales y no la copia guardada", async () => {
	const writes = useDatabase({ productName: "Producto recién editado" });
	const response = await download();
	assert.equal(response.status, 200);
	assert.equal(response.headers.get("Content-Type"), "application/pdf");
	assert.match(response.headers.get("Cache-Control"), /no-store/);
	assert.match(response.headers.get("Content-Disposition"), /EcoCotizacion-007\.pdf/);
	assert.match(drawnText(await response.arrayBuffer()), /recién editado/);
	assert.deepEqual(writes, [], "descargar no debe modificar la cotización");
});

test("si no se puede generar, no entrega el PDF anterior y regresa con aviso", async (t) => {
	const log = t.mock.method(console, "error", () => {});
	useDatabase({ itemsError: { code: "500" } });
	const response = await download();
	assert.equal(response.status, 303);
	assert.equal(response.headers.get("Location"), "/admin/quotations/q1?pdf=error");
	assert.equal(await response.text(), "");
	assert.equal(log.mock.callCount(), 1, "la causa debe quedar en los registros");
	assert.equal(log.mock.calls[0].arguments[1].quotationId, "q1");
});

test("un emoji o símbolo sin soporte no impide generar el PDF", async () => {
	useDatabase({ productName: "Inversor ☀️ 2 kW → techo, 5 Ω" });
	const response = await download();
	assert.equal(response.status, 200);
	const text = drawnText(await response.arrayBuffer());
	assert.match(text, /->/);
	assert.match(text, /ohm/);
	assert.doesNotMatch(text, /undefined/);
});

test("si falla la lectura de la empresa no se inventan sus datos de contacto", async (t) => {
	t.mock.method(console, "error", () => {});
	useDatabase({ companyError: { code: "500" } });
	assert.equal((await download()).status, 303);
});

test("los datos vacíos de la empresa no impiden el PDF ni se imprimen como null", async () => {
	useDatabase({
		company: { company_name: "EcoTienda", slogan: null, address: null, city: "Chihuahua", phone: null, fax: null, contact_name: null },
	});
	const response = await download();
	assert.equal(response.status, 200);
	assert.doesNotMatch(drawnText(await response.arrayBuffer()), /null/);
});
