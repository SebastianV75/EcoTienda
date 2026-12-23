import assert from "node:assert/strict";
import test from "node:test";

import { savePanelesSolaresAction } from "../src/features/trabajos/paneles-solares-actions.ts";
import { saveVisitaAmpliarAction } from "../src/features/trabajos/visita-ampliar-actions.ts";
import { saveVisitaMinisplitAction } from "../src/features/trabajos/visita-minisplit-actions.ts";
import { saveVisitaPanelesAction } from "../src/features/trabajos/visita-paneles-actions.ts";

const forms = {
	"visita-paneles": saveVisitaPanelesAction,
	"visita-minisplit": saveVisitaMinisplitAction,
	"paneles-solares": savePanelesSolaresAction,
	"visita-ampliar": saveVisitaAmpliarAction,
};

/** Guarda la visita y devuelve lo que se manda a la base. */
async function savedVisit(action, fields) {
	let saved;
	const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null, error: null }) };
	globalThis.__ecotiendaSupabase = {
		from: () => query,
		rpc: async (_name, { p_visit }) => {
			saved = p_visit;
			// Detiene la acción aquí: la cotización tiene sus propias pruebas.
			return { error: { message: "alto", code: "TEST" } };
		},
	};
	const form = new FormData();
	form.set("trabajo_id", "t1");
	form.set("execution_date_date", "2026-12-22");
	for (const [name, value] of Object.entries(fields)) form.set(name, value);
	await action({ error: null, success: null }, form);
	return saved;
}

for (const [name, action] of Object.entries(forms)) {
	test(`${name}: guarda la dirección escrita y, aparte, las coordenadas`, async () => {
		const both = await savedVisit(action, { location: "28.6,-106.1", location_address: "Calle Inventada 456" });
		assert.equal(both.confirmed_address, "Calle Inventada 456");
		assert.equal(both.house_attributes.location, "28.6,-106.1");

		const typed = await savedVisit(action, { location: "", location_address: "Calle Inventada 456" });
		assert.equal(typed.confirmed_address, "Calle Inventada 456");

		const pinned = await savedVisit(action, { location: "28.6,-106.1", location_address: "" });
		assert.equal(pinned.confirmed_address, "28.6,-106.1");
	});
}
