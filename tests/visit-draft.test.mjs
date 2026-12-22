import assert from "node:assert/strict";
import test from "node:test";

import {
	classifyVisitActionError,
	collectDraftValues,
	purgeVisitDrafts,
	readVisitDraft,
	visitDraftKey,
	writeVisitDraft,
} from "../src/features/trabajos/visit-draft-storage.ts";

const DAY = 24 * 60 * 60 * 1000;

function fakeStorage(initial = {}) {
	const items = new Map(Object.entries(initial));
	return {
		get length() { return items.size; },
		key: (index) => [...items.keys()][index] ?? null,
		getItem: (key) => items.get(key) ?? null,
		setItem: (key, value) => void items.set(key, value),
		removeItem: (key) => void items.delete(key),
	};
}

test("el borrador guarda y lee lo capturado, fotos y firma incluidas, sin campos internos", () => {
	const storage = fakeStorage();
	const form = new FormData();
	form.set("trabajo_id", "t1");
	form.set("$ACTION_KEY", "k1");
	form.set("contact_name", "Ana Pérez");
	form.set("house_image", "https://example.test/casa.jpg");
	form.set("signature", "data:image/png;base64,AAAA");
	form.set("notes", "");
	const key = visitDraftKey("u1", "visita-paneles", "t1");
	writeVisitDraft(storage, key, collectDraftValues(form), 1000);
	assert.deepEqual(readVisitDraft(storage, key, 2000), {
		savedAt: 1000,
		values: {
			contact_name: "Ana Pérez",
			house_image: "https://example.test/casa.jpg",
			signature: "data:image/png;base64,AAAA",
		},
	});
});

test("cada persona, formulario y trabajo tiene su propio borrador", () => {
	const storage = fakeStorage();
	writeVisitDraft(storage, visitDraftKey("u1", "visita-paneles", "t1"), { notes: "x" });
	for (const other of [["u2", "visita-paneles", "t1"], ["u1", "cambio-220", "t1"], ["u1", "visita-paneles", "t2"]]) {
		assert.equal(readVisitDraft(storage, visitDraftKey(...other)), null);
	}
});

test("vaciar el formulario quita el borrador", () => {
	const storage = fakeStorage();
	writeVisitDraft(storage, "k", { notes: "x" });
	writeVisitDraft(storage, "k", {});
	assert.equal(storage.length, 0);
});

test("los borradores caducados o dañados se ignoran y se borran", () => {
	const old = visitDraftKey("u1", "cambio-220", "viejo");
	const broken = visitDraftKey("u2", "cambio-220", "roto");
	const fresh = visitDraftKey("u1", "cambio-220", "nuevo");
	const now = 100 * DAY;
	const storage = fakeStorage({ [broken]: "{no es json", ajeno: "se queda" });
	writeVisitDraft(storage, old, { notes: "x" }, now - 8 * DAY);
	writeVisitDraft(storage, fresh, { notes: "y" }, now - 6 * DAY);
	assert.equal(readVisitDraft(storage, old, now), null);
	assert.equal(readVisitDraft(storage, broken, now), null);
	assert.equal(readVisitDraft(storage, fresh, now - 30 * DAY), null, "fecha futura");
	purgeVisitDrafts(storage, now);
	assert.deepEqual([storage.key(0), storage.key(1), storage.length].sort(), [2, "ajeno", fresh].sort());
});

test("solo un redirect fuera del acceso cuenta como visita guardada", () => {
	const redirectTo = (url) => ({ digest: `NEXT_REDIRECT;push;${url};307;` });
	assert.equal(classifyVisitActionError(redirectTo("/admin/visits/t1")), "saved");
	assert.equal(classifyVisitActionError(redirectTo("/admin/quotations/q1/edit")), "saved");
	assert.equal(classifyVisitActionError(redirectTo("/auth/sign-in")), "redirect");
	assert.equal(classifyVisitActionError(redirectTo("/unauthorized")), "redirect");
	assert.equal(classifyVisitActionError(new TypeError("Failed to fetch")), "failed");
	assert.equal(classifyVisitActionError({ digest: "123456" }), "failed");
});
