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
	assert.equal(await answer({ status: 400, statusCode: "415" }), "rejected");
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

test("la subida lleva la sesión de la persona, y sin sesión no se intenta", async (t) => {
	process.env.NEXT_PUBLIC_SUPABASE_URL = "http://local.test";
	process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "clave-publica";
	const document = { cookie: "" };
	const requests = [];
	// El canal entre pestañas y la renovación de la sesión no dejarían terminar la prueba.
	const { BroadcastChannel, setInterval: startInterval } = globalThis;
	t.mock.method(globalThis, "setInterval", (...args) => startInterval(...args).unref());
	globalThis.BroadcastChannel = undefined;
	t.after(() => { globalThis.BroadcastChannel = BroadcastChannel; });
	t.mock.method(globalThis, "fetch", async (input, init) => {
		requests.push({ url: String(input), init });
		return Response.json({ Id: "1", Key: "visita-images/t1/foto.jpg" });
	});
	Object.assign(globalThis, { window: globalThis, document });
	t.after(() => { delete globalThis.window; delete globalThis.document; });
	const { createSupabaseUploadClient } = await import("../src/lib/supabase/client.ts");

	await assert.rejects(createSupabaseUploadClient(signal), /sesión/);
	assert.equal(requests.length, 0);

	const session = { access_token: "token-de-la-persona", refresh_token: "r", expires_at: Date.now() / 1000 + 3600, user: { id: "u1" } };
	document.cookie = `sb-local-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
	const attempt = new AbortController();
	const client = await createSupabaseUploadClient(attempt.signal);
	const { error } = await client.storage.from("visita-images").upload("t1/foto.jpg", new Blob(["foto"]));
	assert.equal(error, null);
	assert.equal(new Headers(requests[0].init.headers).get("authorization"), "Bearer token-de-la-persona");
	assert.equal(requests[0].init.signal, attempt.signal);
});
