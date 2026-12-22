/** Lo capturado en un formulario de visita, por nombre de campo. */
export type VisitDraftValues = Record<string, string>;

export type VisitDraft = { savedAt: number; values: VisitDraftValues };

type DraftStorage = Pick<
	Storage,
	"getItem" | "setItem" | "removeItem" | "key" | "length"
>;

const PREFIX = "ecotienda:visit-draft:";

/** Cambia al cerrar sesión. No lleva datos de nadie. */
const SIGN_OUT_KEY = "ecotienda:visit-drafts-cleared";

/** Contienen datos del cliente: no se quedan en el equipo indefinidamente. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CLOCK_MARGIN_MS = 60 * 60 * 1000;

/** El usuario va en la clave para no mostrar el borrador de otra persona. */
export function visitDraftKey(userId: string, form: string, trabajoId: string) {
	return `${PREFIX}${userId}:${form}:${trabajoId}`;
}

/** Campos con algo capturado; los vacíos y los internos no forman un borrador. */
export function collectDraftValues(
	entries: Iterable<[string, FormDataEntryValue]>,
): VisitDraftValues {
	const values: VisitDraftValues = {};
	for (const [name, value] of entries) {
		if (typeof value !== "string" || !value.trim()) continue;
		if (name === "trabajo_id" || name.startsWith("$")) continue;
		values[name] = value;
	}
	return values;
}

function parseDraft(raw: string | null, now: number): VisitDraft | null {
	if (!raw) return null;
	try {
		const draft = JSON.parse(raw) as Partial<VisitDraft> | null;
		if (
			typeof draft?.savedAt !== "number" ||
			now - draft.savedAt > MAX_AGE_MS ||
			// Un reloj adelantado al guardar no debe alargar la caducidad.
			draft.savedAt - now > CLOCK_MARGIN_MS ||
			!draft.values ||
			typeof draft.values !== "object"
		) {
			return null;
		}
		const values = collectDraftValues(Object.entries(draft.values));
		return Object.keys(values).length
			? { savedAt: draft.savedAt, values }
			: null;
	} catch {
		return null;
	}
}

export function readVisitDraft(
	storage: DraftStorage,
	key: string,
	now = Date.now(),
): VisitDraft | null {
	return parseDraft(storage.getItem(key), now);
}

/** Guarda lo capturado, o quita el borrador si ya no hay nada. */
export function writeVisitDraft(
	storage: DraftStorage,
	key: string,
	values: VisitDraftValues,
	now = Date.now(),
) {
	if (!Object.keys(values).length) {
		storage.removeItem(key);
		return;
	}
	storage.setItem(key, JSON.stringify({ savedAt: now, values }));
}

/**
 * Identifica el último cierre de sesión en este navegador. Un formulario que lo ve
 * cambiar, aunque esté en otra pestaña, ya no debe guardar su borrador.
 */
export function readSignOutMark(storage: DraftStorage) {
	return storage.getItem(SIGN_OUT_KEY);
}

/**
 * Guarda lo que cambió en un formulario abierto con la marca `openedMark`. Devuelve
 * `false` sin guardar si después se cerró la sesión: los datos no deben volver.
 */
export function saveOpenVisitDraft(
	storage: DraftStorage,
	key: string,
	values: VisitDraftValues,
	{ openedMark, changed }: { openedMark: string | null; changed: boolean },
) {
	if (readSignOutMark(storage) !== openedMark) return false;
	if (changed) writeVisitDraft(storage, key, values);
	return true;
}

function trySetMark(storage: DraftStorage, mark: string) {
	try {
		storage.setItem(SIGN_OUT_KEY, mark);
		return true;
	} catch {
		return false;
	}
}

/** Borra todos los borradores al cerrar sesión. Devuelve cómo deshacerlo. */
export function clearVisitDrafts(
	storage: DraftStorage,
	mark = `${Date.now()}-${Math.random()}`,
) {
	const previousMark = readSignOutMark(storage);
	// La marca va primero para que otra pestaña no guarde a mitad del borrado.
	const marked = trySetMark(storage, mark);
	const removed: [string, string][] = [];
	for (const key of storageKeys(storage)) {
		if (!key.startsWith(PREFIX)) continue;
		removed.push([key, storage.getItem(key) ?? ""]);
		storage.removeItem(key);
	}
	// Con el almacenamiento lleno, la marca solo cabe después de borrar.
	if (!marked) trySetMark(storage, mark);

	return function restore() {
		// Otro cierre de sesión posterior manda sobre este.
		if (readSignOutMark(storage) !== mark) return;
		if (previousMark === null) storage.removeItem(SIGN_OUT_KEY);
		else storage.setItem(SIGN_OUT_KEY, previousMark);
		for (const [key, value] of removed) storage.setItem(key, value);
	};
}

function storageKeys(storage: DraftStorage) {
	return Array.from({ length: storage.length }, (_, index) =>
		storage.key(index),
	).filter((key) => key !== null);
}

/** Borra los borradores de visita caducados o ilegibles, de cualquier usuario. */
export function purgeVisitDrafts(storage: DraftStorage, now = Date.now()) {
	for (const key of storageKeys(storage)) {
		if (key.startsWith(PREFIX) && !parseDraft(storage.getItem(key), now)) {
			storage.removeItem(key);
		}
	}
}

/**
 * Las acciones de visita terminan con un `redirect` al guardar. Uno hacia el
 * acceso significa que la sesión venció y no se guardó nada.
 */
export function classifyVisitActionError(
	error: unknown,
): "saved" | "redirect" | "failed" {
	const digest = (error as { digest?: unknown } | null)?.digest;
	if (typeof digest !== "string" || !digest.startsWith("NEXT_")) return "failed";
	const [code, , url = ""] = digest.split(";");
	if (code !== "NEXT_REDIRECT") return "redirect";
	return /^\/(auth|unauthorized)/.test(
		new URL(url, "https://app.invalid").pathname,
	)
		? "redirect"
		: "saved";
}
