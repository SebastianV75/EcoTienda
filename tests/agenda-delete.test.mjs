import assert from "node:assert/strict";
import test from "node:test";

import { deleteAgendaItemAction } from "../src/features/agenda/actions.ts";

function useTrabajo(trabajo) {
	const deletes = [];
	globalThis.__ecotiendaSupabase = {
		from(table) {
			let data = table === "trabajos" ? { id: "t1", ...trabajo } : { trabajo_id: "t1" };
			const query = {
				select: () => query,
				eq: () => query,
				maybeSingle: () => query,
				delete() {
					deletes.push(table);
					data = null;
					return query;
				},
				then: (resolve, reject) => Promise.resolve({ data, error: null }).then(resolve, reject),
			};
			return query;
		},
	};
	return deletes;
}

function form() {
	const data = new FormData();
	data.set("id", "t1");
	return data;
}

for (const current_stage of ["cotizacion", "venta", "descargables"]) {
	test(`la agenda no borra un trabajo que ya está en ${current_stage}`, async () => {
		const deletes = useTrabajo({ current_stage, visita_completed_at: "2026-12-02" });
		await assert.rejects(deleteAgendaItemAction(form()), /Elimínalo desde el trabajo/);
		assert.deepEqual(deletes, []);
	});
}

for (const current_stage of ["agenda", "visita"]) {
	test(`la agenda borra un trabajo en ${current_stage} sin visita guardada`, async () => {
		const deletes = useTrabajo({ current_stage, visita_completed_at: null });
		await assert.rejects(deleteAgendaItemAction(form()), /redirect:\/agenda/);
		assert.deepEqual(deletes, ["agenda_items", "trabajo_agenda_stage", "trabajos"]);
	});
}
