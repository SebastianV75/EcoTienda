import assert from "node:assert/strict";
import test from "node:test";

import {
	getAgendaItemsByType,
	getAgendaItemsForMonth,
	getPendingAgendaItems,
} from "../src/features/agenda/data.ts";

const work = (id, status, appointment_at) => ({
	trabajo: { id, status, current_stage: "agenda" },
	stage: { trabajo_id: id, appointment_at, contact_name: id, work_type: "Paneles", completed_at: null, created_at: "2026-12-01" },
	bridge: { id, visit_id: id, fecha: appointment_at.slice(0, 10), titulo: id, tipo: "visita_tecnica", estado: "pendiente", created_at: "2026-12-01" },
});

/** Aplica los filtros como PostgREST, también los de la tabla unida `trabajos`. */
function useWorks(works) {
	const tables = {
		trabajos: works.map(({ trabajo }) => trabajo),
		trabajo_agenda_stage: works.map(({ stage, trabajo }) => ({ ...stage, trabajos: trabajo })),
		agenda_items: works.map(({ bridge }) => bridge),
	};
	const read = (row, path) => path.split(".").reduce((value, key) => value?.[key], row);
	// Una fecha sin hora es el inicio de ese día.
	const stamp = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
	globalThis.__ecotiendaSupabase = {
		from(table) {
			let rows = tables[table];
			const filter = (path, keep) => ((rows = rows.filter((row) => keep(read(row, path)))), query);
			const query = {
				select: () => query,
				order: () => query,
				eq: (path, value) => filter(path, (current) => current === value),
				neq: (path, value) => filter(path, (current) => current !== value),
				is: (path, value) => filter(path, (current) => current === value),
				in: (path, values) => filter(path, (current) => values.includes(current)),
				gte: (path, value) => filter(path, (current) => stamp(current) >= stamp(value)),
				lte: (path, value) => filter(path, (current) => stamp(current) <= stamp(value)),
				lt: (path, value) => filter(path, (current) => stamp(current) < stamp(value)),
				then: (resolve, reject) => Promise.resolve({ data: rows, error: null }).then(resolve, reject),
			};
			return query;
		},
	};
}

test("un trabajo archivado no sale en el calendario, los pendientes ni las visitas", async () => {
	useWorks([
		work("activo", "open", "2026-12-10T10:00:00Z"),
		work("archivado", "archived", "2026-12-10T11:00:00Z"),
	]);
	const ids = (items) => items.map((item) => item.id);
	assert.deepEqual(ids(await getAgendaItemsForMonth(2026, 12)), ["activo"]);
	assert.deepEqual(ids(await getPendingAgendaItems()), ["activo"]);
	assert.ok(!ids(await getAgendaItemsByType("visita_tecnica")).includes("archivado"));
});

test("una cita del último día del mes conserva su hora en el calendario", async () => {
	useWorks([
		work("ultimo", "open", "2026-12-31T15:00:00Z"),
		work("siguiente", "open", "2027-01-01T00:00:00Z"),
	]);
	const items = await getAgendaItemsForMonth(2026, 12);
	assert.deepEqual(items.map((item) => item.id), ["ultimo"]);
	assert.equal(items[0].appointment_at, "2026-12-31T15:00:00Z");
});
