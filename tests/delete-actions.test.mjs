import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

async function loadActions(path, stubs) {
	let source = readFileSync(new URL(path, import.meta.url), "utf8")
		.replace('import { revalidatePath } from "next/cache";', "const revalidatePath = () => {};")
		.replace('import { redirect } from "next/navigation";', "const redirect = () => {};")
		.replace('import { requireRole } from "@/features/auth/session";', "const requireRole = async () => ({ role: 'admin' });")
		.replace('import { createSupabaseServerClient } from "@/lib/supabase/server";', "const createSupabaseServerClient = async () => globalThis.__deleteTestClient;");
	for (const [from, to] of stubs) {
		assert.ok(source.includes(from), `Falta el import: ${from}`);
		source = source.replace(from, to);
	}
	const { outputText } = ts.transpileModule(source, {
		compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
	});
	return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}

const moduleUrl = (path) => JSON.stringify(new URL(path, import.meta.url).href);

const { deleteQuotationAction } = await loadActions("../src/features/quotations/actions.ts", [
	['import { generateQuotationNumber } from "./quotation-number";', ""],
	['import { generateAndSavePDF } from "./pdf-generator";', ""],
	['"./quotation-items"', moduleUrl("../src/features/quotations/quotation-items.ts")],
]);
const { deleteTrabajoAction } = await loadActions("../src/features/trabajos/actions.ts", [
	['import { hasSupabaseEnv } from "@/lib/env";', "const hasSupabaseEnv = () => true;"],
	['"./visita-action-helpers"', moduleUrl("../src/features/trabajos/visita-action-helpers.ts")],
	['"./rules"', moduleUrl("../src/features/trabajos/rules.ts")],
]);

/** `respond(table, operation)` devuelve lo mismo que PostgREST: sin `count` si no se pide. */
function useClient(respond) {
	const deletes = [];
	globalThis.__deleteTestClient = {
		from(table) {
			let operation = "select";
			const query = {
				select: () => query,
				eq: () => query,
				limit: () => query,
				maybeSingle: () => query,
				delete() {
					operation = "delete";
					deletes.push(table);
					return query;
				},
				then: (resolve, reject) =>
					Promise.resolve({ data: null, error: null, count: null, ...respond(table, operation) }).then(resolve, reject),
			};
			return query;
		},
	};
	return deletes;
}

test("eliminar una cotización con venta no borra nada", async () => {
	const deletes = useClient((table) =>
		table === "trabajo_sale_stage" ? { data: { trabajo_id: "t1" } } : {},
	);
	const result = await deleteQuotationAction({ error: null }, "q1");
	assert.match(result.error, /vinculada a una venta/);
	assert.deepEqual(deletes, []);
});

test("si la base rechaza borrar la cotización, los productos no se tocan", async () => {
	const deletes = useClient((table) =>
		table === "quotations" ? { error: { code: "23503" } } : {},
	);
	const result = await deleteQuotationAction({ error: null }, "q1");
	assert.match(result.error, /vinculada a una venta/);
	assert.deepEqual(deletes, ["quotations"]);
});

test("eliminar una cotización sin venta funciona", async () => {
	useClient((table) => (table === "quotations" ? { data: { id: "q1" } } : {}));
	assert.deepEqual(await deleteQuotationAction({ error: null }, "q1"), {
		error: null,
		success: true,
	});
});

test("eliminar un trabajo informa éxito aunque count sea null", async () => {
	useClient((table, operation) => {
		if (table !== "trabajos") return {};
		return { data: operation === "delete" ? [{ id: "t1" }] : { id: "t1" } };
	});
	assert.deepEqual(await deleteTrabajoAction({ error: null, success: false }, "t1"), {
		error: null,
		success: true,
	});
});

test("eliminar un trabajo informa error si no se borró ninguna fila", async () => {
	useClient((table, operation) => {
		if (table !== "trabajos") return {};
		return { data: operation === "delete" ? [] : { id: "t1" } };
	});
	const result = await deleteTrabajoAction({ error: null, success: false }, "t1");
	assert.equal(result.success, false);
	assert.match(result.error, /no pudo ser eliminado/);
});
