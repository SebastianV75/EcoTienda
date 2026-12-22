import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import { withDraftsClearedOnExit } from "../src/features/trabajos/visit-draft-sign-out.ts";
import {
	classifyVisitActionError,
	clearVisitDrafts,
	collectDraftValues,
	purgeVisitDrafts,
	readSignOutMark,
	readVisitDraft,
	saveOpenVisitDraft,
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

const redirectError = (url) => Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;push;${url};307;` });

/** Ejecuta la acción envuelta con un `localStorage` que tiene dos borradores y un dato ajeno. */
async function exitWith(action) {
	const storage = fakeStorage({ ajeno: "se queda" });
	writeVisitDraft(storage, visitDraftKey("u1", "visita-paneles", "t1"), { signature: "data:image/png;base64,AA" });
	writeVisitDraft(storage, visitDraftKey("u2", "cambio-220", "t2"), { notes: "x" });
	globalThis.window = { localStorage: storage };
	const drafts = () => Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key) => key.includes(":visit-draft:")).length;
	let during;
	try {
		await withDraftsClearedOnExit(async () => {
			during = drafts();
			return action();
		})().catch(() => {});
		return { during, after: drafts(), mark: readSignOutMark(storage), other: storage.getItem("ajeno") };
	} finally {
		delete globalThis.window;
	}
}

test("cerrar sesión quita los borradores de todas las personas y nada más", async () => {
	for (const url of ["/auth/sign-in", "/auth/sign-in?reset=1", "/auth/sign-in?activated=1"]) {
		const result = await exitWith(() => { throw redirectError(url); });
		assert.equal(result.during, 0, "se quitan antes de llamar al servidor");
		assert.equal(result.after, 0);
		assert.equal(result.other, "se queda");
		assert.ok(result.mark, "avisa a los formularios abiertos en otras pestañas");
	}
});

test("si la sesión no se cerró, los borradores vuelven", async () => {
	const offline = await exitWith(() => { throw new TypeError("Failed to fetch"); });
	const rejected = await exitWith(() => ({ error: "La contraseña es muy corta." }));
	for (const result of [offline, rejected]) {
		assert.equal(result.during, 0);
		assert.equal(result.after, 2);
		assert.equal(result.mark, null);
	}
});

test("cada cierre de sesión cambia la marca, y deshacerlo recupera la anterior", () => {
	const storage = fakeStorage();
	clearVisitDrafts(storage, "1");
	assert.equal(readSignOutMark(storage), "1");
	const restore = clearVisitDrafts(storage, "2");
	assert.equal(readSignOutMark(storage), "2");
	restore();
	assert.equal(readSignOutMark(storage), "1");
});

test("un formulario abierto antes de cerrar sesión no vuelve a guardar su borrador", () => {
	const storage = fakeStorage();
	const key = visitDraftKey("u1", "visita-paneles", "t1");
	const save = (openedMark, changed = true) => saveOpenVisitDraft(storage, key, { notes: "x" }, { openedMark, changed });
	const openedMark = readSignOutMark(storage);
	assert.equal(save(openedMark, false), true);
	assert.equal(readVisitDraft(storage, key), null, "sin cambios no reescribe");
	assert.equal(save(openedMark), true);
	assert.ok(readVisitDraft(storage, key));
	clearVisitDrafts(storage);
	assert.equal(save(openedMark), false);
	assert.equal(save(openedMark, false), false);
	assert.equal(readVisitDraft(storage, key), null);
	assert.equal(save(readSignOutMark(storage)), true, "un formulario nuevo sí guarda");
	const component = readFileSync(new URL("../src/features/trabajos/components/visit-draft.tsx", import.meta.url), "utf8");
	assert.match(component, /saveOpenVisitDraft\(/);
	assert.doesNotMatch(component, /writeVisitDraft|setItem/, "solo guarda por la función que revisa la marca");
});

test("un intento fallido no deshace otro cierre de sesión que sí terminó", () => {
	const storage = fakeStorage();
	const key = visitDraftKey("u1", "visita-paneles", "t1");
	writeVisitDraft(storage, key, { notes: "x" });
	const restoreFailed = clearVisitDrafts(storage);
	clearVisitDrafts(storage);
	const mark = readSignOutMark(storage);
	restoreFailed();
	assert.equal(readVisitDraft(storage, key), null);
	assert.equal(readSignOutMark(storage), mark);
});

test("la marca se escribe antes de borrar, y un almacenamiento lleno no impide el borrado", () => {
	const key = visitDraftKey("u1", "visita-paneles", "t1");
	const storage = fakeStorage();
	writeVisitDraft(storage, key, { notes: "x" });
	const { removeItem } = storage;
	storage.removeItem = (name) => {
		assert.ok(readSignOutMark(storage), "la marca ya está puesta");
		removeItem(name);
	};
	clearVisitDrafts(storage);
	assert.equal(readVisitDraft(storage, key), null);

	const full = fakeStorage();
	writeVisitDraft(full, key, { notes: "x" });
	const put = full.setItem;
	full.setItem = (name, value) => {
		if (full.length) throw new Error("QuotaExceededError");
		put(name, value);
	};
	clearVisitDrafts(full);
	assert.equal(readVisitDraft(full, key), null);
	assert.ok(readSignOutMark(full), "la marca cabe después de borrar");
});

test("ninguna pantalla cierra la sesión sin quitar los borradores", () => {
	const src = new URL("../src/", import.meta.url);
	const allowed = {
		signOutAction: ["components/sign-out-form.tsx", "features/auth/actions.ts"],
		"auth.signOut": ["features/auth/actions.ts", "features/auth/reset-password-actions.ts", "features/auth/set-password-actions.ts"],
	};
	const files = readdirSync(src, { recursive: true }).filter((name) => /\.tsx?$/.test(name));
	for (const [call, expected] of Object.entries(allowed)) {
		const found = files.filter((name) => readFileSync(new URL(name, src), "utf8").includes(call));
		assert.deepEqual(found.sort(), expected, call);
	}
	for (const form of ["reset", "set"]) {
		const source = readFileSync(new URL(`features/auth/${form}-password-form.tsx`, src), "utf8");
		assert.match(source, /savePassword = withDraftsClearedOnExit\(/);
		assert.match(source, /useActionState\(\s*savePassword\b/);
	}
});
