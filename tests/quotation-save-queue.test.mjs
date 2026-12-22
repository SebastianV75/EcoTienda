import assert from "node:assert/strict";
import test from "node:test";

import { createQuotationSaveQueue } from "../src/features/quotations/quotation-save-queue.ts";

function fakeBackend() {
	const calls = [];
	let created = 0;
	return {
		calls,
		save: async ({ quotationId: id }) => {
			calls.push(id);
			await new Promise((resolve) => setTimeout(resolve, 5));
			return { quotationId: id ?? `quotation-${++created}` };
		},
	};
}

test("guardar mientras el autoguardado crea la cotización no la duplica", async () => {
	const enqueue = createQuotationSaveQueue({ quotationId: null, version: null });
	const { calls, save } = fakeBackend();

	const results = await Promise.all([enqueue(save), enqueue(save), enqueue(save)]);

	assert.deepEqual(calls, [null, "quotation-1", "quotation-1"]);
	assert.deepEqual(new Set(results.map((r) => r.quotationId)), new Set(["quotation-1"]));
});

test("un guardado fallido no bloquea la cola ni pierde el id", async () => {
	const enqueue = createQuotationSaveQueue({ quotationId: "quotation-7", version: "v1" });
	const { calls, save } = fakeBackend();

	await assert.rejects(enqueue(async () => {
		throw new Error("sin red");
	}));
	await enqueue(async () => undefined);
	await enqueue(save);

	assert.deepEqual(calls, ["quotation-7"]);
});

test("cada guardado recibe la versión que dejó el anterior, también si falló", async () => {
	const enqueue = createQuotationSaveQueue({ quotationId: "q1", version: "v1" });
	const seen = [];
	const saveAs = (result) => async ({ version }) => {
		seen.push(version);
		return result;
	};
	await enqueue(saveAs({ quotationId: "q1", version: "v2" }));
	await enqueue(saveAs({ version: "v3" }));
	await enqueue(saveAs({ quotationId: "q1" }));
	await enqueue(saveAs(undefined));
	assert.deepEqual(seen, ["v1", "v2", "v3", "v3"]);
});
