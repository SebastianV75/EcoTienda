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

const { confirmQuotationAction, createQuotationAction, deleteQuotationAction, saveDraftAction, updateQuotationAction } = await loadActions("../src/features/quotations/actions.ts", [
	['import { generateQuotationNumber } from "./quotation-number";', "const generateQuotationNumber = async () => 'EcoCotizacion-009';"],
	['"./archived-work"', moduleUrl("../src/features/quotations/archived-work.ts")],
	['"./quotation-version"', moduleUrl("../src/features/quotations/quotation-version.ts")],
	['"./quotation-items"', moduleUrl("../src/features/quotations/quotation-items.ts")],
	['"./quotation-confirmation"', moduleUrl("../src/features/quotations/quotation-confirmation.ts")],
]);
const { deleteTrabajoAction } = await loadActions("../src/features/trabajos/actions.ts", [
	['import { hasSupabaseEnv } from "@/lib/env";', "const hasSupabaseEnv = () => true;"],
	['"./visita-action-helpers"', moduleUrl("../src/features/trabajos/visita-action-helpers.ts")],
	['"./rules"', moduleUrl("../src/features/trabajos/rules.ts")],
]);

const { saveTrabajoCotizacionAction, saveTrabajoDescargablesAction, saveTrabajoVentaAction } = await loadActions("../src/features/trabajos/trabajo-stage-actions.ts", [
	['"@/features/quotations/quotation-confirmation"', moduleUrl("../src/features/quotations/quotation-confirmation.ts")],
	['"@/features/quotations/quotation-items"', moduleUrl("../src/features/quotations/quotation-items.ts")],
	['import { hasSupabaseEnv } from "@/lib/env";', "const hasSupabaseEnv = () => true;"],
	['"@/features/quotations/archived-work"', moduleUrl("../src/features/quotations/archived-work.ts")],
	['"./rules"', moduleUrl("../src/features/trabajos/rules.ts")],
]);
const { archiveTrabajoAction, restoreTrabajoAction } = await loadActions("../src/features/trabajos/archive-actions.ts", [
	['"./archive-rules"', moduleUrl("../src/features/trabajos/archive-rules.ts")],
]);
const { confirmSaleAction, markSaleAsLostAction } = await loadActions("../src/features/sales/actions.ts", [
	['"@/features/quotations/archived-work"', moduleUrl("../src/features/quotations/archived-work.ts")],
	['import { saveTrabajoVentaAction } from "@/features/trabajos/trabajo-stage-actions";', "const saveTrabajoVentaAction = (...args) => globalThis.__saveTrabajoVentaAction(...args);"],
]);

const { getSales } = await loadActions("../src/features/sales/data.ts", [
	['import { cache } from "react";', "const cache = (read) => read;"],
	['"@/features/quotations/quotation-items"', moduleUrl("../src/features/quotations/quotation-items.ts")],
]);

const { updateCompanySettingsAction } = await loadActions("../src/features/settings/actions.ts", [
	['import { hasSupabaseEnv } from "@/lib/env";', "const hasSupabaseEnv = () => true;"],
]);

globalThis.__saveTrabajoVentaAction = saveTrabajoVentaAction;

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
	const deletes = useClient((table, operation) =>
		table === "quotations" && operation === "delete" ? { error: { code: "23503" } } : {},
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

test("en un trabajo archivado no se elimina la cotización ni se cambia la venta", async () => {
	const deletes = useClient((table) => {
		if (table === "quotations") return { data: { trabajo: { status: "archived" } } };
		// Sin `update` en el cliente: si la acción intentara escribir, la prueba fallaría.
		return table === "trabajos" ? { data: { status: "archived" } } : {};
	});
	const form = new FormData();
	form.set("trabajo_id", "t1");
	assert.match((await deleteQuotationAction({ error: null }, "q1")).error, /está archivado/);
	form.set("quotation_id", "q1");
	form.set("confirmed_on", "2026-12-20");
	form.set("agreed_amount", "100");
	assert.match((await saveTrabajoVentaAction({ error: null, success: null }, form)).error, /está archivado/);
	assert.match((await markSaleAsLostAction({ error: null, success: null }, form)).error, /está archivado/);
	assert.deepEqual(deletes, []);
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
	form.set("version", "v1");
	form.set("supplier_name", "Proveedor");
	form.set("project", "Cliente");
	form.set("status", "sent");
	form.set("items", JSON.stringify(items));
	return form;
}

/**
 * Una cotización en memoria con su versión, que cambia en cada escritura. Los
 * datos y productos solo se pueden guardar con `rpc`.
 */
function setRpcClient(response, { exists = true, archived = false, saved = {} } = {}) {
	const calls = [];
	let version = 1;
	calls.version = () => `v${version}`;
	globalThis.__deleteTestClient = {
		from(table) {
			assert.ok(["quotations", "trabajos"].includes(table), `Acceso directo a ${table}`);
			const status = archived ? "archived" : "open";
			if (table === "trabajos") {
				const query = {
					select: () => query,
					eq: () => query,
					maybeSingle: async () => ({
						data: { id: "t1", status, current_stage: "cotizacion", visita_completed_at: "2026-12-01" },
						error: null,
					}),
				};
				return query;
			}
			const filters = {};
			let isUpdate = false;
			const query = {
				select: () => query,
				eq: (column, value) => ((filters[column] = value), query),
				update(values) {
					assert.deepEqual(Object.keys(values), ["pdf_url"]);
					isUpdate = true;
					return query;
				},
				maybeSingle: async () => {
					const matches =
						exists && (!filters.updated_at || filters.updated_at === `v${version}`);
					if (matches && isUpdate) version++;
					return {
						data: matches ? { updated_at: `v${version}`, trabajo: { status }, ...saved } : null,
						error: null,
					};
				},
			};
			return query;
		},
		rpc: async (name, params) => {
			calls.push({ name, params });
			if (!response.error) version++;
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
		version: calls.version(),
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
		version: calls.version(),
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

const draft = (version) => ({
	quotationId: "q1",
	version,
	supplierName: "Proveedor",
	project: "Cliente",
	items: [panel],
});

test("si dos personas abren la misma cotización, la segunda no pisa a la primera", async () => {
	const calls = setRpcClient({ data: "q1", error: null });
	const first = await updateQuotationAction({ error: null }, quotationForm([panel]));
	assert.equal(first.success, true);

	const second = await updateQuotationAction({ error: null }, quotationForm([panel]));
	assert.equal(second.success, undefined);
	assert.equal(second.conflictVersion, first.version);
	assert.match(second.error, /cambió/, "una pestaña abierta antes de esta versión también debe avisar");
	assert.equal(calls.length, 1, "el segundo guardado no debe escribir");

	const autosave = await saveDraftAction(draft("v1"));
	assert.equal(autosave.success, false);
	assert.equal(autosave.conflictVersion, first.version);
	assert.equal(calls.length, 1, "el autoguardado tampoco debe escribir");

	const accepted = await saveDraftAction(draft(second.conflictVersion));
	assert.equal(accepted.success, true, "reemplazar es posible si la persona lo elige");
});

test("dos guardados simultáneos con la misma versión: solo uno escribe", async () => {
	const calls = setRpcClient({ data: "q1", error: null });
	const results = await Promise.all([saveDraftAction(draft("v1")), saveDraftAction(draft("v1"))]);
	assert.equal(results.filter((result) => result.success).length, 1);
	assert.equal(calls.length, 1);
});

test("la cotización de un trabajo archivado no se crea, edita ni confirma", async () => {
	const calls = setRpcClient({ data: "q1", error: null }, { archived: true });
	const newForm = quotationForm([panel]);
	newForm.delete("quotation_id");
	newForm.set("trabajo_id", "t1");
	const confirmForm = new FormData();
	confirmForm.set("quotation_id", "q1");
	confirmForm.set("trabajo_id", "t1");
	const results = [
		await createQuotationAction({ error: null }, newForm),
		// Sin `trabajo_id` en el formulario: manda el trabajo guardado en la cotización.
		await updateQuotationAction({ error: null }, quotationForm([panel])),
		await saveDraftAction(draft("v1")),
		await saveDraftAction({ ...draft(undefined), quotationId: undefined, trabajoId: "t1" }),
		await confirmQuotationAction({ error: null }, confirmForm),
	];
	for (const result of results) assert.match(result.error, /está archivado/);
	assert.equal(calls.length, 0);
	assert.equal(calls.version(), "v1");
});

test("sin versión conocida no se guarda a ciegas", async () => {
	const calls = setRpcClient({ data: "q1", error: null });
	assert.equal((await saveDraftAction(draft(undefined))).conflictVersion, "v1");
	assert.equal(calls.length, 0);
});

test("si la base rechaza el guardado, se puede reintentar sin falso conflicto", async () => {
	const calls = setRpcClient({ data: null, error: { code: "22023" } });
	const failed = await updateQuotationAction({ error: null }, quotationForm([panel]));
	assert.equal(failed.version, calls.version());
});

test("editar una cotización borrada lo dice y no escribe", async () => {
	const calls = setRpcClient({ data: "q1", error: null }, { exists: false });
	const result = await updateQuotationAction({ error: null }, quotationForm([panel]));
	assert.match(result.error, /ya no existe/);
	assert.equal(calls.length, 0);
});

test("una venta confirmada en la noche queda con el día del negocio", async (t) => {
	// 31 de diciembre, 20:30 en Chihuahua: en UTC ya es 1 de enero.
	t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-01T02:30:00Z") });
	const rows = {
		quotations: { data: { id: "q1", subtotal: 20, status: "sent", supplier_name: "Solar MX" }, count: 1 },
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
				maybeSingle: () => query,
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

	rows.quotations.data.supplier_name = "";
	assert.match((await confirmQuotationAction({ error: null }, form)).error, /Falta el proveedor/);
	assert.equal(sales.length, 1);
});

/** Cliente para confirmar: `writes` guarda cada tabla que se intenta modificar. */
function setConfirmClient(rows, { changedMeanwhile = false } = {}) {
	const writes = [];
	globalThis.__deleteTestClient = {
		from(table) {
			let update = false;
			const filters = {};
			const query = {
				select: () => query,
				eq: (column, value) => ((filters[column] = value), query),
				single: () => query,
				maybeSingle: () => query,
				update(values) {
					update = true;
					writes.push([table, values]);
					return query;
				},
				upsert(values) {
					writes.push([table, values]);
					return query;
				},
				insert(values) {
					writes.push([table, values]);
					return query;
				},
				then: (resolve, reject) =>
					Promise.resolve({
						error: null,
						...rows[table],
						// Otra persona la guardó después de leerla: solo importa si se comprueba la versión.
						count: update && changedMeanwhile && filters.updated_at === "v1" ? 0 : 1,
					}).then(resolve, reject),
			};
			return query;
		},
	};
	return writes;
}

const confirmable = (items, quotation = {}) => ({
	quotations: { data: { id: "q1", subtotal: 0, total: 0, status: "draft", supplier_name: "Solar MX", updated_at: "v1", ...quotation } },
	quotation_items: { data: items },
	trabajos: { data: { status: "open", current_stage: "cotizacion", visita_completed_at: "2026-12-01" } },
});

function confirmForm() {
	const form = new FormData();
	form.set("quotation_id", "q1");
	form.set("trabajo_id", "t1");
	return form;
}

test("una cotización de $0 no se confirma y no cambia nada", async () => {
	for (const items of [[], [{ amount: 0 }], [{ amount: "0.00" }, { amount: 0 }]]) {
		const writes = setConfirmClient(confirmable(items));
		assert.match((await confirmQuotationAction({ error: null }, confirmForm())).error, /total de \$0/);
		assert.deepEqual(writes, []);
	}
	// Las antiguas pueden tener subtotal y ningún producto.
	setConfirmClient(confirmable([], { subtotal: 5000 }));
	assert.equal((await confirmQuotationAction({ error: null }, confirmForm()))?.error ?? null, null);

	const writes = setConfirmClient(confirmable([{ amount: 0.01 }]));
	assert.equal((await confirmQuotationAction({ error: null }, confirmForm()))?.error ?? null, null);
	assert.deepEqual(writes[0], ["quotations", { status: "accepted" }]);
});

test("si la cotización cambia mientras se confirma, no avanza", async () => {
	const writes = setConfirmClient(confirmable([{ amount: 20 }]), { changedMeanwhile: true });
	assert.match((await confirmQuotationAction({ error: null }, confirmForm())).error, /cambió mientras/);
	assert.deepEqual(writes.map(([table]) => table), ["quotations"]);
});

test("el formulario no acepta una cotización de $0, pero sí guarda su borrador", async () => {
	const free = { ...panel, unit_price: 0 };
	const save = (status, items) => {
		const form = quotationForm(items);
		form.set("status", status);
		return updateQuotationAction({ error: null }, form);
	};
	for (const items of [[], [free], [{ ...panel, quantity: 1, unit_price: 0.004 }]]) {
		const calls = setRpcClient({ data: "q1", error: null }, { saved: { status: "draft", total: 0 } });
		assert.match((await save("accepted", items)).error, /total de \$0/);
		assert.match((await saveDraftAction({ ...draft("v1"), status: "accepted", items })).error, /total de \$0/);
		assert.equal(calls.length, 0);
		assert.equal(calls.version(), "v1", "tampoco debe reservar la versión");
		for (const status of ["draft", "sent"]) {
			setRpcClient({ data: "q1", error: null });
			assert.equal((await save(status, items)).success, true);
		}
	}
	setRpcClient({ data: "q1", error: null }, { saved: { status: "draft", total: 0 } });
	assert.equal((await save("accepted", [panel])).success, true);
});

test("una cotización ya aceptada: la de $0 se puede editar, la que tenía total no baja a $0", async () => {
	const accepted = { ...draft("v1"), status: "accepted", items: [] };
	setRpcClient({ data: "q1", error: null }, { saved: { status: "accepted", total: 0 } });
	assert.equal((await saveDraftAction(accepted)).success, true);
	const calls = setRpcClient({ data: "q1", error: null }, { saved: { status: "accepted", total: "20.00" } });
	assert.match((await saveDraftAction(accepted)).error, /total de \$0/);
	assert.equal(calls.length, 0);
});

test("la etapa de cotización de trabajos antiguos tampoco avanza con $0", async () => {
	const writes = setConfirmClient(confirmable([]));
	const form = new FormData();
	for (const key of ["scope_summary", "terms_and_conditions", "outcome", "quotation_type", "rfc", "rpu"]) form.set(key, "x");
	form.set("trabajo_id", "t1");
	form.set("amount", "0");
	assert.match((await saveTrabajoCotizacionAction({ error: null, success: null }, form)).error, /monto mayor a \$0/);
	// Con una cotización vinculada en $0 no basta con escribir otro monto.
	form.set("amount", "500");
	assert.match((await saveTrabajoCotizacionAction({ error: null, success: null }, form)).error, /total de \$0/);
	assert.deepEqual(writes, []);

	setConfirmClient({ ...confirmable([]), quotations: { data: null } });
	assert.equal((await saveTrabajoCotizacionAction({ error: null, success: null }, form)).error, null);
});

/** Un trabajo que ya pasó a venta y cuya cotización se editó después. */
const sellable = (items, quotation = {}) => ({
	quotations: { data: { id: "q1", subtotal: 0, total: 0, status: "draft", project: "Ana", terms_and_conditions: "x", items, ...quotation } },
	trabajos: { data: { id: "t1", status: "open", current_stage: "venta", cotizacion_completed_at: "2026-12-02" } },
	trabajo_quotation_stage: { data: { trabajo_id: "t1" } },
});

function saleForm(amount, quotationTotal = amount) {
	const form = confirmForm();
	form.set("confirmed_on", "2026-12-22");
	form.set("agreed_amount", amount);
	form.set("quotation_total", quotationTotal);
	return form;
}

// Las dos pantallas que cierran una venta: el trabajo y la lista de ventas.
test("una venta no realizada sale de las ventas pendientes", async () => {
	openSaleDatabase({ sale: { agreed_amount: 1000 } });
	assert.equal((await getSales()).length, 1);
	const form = new FormData();
	form.set("trabajo_id", "t1");
	assert.equal((await markSaleAsLostAction(saleState, form)).error, null);
	assert.deepEqual(await getSales(), []);
});

for (const [route, close] of [["el trabajo", saveTrabajoVentaAction], ["la lista de ventas", confirmSaleAction]]) {
	test(`desde ${route} no se cierra una venta en $0`, async () => {
		const state = { error: null, success: null };
		// La cotización volvió a $0: no basta con escribir otro monto.
		for (const items of [[], [{ amount: "0.00" }], [{ amount: 0.004 }]]) {
			const writes = setConfirmClient(sellable(items));
			assert.match((await close(state, saleForm("500"))).error, /cotización tiene un total de \$0/);
			assert.deepEqual(writes, []);
		}
		for (const amount of ["0", "0.004"]) {
			const writes = setConfirmClient(sellable([{ amount: 500 }], { total: 500 }));
			assert.match((await close(state, saleForm(amount, "500"))).error, /venta de \$0/);
			assert.deepEqual(writes, []);
		}
	});

	test(`desde ${route} se cierra una venta con total`, async () => {
		for (const [items, subtotal] of [[[{ amount: "0.01" }], 0.01], [[], 5000]]) {
			const writes = setConfirmClient(sellable(items, { subtotal, total: subtotal }));
			const result = await close({ error: null, success: null }, saleForm("0.01", String(subtotal)));
			assert.equal(result.error, null);
			assert.deepEqual(writes.map(([table]) => table), ["trabajo_quotation_stage", "trabajo_sale_stage", "trabajos"]);
			assert.equal(writes[1][1].agreed_amount, 0.01);
			assert.equal(writes[2][1].current_stage, "descargables");
		}
	});
}

/**
 * Una base en memoria con un trabajo en venta. `onWrite(table, db)` corre después
 * de cada escritura que cambió algo, como lo haría otra persona en ese momento. Si
 * devuelve un error, la escritura queda hecha pero su respuesta se pierde. `reject`
 * da el código con el que la base rechaza la primera escritura de una tabla.
 */
function openSaleDatabase({ total = 1000, sale = null, onWrite = () => {}, canDelete = true, reject = {} } = {}) {
	const db = {
		trabajos: [{ id: "t1", status: "open", current_stage: "venta", cotizacion_completed_at: "2026-12-02", venta_completed_at: null }],
		quotations: [{ id: "q1", trabajo_id: "t1", quotation_number: "C-1", subtotal: total, total, project: "Ana", items: [{ amount: total }] }],
		trabajo_quotation_stage: [{ trabajo_id: "t1" }],
		trabajo_sale_stage: sale ? [{ trabajo_id: "t1", quotation_id: "q1", confirmed_on: "2026-12-02", notes: "", completed_at: null, ...sale }] : [],
	};
	db.setTotal = (value) => Object.assign(db.quotations[0], { subtotal: value, total: value, items: [{ amount: value }] });
	globalThis.__deleteTestClient = {
		from(table) {
			const filters = [];
			let write = null;
			let one = false;
			const filter = (test) => (filters.push(test), query);
			const query = {
				select: (columns) => {
					// Esa tabla no tiene `id`: pedirlo hace fallar la consulta entera.
					if (table === "trabajo_sale_stage") assert.doesNotMatch(columns, /\bid\b/);
					return query;
				},
				order: () => query,
				eq: (column, value) => filter((row) => row[column] === value),
				is: (column, value) => filter((row) => (row[column] ?? null) === value),
				neq: (column, value) => filter((row) => row[column] !== value),
				in: (column, values) => filter((row) => values.includes(row[column])),
				single: () => ((one = true), query),
				maybeSingle: () => ((one = true), query),
				insert: (values) => ((write = () => (db[table].length ? null : db[table].push({ ...values }) && 1)), query),
				upsert: (values) => ((write = () => (db[table][0] ? Object.assign(db[table][0], values) : db[table].push({ ...values })) && 1), query),
				update: (values) => ((write = (rows) => rows.map((row) => Object.assign(row, values)).length), query),
				delete: () => ((write = (rows) => (canDelete || (rows = []), (db[table] = db[table].filter((row) => !rows.includes(row))), rows.length)), query),
				then: (resolve, reject_) => {
					if (write && reject[table]) {
						const error = { code: reject[table] };
						delete reject[table];
						return Promise.resolve({ data: null, count: null, error }).then(resolve, reject_);
					}
					const rows = db[table].filter((row) => filters.every((test) => test(row)));
					const count = write ? write(rows) : null;
					const data = structuredClone(one ? ((write && !filters.length ? db[table] : rows)[0] ?? null) : rows);
					const lost = count ? onWrite(table, db) : null;
					if (lost instanceof Promise) return lost.then(() => ({ data, count, error: null })).then(resolve, reject_);
					if (lost) return Promise.resolve({ data: null, count: null, error: lost }).then(resolve, reject_);
					return Promise.resolve({ data, count, error: count === null && write ? { code: "23505" } : null }).then(resolve, reject_);
				},
			};
			return query;
		},
	};
	return db;
}
const saleState = { error: null, success: null };
const isOpen = (db) => db.trabajos[0].current_stage === "venta" && db.trabajos[0].venta_completed_at === null;

test("la tarjeta de ventas muestra el total vigente, no la copia de cuando se confirmó", async () => {
	openSaleDatabase({ total: 1500, sale: { agreed_amount: 1000 } });
	const [open] = await getSales();
	assert.equal(open.quotation_amount, 1500);
	assert.equal(open.confirmed_amount, 1000);
	// Una venta que ya se cerró conserva su monto.
	const database = openSaleDatabase({ total: 1500, sale: { agreed_amount: 900, completed_at: "2026-12-03" } });
	assert.equal((await getSales())[0].completed, false, "un cierre a medias sigue abierto");
	database.trabajos[0].venta_completed_at = "2026-12-03";
	const [closed] = await getSales();
	assert.equal(closed.quotation_amount, 900);
	assert.equal(closed.confirmed_amount, null);
});

for (const [route, close] of [["el trabajo", saveTrabajoVentaAction], ["la lista de ventas", confirmSaleAction]]) {
	test(`desde ${route} no se cierra con un monto que ya cambió`, async () => {
		const db = openSaleDatabase({ total: 1500, sale: { agreed_amount: 1000 } });
		const before = structuredClone(db.trabajo_sale_stage);
		const result = await close(saleState, saleForm("1000"));
		assert.match(result.error, /cambió de \$1,000\.00 a \$1,500\.00 y la venta no se cerró/);
		assert.equal(result.success, null);
		assert.equal(result.quotationTotal, 1500);
		assert.ok(isOpen(db));
		assert.deepEqual(db.trabajo_sale_stage, before);

		// Al confirmar el monto nuevo sí se cierra.
		assert.equal((await close(saleState, saleForm("1500"))).error, null);
		assert.equal(db.trabajos[0].current_stage, "descargables");
		assert.equal(db.trabajo_sale_stage[0].agreed_amount, 1500);
	});

	test(`desde ${route} una pantalla que no dice qué total mostró tampoco cierra`, async () => {
		const db = openSaleDatabase();
		const form = saleForm("1000");
		form.delete("quotation_total");
		const result = await close(saleState, form);
		assert.match(result.error, /ahora tiene un total de \$1,000\.00 y la venta no se cerró/);
		assert.ok(isOpen(db));
	});
}

test("un monto acordado distinto al de la cotización se respeta si la cotización no cambió", async () => {
	const db = openSaleDatabase({ total: 1000, sale: { agreed_amount: 1000 } });
	assert.equal((await saveTrabajoVentaAction(saleState, saleForm("900", "1000"))).error, null);
	assert.equal(db.trabajo_sale_stage[0].agreed_amount, 900);
	// Si cambió, también se avisa: el acuerdo se hizo viendo otro total.
	openSaleDatabase({ total: 1200 });
	assert.equal((await saveTrabajoVentaAction(saleState, saleForm("900", "1000"))).quotationTotal, 1200);
});

for (const table of ["trabajo_quotation_stage", "trabajo_sale_stage", "trabajos"]) {
	test(`si la cotización cambia mientras se cierra (al escribir ${table}), la venta queda abierta`, async () => {
		for (const [sale, newTotal] of [[null, 1500], [{ agreed_amount: 1000 }, 1500], [{ agreed_amount: 1000 }, 0]]) {
			let changed = false;
			const db = openSaleDatabase({
				sale,
				onWrite(written) {
					if (written === table && !changed) {
						changed = true;
						db.setTotal(newTotal);
					}
				},
			});
			const before = structuredClone(db.trabajo_sale_stage);
			const result = await confirmSaleAction(saleState, saleForm("1000"));
			assert.ok(changed);
			assert.match(result.error, newTotal ? /cambió de \$1,000\.00 a \$1,500\.00/ : /total de \$0/);
			assert.equal(result.quotationTotal, newTotal || undefined);
			assert.ok(isOpen(db));
			assert.deepEqual(db.trabajo_sale_stage, before);
		}
	});
}

test("si otra persona cierra la venta al mismo tiempo, la suya no se pierde", async () => {
	for (const table of ["trabajo_quotation_stage", "trabajo_sale_stage"]) {
		let closed = false;
		const theirs = { agreed_amount: 950, completed_at: "2026-12-22T00:00:00Z" };
		const db = openSaleDatabase({
			sale: { agreed_amount: 1000 },
			onWrite(written) {
				if (written !== table || closed) return;
				closed = true;
				Object.assign(db.trabajo_sale_stage[0], theirs);
				Object.assign(db.trabajos[0], { current_stage: "descargables", venta_completed_at: theirs.completed_at });
			},
		});
		const result = await confirmSaleAction(saleState, saleForm("1000"));
		assert.ok(result.error);
		assert.equal(result.success, null);
		assert.equal(db.trabajos[0].venta_completed_at, theirs.completed_at);
		assert.equal(db.trabajo_sale_stage[0].agreed_amount, 950);
		assert.equal(db.trabajo_sale_stage[0].completed_at, theirs.completed_at);
	}
});

const lostForm = () => {
	const form = new FormData();
	form.set("trabajo_id", "t1");
	return form;
};

test("una venta cerrada no se marca como no realizada desde una pestaña vieja", async () => {
	const db = openSaleDatabase({ sale: { agreed_amount: 1000 } });
	assert.equal((await confirmSaleAction(saleState, saleForm("1000"))).error, null);
	const closed = structuredClone(db.trabajos[0]);
	const result = await markSaleAsLostAction(saleState, lostForm());
	assert.match(result.error, /ya se cerró/);
	assert.equal(result.success, null);
	assert.deepEqual(result.closedSale, { amount: 1000, confirmedOn: "2026-12-22" });
	assert.deepEqual(db.trabajos[0], closed);
});

test("marcar como no realizada dos veces deja el mismo resultado", async () => {
	const db = openSaleDatabase({ sale: { agreed_amount: 1000 } });
	for (let i = 0; i < 2; i++) assert.equal((await markSaleAsLostAction(saleState, lostForm())).error, null);
	assert.equal(db.trabajos[0].status, "lost");
});

test("si no se pudo marcar como no realizada, no se da por hecho", async () => {
	const db = openSaleDatabase({ sale: { agreed_amount: 1000 } });
	db.trabajos[0].current_stage = "cotizacion";
	const result = await markSaleAsLostAction(saleState, lostForm());
	assert.match(result.error, /No se pudo marcar/);
	assert.equal(result.closedSale, undefined);
	assert.equal(db.trabajos[0].status, "open");
});

test("si alguien la marca como no realizada o la archiva mientras se cierra, no queda cerrada", async () => {
	for (const status of ["lost", "archived"]) {
		const db = openSaleDatabase({
			sale: { agreed_amount: 1000 },
			onWrite: (table) => void (table === "trabajo_sale_stage" && (db.trabajos[0].status = status)),
		});
		const before = structuredClone(db.trabajo_sale_stage);
		const result = await confirmSaleAction(saleState, saleForm("1000"));
		assert.match(result.error, /Otra persona cambió este trabajo/);
		assert.equal(db.trabajos[0].status, status);
		assert.ok(isOpen(db));
		assert.deepEqual(db.trabajo_sale_stage, before);
	}
});

for (const [route, close] of [["el trabajo", saveTrabajoVentaAction], ["la lista de ventas", confirmSaleAction]]) {
	test(`desde ${route}, una pestaña vieja no cierra una venta marcada como no realizada`, async () => {
		const db = openSaleDatabase({ sale: { agreed_amount: 1000 } });
		db.trabajos[0].status = "lost";
		const before = structuredClone([db.trabajos, db.trabajo_sale_stage]);
		const result = await close(saleState, saleForm("1000"));
		assert.match(result.error, /marcada como no realizada, así que no se cerró/);
		assert.equal(result.isMarkedLost, true);
		assert.deepEqual([db.trabajos, db.trabajo_sale_stage], before);
	});

	test(`desde ${route}, cerrar una venta ya cerrada dice cómo quedó`, async () => {
		openSaleDatabase({ sale: { agreed_amount: 1000 } });
		assert.equal((await close(saleState, saleForm("900", "1000"))).error, null);
		const result = await close(saleState, saleForm("1000"));
		assert.match(result.error, /ya estaba cerrada por \$900\.00/);
		assert.deepEqual(result.closedSale, { amount: 900, confirmedOn: "2026-12-22" });
	});
}

test("retomar a sabiendas una venta no realizada la cierra y quita la marca", async () => {
	const form = saleForm("1000");
	form.set("sale_status", "lost");
	const db = openSaleDatabase({ sale: { agreed_amount: 1000 } });
	db.trabajos[0].status = "lost";
	assert.equal((await saveTrabajoVentaAction(saleState, form)).error, null);
	assert.equal(db.trabajos[0].status, "open");
	assert.equal(db.trabajos[0].current_stage, "descargables");

	// Si el cierre se deshace, vuelve a quedar como no realizada.
	const undone = openSaleDatabase({ sale: { agreed_amount: 1000 }, onWrite: (table) => void (table === "trabajos" && undone.setTotal(1500)) });
	undone.trabajos[0].status = "lost";
	assert.equal((await saveTrabajoVentaAction(saleState, form)).quotationTotal, 1500);
	assert.ok(isOpen(undone));
	assert.equal(undone.trabajos[0].status, "lost");
});

test("si archivan el trabajo mientras se retoma la venta, deshacer el cierre no lo desarchiva", async () => {
	const form = saleForm("1000");
	form.set("sale_status", "lost");
	let archived = false;
	const db = openSaleDatabase({
		sale: { agreed_amount: 1000 },
		onWrite(table) {
			if (table !== "trabajos" || archived) return;
			archived = true;
			Object.assign(db.trabajos[0], { status: "archived", archived_previous_status: "open" });
			db.setTotal(1500);
		},
	});
	db.trabajos[0].status = "lost";
	assert.equal((await saveTrabajoVentaAction(saleState, form)).quotationTotal, 1500);
	assert.ok(isOpen(db));
	assert.equal(db.trabajos[0].status, "archived");
	assert.equal(db.trabajos[0].archived_previous_status, "lost");
});

test("un cierre al que le falta la fecha de la venta se puede completar", async () => {
	const db = openSaleDatabase({ sale: { agreed_amount: 1000 } });
	db.trabajos[0].venta_completed_at = "2026-12-03";
	assert.equal((await confirmSaleAction(saleState, saleForm("1000"))).error, null);
	assert.equal(db.trabajos[0].current_stage, "descargables");
	assert.ok(db.trabajo_sale_stage[0].completed_at);
});

test("si se pierde la respuesta al guardar la venta, no queda cerrada a medias", async () => {
	for (const sale of [null, { agreed_amount: 1000 }]) {
		let lost = false;
		const db = openSaleDatabase({
			sale,
			onWrite: (table) => (table === "trabajo_sale_stage" && !lost ? ((lost = true), { message: "fetch failed" }) : null),
		});
		const before = structuredClone(db.trabajo_sale_stage);
		assert.match((await confirmSaleAction(saleState, saleForm("1000"))).error, /No se pudo guardar la venta/);
		assert.ok(lost && isOpen(db));
		assert.deepEqual(db.trabajo_sale_stage, before);
	}
});

test("si la base rechaza cerrar en $0, se explica y la venta queda abierta", async () => {
	for (const [table, code, message] of [
		["trabajo_sale_stage", "ZS001", /No se puede cerrar una venta de \$0/],
		["trabajo_sale_stage", "ZS002", /cotización tiene un total de \$0/],
		["trabajos", "ZS001", /No se puede cerrar una venta de \$0/],
		["trabajos", "ZS002", /cotización tiene un total de \$0/],
	]) {
		for (const sale of [null, { agreed_amount: 1000 }]) {
			const db = openSaleDatabase({ sale, reject: { [table]: code } });
			const before = structuredClone(db.trabajo_sale_stage);
			const result = await confirmSaleAction(saleState, saleForm("1000"));
			assert.match(result.error, message);
			assert.equal(result.success, null);
			assert.ok(isOpen(db));
			assert.deepEqual(db.trabajo_sale_stage, before);
		}
	}
});

test("si los permisos no dejan borrar la venta al deshacer, queda abierta", async () => {
	const db = openSaleDatabase({ canDelete: false, onWrite: (table) => void (table === "trabajos" && db.setTotal(1500)) });
	const result = await confirmSaleAction(saleState, saleForm("1000"));
	assert.equal(result.quotationTotal, 1500);
	assert.ok(isOpen(db));
	assert.equal(db.trabajo_sale_stage[0].completed_at, null);
});

test("dos personas cierran a la vez: la segunda no pisa a la primera", async () => {
	for (const newTotal of [1000, 1500]) {
		let second;
		const db = openSaleDatabase({
			sale: { agreed_amount: 1000 },
			// La segunda entra cuando la primera guardó la venta y aún no avanza el trabajo.
			onWrite: (table) => {
				if (table !== "trabajo_sale_stage" || second) return null;
				second = saveTrabajoVentaAction(saleState, saleForm("900", "1000"));
				return second.then(() => void db.setTotal(newTotal));
			},
		});
		const first = await confirmSaleAction(saleState, saleForm("1000"));
		assert.match((await second).error, /Ya hay un cierre de esta venta en curso/);
		assert.equal(db.trabajo_sale_stage[0].agreed_amount, 1000);
		assert.equal(first.quotationTotal, newTotal === 1000 ? undefined : 1500);
		assert.equal(isOpen(db), newTotal !== 1000);
		assert.equal(db.trabajo_sale_stage[0].completed_at === null, newTotal !== 1000);
	}
});

test("un cierre que se cortó hace rato se puede retomar", async () => {
	const db = openSaleDatabase({ sale: { agreed_amount: 900, completed_at: "2026-12-03T00:00:00Z" } });
	assert.equal((await confirmSaleAction(saleState, saleForm("1000"))).error, null);
	assert.equal(db.trabajo_sale_stage[0].agreed_amount, 1000);
	assert.ok(!isOpen(db));
});

test("los datos de la empresa solo se dan por guardados si la base cambió la fila", async () => {
	const form = new FormData();
	form.set("company_name", "EcoTienda");
	form.set("payment_terms_days", "30");
	const save = (count) => {
		globalThis.__deleteTestClient = {
			from() {
				let result = { data: [{ id: "c1" }], error: null };
				const query = {
					select: () => query,
					limit: () => query,
					eq: () => query,
					update(_values, options) {
						// Como PostgREST: sin pedirlo, no hay `count`.
						result = { data: null, error: null, count: options?.count === "exact" ? count : null };
						return query;
					},
					then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
				};
				return query;
			},
		};
		return updateCompanySettingsAction({ error: null, success: false }, form);
	};
	assert.deepEqual(await save(1), { error: null, success: true });
	const blocked = await save(0);
	assert.equal(blocked.success, false);
	assert.match(blocked.error, /vuelve a entrar/);
});

test("si marcan la venta como no realizada mientras se archiva, la marca no se pierde", async () => {
	const form = new FormData();
	form.set("trabajo_id", "t1");
	const db = openSaleDatabase({ sale: { agreed_amount: 1000 } });
	db.trabajo_archive_events = [];
	const { from } = globalThis.__deleteTestClient;
	let uses = 0;
	globalThis.__deleteTestClient.from = (table) => {
		// La otra persona la marca después de la lectura y antes de la escritura.
		if (table === "trabajos" && ++uses === 2) db.trabajos[0].status = "lost";
		return from(table);
	};
	assert.match((await archiveTrabajoAction(undefined, form)).error, /Otra persona cambió este trabajo/);
	assert.equal(db.trabajos[0].status, "lost");
	assert.deepEqual(db.trabajo_archive_events, []);

	await archiveTrabajoAction(undefined, form);
	assert.equal(db.trabajos[0].status, "archived");
	assert.equal(db.trabajos[0].archived_previous_status, "lost");
	assert.equal(db.trabajo_archive_events.length, 1);
});

const archived = {
	status: "archived",
	archived_at: "2026-12-10T18:00:00Z",
	archived_by: "u1",
	archive_reason: "Cliente canceló",
	archived_previous_status: "lost",
};
function openArchivedDatabase(options) {
	const db = openSaleDatabase(options);
	Object.assign(db.trabajos[0], archived);
	db.trabajo_archive_events = [];
	const form = new FormData();
	form.set("trabajo_id", "t1");
	return { db, restore: () => restoreTrabajoAction(undefined, form) };
}
const archiveOf = ({ trabajos: [row] }) => Object.fromEntries(Object.keys(archived).map((key) => [key, row[key]]));

test("si no se puede registrar la restauración, el archivado queda como estaba y no se olvida la venta perdida", async () => {
	const { db, restore } = openArchivedDatabase({ reject: { trabajo_archive_events: "08006" } });
	assert.match((await restore()).error, /no se aplicó el cambio/);
	assert.deepEqual(archiveOf(db), archived);

	await restore();
	assert.equal(db.trabajos[0].status, "lost");
	assert.equal(db.trabajos[0].archived_at, null);
	assert.equal(db.trabajo_archive_events.length, 1);
});

test("deshacer una restauración no pisa lo que otra persona cambió, ni afirma que no pasó nada", async () => {
	let writes = 0;
	const { db, restore } = openArchivedDatabase({
		reject: { trabajo_archive_events: "08006" },
		onWrite: (table, current) => {
			// Retoman la venta justo después de restaurar el trabajo.
			if (table === "trabajos" && ++writes === 1) current.trabajos[0].status = "open";
		},
	});
	const { error } = await restore();
	assert.match(error, /Recarga la página/);
	assert.doesNotMatch(error, /no se aplicó/);
	assert.equal(db.trabajos[0].status, "open");
});

test("si la marca de venta perdida llega mientras se restaura, no se olvida", async () => {
	for (const previous of ["open", null]) {
		const { db, restore } = openArchivedDatabase();
		db.trabajos[0].archived_previous_status = previous;
		const { from } = globalThis.__deleteTestClient;
		let uses = 0;
		globalThis.__deleteTestClient.from = (table) => {
			if (table === "trabajos" && ++uses === 2) db.trabajos[0].archived_previous_status = "lost";
			return from(table);
		};
		assert.match((await restore()).error, /Inténtalo de nuevo/);
		assert.deepEqual(archiveOf(db), archived);
		await restore();
		assert.equal(db.trabajos[0].status, "lost");
	}
});

test("los descargables de un trabajo archivado no se completan desde una pestaña vieja", async () => {
	const form = new FormData();
	form.set("trabajo_id", "t1");
	const open = () => {
		const db = openSaleDatabase();
		Object.assign(db.trabajos[0], { current_stage: "descargables", venta_completed_at: "2026-12-03" });
		return db;
	};
	const db = open();
	db.trabajos[0].status = "archived";
	assert.match((await saveTrabajoDescargablesAction(saleState, form)).error, /El trabajo está archivado/);
	assert.equal(db.trabajos[0].descargables_completed_at, undefined);

	// Lo archivan, o se deshace el cierre de la venta, entre la revisión y la escritura.
	for (const change of [{ status: "archived" }, { current_stage: "venta", venta_completed_at: null }]) {
		const race = open();
		const { from } = globalThis.__deleteTestClient;
		let uses = 0;
		globalThis.__deleteTestClient.from = (table) => {
			if (++uses === 2) Object.assign(race.trabajos[0], change);
			return from(table);
		};
		assert.match((await saveTrabajoDescargablesAction(saleState, form)).error, /Recarga la página/);
		assert.equal(race.trabajos[0].descargables_completed_at, undefined);
	}

	const active = open();
	assert.equal((await saveTrabajoDescargablesAction(saleState, form)).error, null);
	assert.ok(active.trabajos[0].descargables_completed_at);
});
