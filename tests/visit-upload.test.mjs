import assert from "node:assert/strict";
import test from "node:test";

import { tryUpload } from "../src/features/trabajos/visit-upload.ts";

const signal = new AbortController().signal;
const answer = (error) => tryUpload(async () => ({ error }), { signal });

test("un archivo subido, o que ya estaba por un intento anterior, cuenta como guardado", async () => {
	assert.equal(await answer(null), null);
	// Así responde Supabase Storage cuando la ruta ya existe.
	assert.equal(await answer({ status: 400, statusCode: "409", message: "The resource already exists" }), null);
});

test("un rechazo definitivo no se confunde con la falta de señal", async () => {
	assert.equal(await answer({ status: 400, statusCode: "413" }), "too-large");
	assert.equal(await answer({ status: 403 }), "denied");
	assert.equal(await answer({ status: 500, statusCode: "500" }), "signal");
	assert.equal(await tryUpload(async () => { throw new TypeError("Failed to fetch"); }, { signal }), "signal");
});

test("cancelar o agotar el tiempo detiene la petición", async () => {
	const requests = [];
	const never = (request) => { requests.push(request); return new Promise(() => {}); };
	assert.equal(await tryUpload(never, { signal, timeoutMs: 5 }), "signal");
	const attempt = new AbortController();
	const cancelled = tryUpload(never, { signal: attempt.signal });
	attempt.abort();
	assert.equal(await cancelled, "cancelled");
	assert.deepEqual(requests.map((request) => request.aborted), [true, true]);
	assert.equal(await tryUpload(never, { signal: attempt.signal }), "cancelled");
	assert.equal(requests.length, 2);
});
