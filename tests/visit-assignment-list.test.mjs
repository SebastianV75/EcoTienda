import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// Exercise the actual loader and its filters against a query recorder, without
// network access, privileged keys, or persistent data.
const dataSource = readFileSync(new URL("../src/features/trabajos/data.ts", import.meta.url), "utf8")
	.replace('import { cache } from "react";', 'const cache = (fn) => fn;')
	.replace('import { createSupabaseServerClient } from "@/lib/supabase/server";', 'const createSupabaseServerClient = async () => globalThis.__visitListClient;')
	.replace('"@/lib/business-date"', JSON.stringify(new URL("../src/lib/business-date.ts", import.meta.url).href))
	.replace('"@/lib/pagination"', JSON.stringify(new URL("../src/lib/pagination.ts", import.meta.url).href))
	.replaceAll('"@/types/trabajo"', JSON.stringify(new URL("../src/types/trabajo.ts", import.meta.url).href))
	.replace('"./visit-contact"', JSON.stringify(new URL("../src/features/trabajos/visit-contact.ts", import.meta.url).href));
const compiled = ts.transpileModule(dataSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { getTrabajosForList, getTrabajosPage } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

function mockClient(rows, respond) {
	const calls = [];
	return {
		calls,
		from(table) {
			const query = { table, filters: [], selection: "" };
			calls.push(query);
			const builder = {
				select(selection) { query.selection = selection; return builder; },
				eq(...args) { query.filters.push(["eq", ...args]); return builder; },
				neq(...args) { query.filters.push(["neq", ...args]); return builder; },
				gte(...args) { query.filters.push(["gte", ...args]); return builder; },
				lt(...args) { query.filters.push(["lt", ...args]); return builder; },
				in(...args) { query.filters.push(["in", ...args]); return builder; },
				or(...args) { query.filters.push(["or", ...args]); return builder; },
				order() { return builder; },
				range(...args) { query.range = args; return builder; },
				maybeSingle() { return Promise.resolve({ data: { full_name: "Nombre repetido" }, error: null }); },
				then(resolve) { if (respond && table === "trabajos") return Promise.resolve(respond(query)).then(resolve); return Promise.resolve({ data: table === "trabajos" ? rows : rows.map(row => ({ trabajo_id: row.id })), error: null }).then(resolve); },
			};
			return builder;
		},
	};
}

const fixture = (id, workerId) => ({
	id, current_stage: "visita", status: "open", intake_name: "Cliente de ejemplo",
	intake_address_text: "Domicilio inicial", intake_phone: "6140000000", created_at: "2026-10-08",
	agenda: { assignee_worker_id: workerId, assignee_name: "Nombre repetido", contact_phone: "6560000000", address_text: "Domicilio Agenda" },
});

test("strict technician listing filters by assigned ID and excludes homonyms, null assignment and reassigned rows", async () => {
	const client = mockClient([fixture("own", "tech-1"), fixture("homonym", "tech-2"), fixture("legacy", null)]);
	globalThis.__visitListClient = client;
	const result = await getTrabajosForList({ assignee_worker_id: "tech-1" }, { strictAssignee: true });
	assert.deepEqual(result.map(row => row.id), ["own"]);
	assert.equal(result[0].visit_contact.phone, "6560000000");
	assert.equal(result[0].visit_contact.address, "Domicilio Agenda");
	const stageQuery = client.calls.find(call => call.table === "trabajo_agenda_stage");
	assert.deepEqual(stageQuery.filters, [["eq", "assignee_worker_id", "tech-1"]]);
	assert.equal(client.calls.some(call => call.table === "workers"), false);
	assert.equal(client.calls.some(call => call.filters.some(filter => filter[0] === "or")), false);
	assert.match(client.calls.find(call => call.table === "trabajos").selection, /contact_phone/);
});

test("strict contact listing with missing assignee cannot return contacts", async () => {
	const client = mockClient([fixture("other", "tech-2")]);
	globalThis.__visitListClient = client;
	assert.deepEqual(await getTrabajosForList({}, { strictAssignee: true }), []);
	assert.deepEqual(client.calls, []);
});

test("administrative list retains legacy name filtering", async () => {
	const client = mockClient([fixture("legacy", null)]);
	globalThis.__visitListClient = client;
	const result = await getTrabajosForList({ assignee_worker_id: "tech-1" });
	assert.deepEqual(result.map(row => row.id), ["legacy"]);
	assert.equal(client.calls.some(call => call.table === "workers"), true);
	assert.deepEqual(client.calls.filter(call => call.table === "trabajo_agenda_stage").at(-1).filters, [["or", "assignee_worker_id.eq.tech-1,assignee_name.eq.Nombre repetido"]]);
});

test("the date filter covers whole business days, not UTC days", async () => {
	const client = mockClient([]);
	globalThis.__visitListClient = client;
	await getTrabajosForList({ from: "2026-12-31", to: "2026-12-31" });
	// 31 de diciembre completo en Chihuahua, incluida la noche (ya 1 de enero en UTC).
	assert.deepEqual(
		client.calls[0].filters.filter(([, column]) => column === "created_at"),
		[
			["gte", "created_at", "2026-12-31T06:00:00.000Z"],
			["lt", "created_at", "2027-01-01T06:00:00.000Z"],
		],
	);
});

test("the admin list asks for one page and keeps the full total", async () => {
	const client = mockClient([], () => ({ data: [fixture("a", null)], error: null, count: 405 }));
	globalThis.__visitListClient = client;
	const result = await getTrabajosPage({}, 2);
	assert.deepEqual(client.calls[0].range, [24, 47]);
	assert.equal(result.total, 405);
	assert.equal(result.page, 2);
});

test("a page past the end falls back to the first one", async () => {
	const client = mockClient([], ({ range }) => range[0] > 0
		? { data: null, error: { code: "PGRST103" }, count: null }
		: { data: [fixture("a", null)], error: null, count: 1 });
	globalThis.__visitListClient = client;
	const result = await getTrabajosPage({}, 99);
	assert.deepEqual([result.page, result.total, result.items.length], [1, 1, 1]);
});

test("the technician list is not paginated", async () => {
	const client = mockClient([fixture("own", "tech-1")]);
	globalThis.__visitListClient = client;
	await getTrabajosForList({ assignee_worker_id: "tech-1" }, { strictAssignee: true });
	assert.equal(client.calls.some(call => call.range), false);
});
