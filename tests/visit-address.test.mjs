import assert from "node:assert/strict";
import test from "node:test";

import { savePanelesSolaresAction } from "../src/features/trabajos/paneles-solares-actions.ts";
import { saveVisitaAmpliarAction } from "../src/features/trabajos/visita-ampliar-actions.ts";
import { saveVisitaMinisplitAction } from "../src/features/trabajos/visita-minisplit-actions.ts";
import { saveVisitaPanelesAction } from "../src/features/trabajos/visita-paneles-actions.ts";
import { coordinatesAfterTyping } from "../src/features/trabajos/visit-location.ts";

const forms = {
	"visita-paneles": saveVisitaPanelesAction,
	"visita-minisplit": saveVisitaMinisplitAction,
	"paneles-solares": savePanelesSolaresAction,
	"visita-ampliar": saveVisitaAmpliarAction,
};

/** El punto que queda después de escribir el texto letra por letra, como en el teléfono. */
function typedAfter(suggestion, added, point) {
	let current = point;
	for (let end = 1; end <= added.length; end += 1) {
		current = coordinatesAfterTyping(suggestion + added.slice(0, end), current, suggestion);
	}
	return current;
}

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

test("escribir la dirección conserva el punto del GPS, y el de una sugerencia solo si la completa", () => {
	const point = "28.6,-106.1";
	assert.equal(coordinatesAfterTyping("Calle Inventada 456", point, ""), point);
	assert.equal(coordinatesAfterTyping("Av. Prueba 123, int. 4", point, "Av. Prueba 123"), point);
	assert.equal(coordinatesAfterTyping("Calle Inventada 456", point, "Av. Prueba 123"), "");
	assert.equal(coordinatesAfterTyping("Av. Prueba 1234", point, "Av. Prueba 123"), "");
	assert.equal(coordinatesAfterTyping("Calle 5 Lomas", point, "Calle 5"), "");
	assert.equal(typedAfter("Av. Prueba 123", " interior B", point), point);
	assert.equal(typedAfter("Av. Prueba 123", " int. 4", point), point);
	assert.equal(typedAfter("Av. Prueba 123", " Depto 2", point), point);
	assert.equal(typedAfter("Av. Prueba 123", " #4", point), point);
	assert.equal(typedAfter("Calle 5", " Norte 120", point), "");
});
