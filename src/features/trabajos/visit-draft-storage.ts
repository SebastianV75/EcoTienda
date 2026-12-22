/** Lo capturado en un formulario de visita, por nombre de campo. */
export type VisitDraftValues = Record<string, string>;

export type VisitDraft = { savedAt: number; values: VisitDraftValues };

type DraftStorage = Pick<
	Storage,
	"getItem" | "setItem" | "removeItem" | "key" | "length"
>;

const PREFIX = "ecotienda:visit-draft:";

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

/** Borra los borradores de visita caducados o ilegibles, de cualquier usuario. */
export function purgeVisitDrafts(storage: DraftStorage, now = Date.now()) {
	const keys = Array.from({ length: storage.length }, (_, index) =>
		storage.key(index),
	);
	for (const key of keys) {
		if (key?.startsWith(PREFIX) && !parseDraft(storage.getItem(key), now)) {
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
