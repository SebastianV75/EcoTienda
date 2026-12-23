import assert from "node:assert/strict";
import test from "node:test";

import { tryUpload } from "../src/features/trabajos/visit-upload.ts";

const signal = new AbortController().signal;
const never = () => new Promise(() => {});

test("un archivo subido, o que ya estaba por un intento anterior, cuenta como guardado", async () => {
	assert.equal(await tryUpload(async () => ({ error: null }), { signal }), true);
	// Así responde Supabase Storage cuando la ruta ya existe.
	const duplicate = { status: 400, statusCode: "409", message: "The resource already exists" };
	assert.equal(await tryUpload(async () => ({ error: duplicate }), { signal }), true);
});

test("sin señal o con un rechazo, el archivo queda pendiente", async () => {
	assert.equal(await tryUpload(async () => ({ error: { status: 403, statusCode: "403" } }), { signal }), false);
	assert.equal(await tryUpload(async () => { throw new TypeError("Failed to fetch"); }, { signal }), false);
});

test("una subida que no responde termina por tiempo o al cancelarla", async () => {
	assert.equal(await tryUpload(never, { signal, timeoutMs: 5 }), false);
	const attempt = new AbortController();
	const cancelled = tryUpload(never, { signal: attempt.signal });
	attempt.abort();
	assert.equal(await cancelled, false);
	let started = false;
	assert.equal(await tryUpload(() => { started = true; return never(); }, { signal: attempt.signal }), false);
	assert.equal(started, false);
});
