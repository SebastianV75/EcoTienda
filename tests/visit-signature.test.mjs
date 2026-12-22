import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync } from "node:zlib";

import { clampToCanvas, hasSignatureInk, strokeLength } from "../src/features/documents/signature-ink.ts";
import { saveVisitaPanelesAction } from "../src/features/trabajos/visita-paneles-actions.ts";

/** PNG RGBA como el que produce el lienzo; `ink` son los píxeles negros. */
function canvasPng(ink) {
	const width = 40;
	const height = 20;
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = 8;
	header[9] = 6;
	const raw = Buffer.alloc((width * 4 + 1) * height);
	for (let x = 0; x < ink; x++) raw[1 + x * 4 + 3] = 255;
	const chunk = (type, data) => {
		const out = Buffer.alloc(12 + data.length);
		out.writeUInt32BE(data.length, 0);
		out.write(type, 4);
		data.copy(out, 8);
		return out;
	};
	const png = Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(raw)),
		chunk("IEND", Buffer.alloc(0)),
	]);
	return `data:image/png;base64,${png.toString("base64")}`;
}

/** La base rechaza el acceso: llegar a ella significa que la firma se aceptó. */
async function save(signature) {
	let reachedDatabase = false;
	globalThis.__ecotiendaSupabase = new Proxy({}, {
		get(_target, key) {
			if (key === "then") return undefined;
			reachedDatabase = true;
			throw new Error("base");
		},
	});
	const form = new FormData();
	form.set("trabajo_id", "t1");
	form.set("execution_date_date", "2026-12-22");
	form.set("signature", signature);
	const result = await saveVisitaPanelesAction({ error: null, success: null }, form).catch(() => null);
	return { error: result?.error ?? null, reachedDatabase };
}

test("la visita rechaza una firma en blanco antes de guardar", async () => {
	const { error, reachedDatabase } = await save(canvasPng(0));
	assert.match(error, /firma está en blanco/);
	assert.equal(reachedDatabase, false);
});

test("la visita acepta una firma dibujada, o ninguna", async () => {
	for (const signature of [canvasPng(30), ""]) {
		const { error, reachedDatabase } = await save(signature);
		assert.equal(reachedDatabase, true, "debe pasar la validación y llegar a guardar");
		assert.doesNotMatch(error ?? "", /firma/);
	}
});

test("un toque sin trazo no cuenta como firma", () => {
	assert.equal(hasSignatureInk(0), false);
	assert.equal(hasSignatureInk(strokeLength({ x: 10, y: 10 }, { x: 12, y: 11 })), false);
	assert.equal(hasSignatureInk(strokeLength({ x: 10, y: 10 }, { x: 90, y: 60 })), true);
});

test("un trazo que sale del recuadro no cuenta como firma", () => {
	const canvas = { width: 800, height: 400 };
	const from = clampToCanvas({ x: 798, y: 200 }, canvas);
	const to = clampToCanvas({ x: 1400, y: 200 }, canvas);
	assert.deepEqual(to, { x: 800, y: 200 });
	assert.equal(hasSignatureInk(strokeLength(from, to)), false);
});
