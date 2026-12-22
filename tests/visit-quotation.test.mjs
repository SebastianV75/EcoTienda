import assert from "node:assert/strict";
import test from "node:test";

import { createQuotationFromVisita } from "../src/features/trabajos/create-quotation-from-visita.ts";
import { getVisitSaveRedirectPath } from "../src/features/trabajos/visit-save-redirect.ts";
import { getVisitQuotationStatus } from "../src/features/trabajos/visit-quotation-status.ts";
import { createVisitQuotationAction } from "../src/features/trabajos/visit-quotation-actions.ts";

const visita = {
	trabajo_id: "work-1",
	contact_name: "",
	contact_phone: "",
	confirmed_address: "Calle 5",
	interest_package: "Paneles Solares",
	quotation_type: "Paneles Solares",
	notes: "",
	house_attributes: {},
	electrical_attributes: {},
	roof_attributes: {},
	minisplit_attributes: {},
};

/** Base en memoria con las restricciones que importan aquí. */
function fakeDatabase({ trabajo = {}, quotations = [], failItems = false, failDelete = false, stageQuotation = false, raceOnInsert } = {}) {
	const tables = {
		trabajos: [
			{
				id: "work-1",
				status: "open",
				current_stage: "cotizacion",
				visita_completed_at: "2026-12-22T10:00:00Z",
				intake_name: "Cliente Inicial",
				agenda: { contact_name: "María Agenda" },
				...trabajo,
			},
		],
		trabajo_agenda_stage: [{ trabajo_id: "work-1", assignee_worker_id: "tech-1" }],
		trabajo_visita_stage: [visita],
		quotations: [...quotations],
		quotation_items: [],
		trabajo_quotation_stage: stageQuotation ? [{ trabajo_id: "work-1" }] : [],
	};
	const run = (query) => {
		const rows = tables[query.table];
		const matches = (row) => query.filters.every(([key, value]) => row[key] === value);
		if (query.insert) {
			if (query.table === "quotation_items") {
				if (failItems) return { data: null, error: { code: "XX000" } };
				rows.push(...query.insert);
				return { data: null, error: null };
			}
			raceOnInsert?.(tables);
			raceOnInsert = undefined;
			if (query.insert.supplier_name == null) return { data: null, error: { code: "23502" } };
			const taken = rows.some(
				(row) =>
					row.trabajo_id === query.insert.trabajo_id ||
					row.quotation_number === query.insert.quotation_number,
			);
			if (taken) return { data: null, error: { code: "23505" } };
			const row = { id: `quote-${rows.length + 1}`, ...query.insert };
			rows.push(row);
			return { data: row, error: null };
		}
		if (query.delete) {
			if (failDelete) return { data: null, error: { code: "XX000" } };
			tables[query.table] = rows.filter((row) => !matches(row));
			return { data: null, error: null };
		}
		return { data: rows.filter(matches), error: null };
	};
	return {
		tables,
		from(table) {
			const query = { table, filters: [] };
			const single = async () => {
				const { data, error } = run(query);
				return { data: Array.isArray(data) ? (data[0] ?? null) : data, error };
			};
			const builder = {
				select: () => builder,
				order: () => builder,
				eq: (key, value) => (query.filters.push([key, value]), builder),
				insert: (value) => ((query.insert = value), builder),
				delete: () => ((query.delete = true), builder),
				single,
				maybeSingle: single,
				then: (resolve, reject) => Promise.resolve(run(query)).then(resolve, reject),
			};
			return builder;
		},
	};
}

function use(database, user, worker) {
	globalThis.__ecotiendaSupabase = database;
	globalThis.__ecotiendaAuthUser = user;
	globalThis.__ecotiendaWorker = worker;
	return database;
}

const retry = () => {
	const formData = new FormData();
	formData.set("trabajo_id", "work-1");
	return createVisitQuotationAction({ error: null }, formData);
};
const technician = { id: "user-1", role: "technician" };
const assigned = { id: "tech-1", role: "technician", active: true };

test("the automatic quotation satisfies the required supplier column", async () => {
	const database = use(fakeDatabase());
	const result = await createQuotationFromVisita(database, visita);

	assert.deepEqual(result, { quotationId: "quote-1", error: null });
	const [quotation] = database.tables.quotations;
	assert.equal(quotation.supplier_name, "");
	assert.equal(quotation.project, "María Agenda - Paneles Solares");
	assert.equal(database.tables.quotation_items.length, 1);
});

test("creating it again returns the same quotation", async () => {
	const database = use(fakeDatabase());
	const first = await createQuotationFromVisita(database, visita);
	const second = await createQuotationFromVisita(database, visita);

	assert.equal(second.quotationId, first.quotationId);
	assert.equal(database.tables.quotations.length, 1);
	assert.equal(database.tables.quotation_items.length, 1);
});

test("a simultaneous creation for the same work is reused", async () => {
	const database = use(
		fakeDatabase({
			raceOnInsert: (tables) =>
				tables.quotations.push({ id: "winner", trabajo_id: "work-1", quotation_number: "X" }),
		}),
	);
	const result = await createQuotationFromVisita(database, visita);

	assert.deepEqual(result, { quotationId: "winner", error: null });
	assert.equal(database.tables.quotations.length, 1);
});

test("a number taken by another work is replaced by the next one", async () => {
	const database = use(
		fakeDatabase({
			raceOnInsert: (tables) =>
				tables.quotations.push({
					id: "other",
					trabajo_id: "work-2",
					quotation_number: "EcoCotizacion-001",
				}),
		}),
	);
	const result = await createQuotationFromVisita(database, visita);

	assert.equal(result.error, null);
	assert.equal(database.tables.quotations[1].quotation_number, "EcoCotizacion-002");
});

test("a failure saving products leaves no partial quotation, and a retry works", async () => {
	const database = use(fakeDatabase({ failItems: true }), technician, assigned);
	const failed = await retry();
	assert.match(failed.error, /La visita sigue guardada/);
	assert.equal(database.tables.quotations.length, 0);

	const working = use(fakeDatabase(), technician, assigned);
	assert.deepEqual(await retry(), { error: null });
	assert.deepEqual(await retry(), { error: null });
	assert.equal(working.tables.quotations.length, 1);
});

test("a quotation left without products is reported as incomplete, not as ready", async () => {
	const database = use(fakeDatabase({ failItems: true, failDelete: true }), technician, assigned);
	assert.equal(await getVisitQuotationStatus(database, "work-1", visita), "missing");
	assert.match((await retry()).error, /La visita sigue guardada/);
	assert.equal(database.tables.quotations.length, 1);
	assert.equal(await getVisitQuotationStatus(database, "work-1", visita), "incomplete");

	database.tables.quotations[0].items = [{ id: "item-1" }];
	assert.equal(await getVisitQuotationStatus(database, "work-1", visita), "ready");
});

test("a failed lookup never claims that the quotation is missing", async () => {
	const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null, error: { code: "XX000" } }) };
	assert.equal(await getVisitQuotationStatus({ from: () => query }, "work-1", visita), "unknown");
});

test("a quotation kept in the older stage record is not created again", async () => {
	const database = use(fakeDatabase({ stageQuotation: true }), technician, assigned);
	assert.equal(await getVisitQuotationStatus(database, "work-1", visita), "ready");
	assert.match((await retry()).error, /ya tiene una cotización/);
	assert.equal(database.tables.quotations.length, 0);
});

test("a technician cannot create the quotation of someone else's visit", async () => {
	const database = use(fakeDatabase(), technician, { ...assigned, id: "tech-2" });
	assert.match((await retry()).error, /técnico asignado/);
	assert.equal(database.tables.quotations.length, 0);
});

test("archived or advanced works are not quoted", async () => {
	for (const [trabajo, message] of [
		[{ status: "archived" }, /archivado/],
		[{ current_stage: "venta" }, /ya no está esperando/],
		[{ visita_completed_at: null }, /ya no está esperando/],
	]) {
		const database = use(fakeDatabase({ trabajo }), { id: "admin-1", role: "admin" });
		assert.match((await retry()).error, message);
		assert.equal(database.tables.quotations.length, 0);
	}
});

test("an admin lands on the notice when the quotation is missing", () => {
	assert.equal(
		getVisitSaveRedirectPath({ role: "admin", trabajoId: "work-1", quotationId: null }),
		"/admin/visits/work-1",
	);
	assert.equal(
		getVisitSaveRedirectPath({ role: "admin", trabajoId: "work-1", quotationId: "q" }),
		"/admin/quotations/q/edit",
	);
});
