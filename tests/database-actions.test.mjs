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

const { confirmQuotationAction, createQuotationAction, deleteQuotationAction, updateQuotationAction } = await loadActions("../src/features/quotations/actions.ts", [
	['import { generateQuotationNumber } from "./quotation-number";', "const generateQuotationNumber = async () => 'EcoCotizacion-009';"],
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

function quotationForm(items) {
	const form = new FormData();
	form.set("quotation_id", "q1");
	form.set("supplier_name", "Proveedor");
	form.set("project", "Cliente");
	form.set("status", "sent");
	form.set("items", JSON.stringify(items));
	return form;
}

/** Solo expone `rpc`: cualquier escritura directa a una tabla hace fallar la prueba. */
function setRpcClient(response) {
	const calls = [];
	globalThis.__deleteTestClient = {
		from: (table) => assert.fail(`Acceso directo a ${table}`),
		rpc: async (name, params) => {
			calls.push({ name, params });
			return response;
		},
	};
	return calls;
}

const panel = { type: "product", product_name: "Panel", quantity: 2, unit: "pz", unit_price: 10 };

test("editar una cotización guarda datos y productos en una sola llamada atómica", async () => {
	const calls = setRpcClient({ data: "q1", error: null });
	assert.deepEqual(await updateQuotationAction({ error: null }, quotationForm([panel])), {
		error: null,
		success: true,
		quotationId: "q1",
	});
	assert.equal(calls.length, 1);
	assert.equal(calls[0].name, "save_quotation_draft");
	assert.equal(calls[0].params.p_quotation_id, "q1");
	assert.equal(calls[0].params.p_status, "sent");
	assert.equal(calls[0].params.p_items[0].product_name, "Panel");
});

test("si falla la edición atómica se informa el error", async () => {
	setRpcClient({ data: null, error: { code: "22023" } });
	const result = await updateQuotationAction({ error: null }, quotationForm([panel]));
	assert.match(result.error, /datos anteriores no cambiaron/);
	assert.equal(result.success, undefined);
});

test("si se pierde la respuesta no se afirma que nada cambió", async () => {
	setRpcClient({ data: null, error: { code: "", message: "TypeError: fetch failed" } });
	const result = await updateQuotationAction({ error: null }, quotationForm([panel]));
	assert.match(result.error, /No se pudo confirmar/);
	assert.doesNotMatch(result.error, /no cambiaron/);
});

test("editar no llama a la base si los productos son inválidos", async () => {
	const calls = setRpcClient({ data: "q1", error: null });
	const result = await updateQuotationAction(
		{ error: null },
		quotationForm([{ ...panel, quantity: 0 }]),
	);
	assert.ok(result.error);
	assert.equal(calls.length, 0);
});

function newQuotationForm(items = [panel]) {
	const form = quotationForm(items);
	form.delete("quotation_id");
	return form;
}

test("crear una cotización guarda datos y productos en una sola llamada atómica", async () => {
	const calls = setRpcClient({ data: "q9", error: null });
	assert.deepEqual(await createQuotationAction({ error: null }, newQuotationForm()), {
		error: null,
		success: true,
		quotationId: "q9",
	});
	assert.equal(calls.length, 1);
	assert.equal(calls[0].name, "save_quotation_draft");
	assert.equal(calls[0].params.p_quotation_id, null);
	assert.equal(calls[0].params.p_quotation_number, "EcoCotizacion-009");
	assert.equal(calls[0].params.p_status, "draft");
	assert.equal(calls[0].params.p_items[0].product_name, "Panel");
});

test("al crear, cada fallo de la base se explica sin afirmar de más", async () => {
	const cases = [
		[{ code: "22023", message: "x" }, /No se guardó ningún dato/],
		[{ code: "", message: "TypeError: fetch failed" }, /No se pudo confirmar/],
		[{ code: "23505", message: 'violates "quotations_quotation_number_key"' }, /al mismo tiempo/],
		[{ code: "23505", message: 'violates "quotations_one_per_trabajo_idx"' }, /ya tiene una cotización/],
	];
	for (const [error, expected] of cases) {
		setRpcClient({ data: null, error });
		const result = await createQuotationAction({ error: null }, newQuotationForm());
		assert.match(result.error, expected);
		assert.equal(result.success, undefined);
	}
});

test("una venta confirmada en la noche queda con el día del negocio", async (t) => {
	// 31 de diciembre, 20:30 en Chihuahua: en UTC ya es 1 de enero.
	t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-01T02:30:00Z") });
	const rows = {
		quotations: { data: { id: "q1", subtotal: 20, status: "sent" }, count: 1 },
		quotation_items: { data: [{ amount: 20 }] },
		trabajos: { data: { current_stage: "cotizacion", visita_completed_at: "2026-12-30T18:00:00Z" }, count: 1 },
	};
	const sales = [];
	globalThis.__deleteTestClient = {
		from(table) {
			const query = {
				select: () => query,
				eq: () => query,
				single: () => query,
				update: () => query,
				upsert(values) {
					sales.push(values);
					return query;
				},
				then: (resolve, reject) =>
					Promise.resolve({ data: null, error: null, ...rows[table] }).then(resolve, reject),
			};
			return query;
		},
	};
	const form = new FormData();
	form.set("quotation_id", "q1");
	form.set("trabajo_id", "t1");
	assert.equal((await confirmQuotationAction({ error: null }, form))?.error ?? null, null);
	assert.equal(sales.length, 1);
	assert.equal(sales[0].confirmed_on, "2026-12-31");
});
