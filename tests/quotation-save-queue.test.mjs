import assert from "node:assert/strict";
import test from "node:test";

import { createQuotationSaveQueue } from "../src/features/quotations/quotation-save-queue.ts";

function fakeBackend() {
	const calls = [];
	let created = 0;
	return {
		calls,
		save: async (id) => {
			calls.push(id);
			await new Promise((resolve) => setTimeout(resolve, 5));
			return { quotationId: id ?? `quotation-${++created}` };
		},
	};
}

test("guardar mientras el autoguardado crea la cotización no la duplica", async () => {
	const enqueue = createQuotationSaveQueue(null);
	const { calls, save } = fakeBackend();

	const results = await Promise.all([enqueue(save), enqueue(save), enqueue(save)]);

	assert.deepEqual(calls, [null, "quotation-1", "quotation-1"]);
	assert.deepEqual(new Set(results.map((r) => r.quotationId)), new Set(["quotation-1"]));
});

test("un guardado fallido no bloquea la cola ni pierde el id", async () => {
	const enqueue = createQuotationSaveQueue("quotation-7");
	const { calls, save } = fakeBackend();

	await assert.rejects(enqueue(async () => {
		throw new Error("sin red");
	}));
	await enqueue(async () => undefined);
	await enqueue(save);

	assert.deepEqual(calls, ["quotation-7"]);
});
