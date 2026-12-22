"use client";

import {
	createContext,
	Fragment,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from "react";
import { unstable_isUnrecognizedActionError as isOutdatedPageError } from "next/navigation";

import {
	classifyVisitActionError,
	collectDraftValues,
	readSignOutMark,
	readVisitDraft,
	visitDraftKey,
	writeVisitDraft,
	type VisitDraft as Draft,
} from "../visit-draft-storage";

const SAVE_DELAY_MS = 400;

type VisitDraftContextValue = {
	/** Valor del borrador, solo mientras se monta el formulario recuperado. */
	initialValue: (name: string) => string | undefined;
	/** Devuelve si lo capturado quedó en el dispositivo. */
	save: () => boolean;
	markSaved: (leaving: boolean) => void;
};

const VisitDraftContext = createContext<VisitDraftContextValue | null>(null);

/** Valor inicial de un campo: el del borrador, si lo hay. */
export function useVisitDraftValue(name: string, fallback = "") {
	const draft = useContext(VisitDraftContext);
	const [value] = useState(() => draft?.initialValue(name) ?? fallback);
	return value;
}

type VisitActionState = { error: string | null; success: string | null };

/**
 * Envuelve la acción de guardar: el borrador se quita solo cuando la visita
 * quedó guardada, y un fallo de conexión no saca a la persona del formulario.
 */
export function useVisitDraftAction<State extends VisitActionState>(
	action: (state: State, formData: FormData) => Promise<State>,
) {
	const draft = useContext(VisitDraftContext);

	return async (state: State, formData: FormData): Promise<State> => {
		const kept = draft?.save() ?? false;
		try {
			const result = await action(state, formData);
			if (result?.success) draft?.markSaved(false);
			return result;
		} catch (error) {
			if (isOutdatedPageError(error)) {
				return {
					...state,
					success: null,
					error: kept
						? "La app se actualizó y esta página ya no puede guardar. Recárgala: recuperaremos lo que capturaste."
						: "La app se actualizó y esta página ya no puede guardar. Copia lo que capturaste y recárgala.",
				};
			}
			const outcome = classifyVisitActionError(error);
			if (outcome === "failed") {
				return {
					...state,
					success: null,
					error:
						"No se pudo confirmar que la visita se guardó. Revisa tu conexión y vuelve a guardar; lo que capturaste sigue aquí.",
				};
			}
			if (outcome === "saved") draft?.markSaved(true);
			throw error;
		}
	};
}

const subscribeToNothing = () => () => {};

/** `localStorage` puede faltar o estar bloqueado por el navegador. */
function withStorage<T>(run: (storage: Storage) => T): T | null {
	try {
		return run(window.localStorage);
	} catch {
		return null;
	}
}

type VisitDraftProps = {
	userId: string;
	trabajoId: string;
	/** Identifica el formulario; un trabajo puede tener varios. */
	form: string;
	children: ReactNode;
};

/**
 * Conserva en este dispositivo lo capturado en un formulario de visita y lo
 * recupera al volver a abrirlo.
 */
export function VisitDraft({
	userId,
	trabajoId,
	form,
	children,
}: VisitDraftProps) {
	const key = visitDraftKey(userId, form, trabajoId);
	const containerRef = useRef<HTMLDivElement>(null);
	const timerRef = useRef<number | null>(null);
	const lastSavedRef = useRef("{}");
	const closedRef = useRef(false);
	const mountedFormRef = useRef<string | null>(null);
	const [discarded, setDiscarded] = useState(false);
	const [saveFailed, setSaveFailed] = useState(false);
	const [signOutMark] = useState(() => withStorage(readSignOutMark));

	// El servidor no conoce el borrador: se lee una vez que la página es interactiva.
	const isClient = useSyncExternalStore(
		subscribeToNothing,
		() => true,
		() => false,
	);
	const stored = useMemo<Draft | null>(
		() =>
			isClient ? withStorage((storage) => readVisitDraft(storage, key)) : null,
		[isClient, key],
	);
	const draft = discarded ? null : stored;
	const formKey = discarded ? "discarded" : draft ? "restored" : "empty";

	function currentValues() {
		const element = containerRef.current?.querySelector("form");
		return element ? collectDraftValues(new FormData(element)) : null;
	}

	// Un campo que se quita y vuelve a aparecer no debe recuperar un valor viejo.
	function initialValue(name: string) {
		if (mountedFormRef.current === formKey) return undefined;
		return draft?.values[name];
	}

	function save() {
		if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		timerRef.current = null;
		const values = closedRef.current ? null : currentValues();
		if (!values) return false;
		// Se cerró la sesión, aquí o en otra pestaña: los datos no deben volver.
		if (withStorage(readSignOutMark) !== signOutMark) {
			setSaveFailed(true);
			return false;
		}
		const serialized = JSON.stringify(values);
		if (serialized === lastSavedRef.current) {
			setSaveFailed(false);
			return true;
		}
		const saved = withStorage((storage) => {
			writeVisitDraft(storage, key, values);
			return true;
		});
		if (saved) lastSavedRef.current = serialized;
		setSaveFailed(!saved);
		return Boolean(saved);
	}

	function markSaved(leaving: boolean) {
		closedRef.current = leaving;
		lastSavedRef.current = JSON.stringify(currentValues() ?? {});
		withStorage((storage) => storage.removeItem(key));
	}

	function discard() {
		if (!window.confirm("¿Descartar lo capturado y empezar de nuevo?")) return;
		if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		timerRef.current = null;
		lastSavedRef.current = "{}";
		withStorage((storage) => storage.removeItem(key));
		setDiscarded(true);
		// El botón desaparece: el foco no debe perderse.
		containerRef.current?.focus();
	}

	const saveRef = useRef(save);
	useLayoutEffect(() => {
		saveRef.current = save;
	});

	// Los campos de texto no son controlados, así que se llenan aquí; los demás
	// toman su valor de `useVisitDraftValue` al montarse.
	useLayoutEffect(() => {
		mountedFormRef.current = formKey;
		if (!draft) return;
		lastSavedRef.current = JSON.stringify(draft.values);
		for (const [name, value] of Object.entries(draft.values)) {
			const field = containerRef.current?.querySelector<
				HTMLInputElement | HTMLTextAreaElement
			>(`[name="${CSS.escape(name)}"]:not([type="hidden"])`);
			if (field) field.value = value;
		}
	}, [draft, formKey]);

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const schedule = () => {
			if (timerRef.current !== null) window.clearTimeout(timerRef.current);
			timerRef.current = window.setTimeout(
				() => saveRef.current(),
				SAVE_DELAY_MS,
			);
		};
		const flush = () => saveRef.current();
		// Fotos, firma y opciones cambian campos ocultos, que no emiten eventos.
		const observer = new MutationObserver(schedule);
		observer.observe(container, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ["value"],
		});
		container.addEventListener("input", schedule);
		window.addEventListener("pagehide", flush);
		document.addEventListener("visibilitychange", flush);
		return () => {
			observer.disconnect();
			container.removeEventListener("input", schedule);
			window.removeEventListener("pagehide", flush);
			document.removeEventListener("visibilitychange", flush);
		};
	}, []);

	// Al salir por un enlace interno, guarda lo último antes de quitar el formulario.
	useLayoutEffect(
		() => () => {
			saveRef.current();
		},
		[],
	);

	return (
		<VisitDraftContext.Provider
			value={{ initialValue, save, markSaved }}
		>
			<div
				ref={containerRef}
				tabIndex={-1}
				role="group"
				aria-label="Formulario de visita"
				className="space-y-5 outline-none"
			>
				<div role="status">
					{draft ? (
						<div className="flex flex-col gap-3 rounded-[18px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 sm:flex-row sm:items-center sm:justify-between">
							<p>
								Recuperamos lo que capturaste (
								{new Intl.DateTimeFormat("es-MX", {
									dateStyle: "medium",
									timeStyle: "short",
								}).format(draft.savedAt)}
								). Revísalo y guarda la visita.
							</p>
							<button
								type="button"
								onClick={discard}
								className="ui-secondary-action shrink-0"
							>
								Descartar borrador
							</button>
						</div>
					) : null}
				</div>
				{saveFailed ? (
					<p
						role="alert"
						className="sticky top-2 z-10 rounded-[18px] border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
					>
						Lo que captures aquí no se está guardando como borrador. Guarda la
						visita antes de cerrar o recargar la página.
					</p>
				) : null}
				<Fragment key={formKey}>{children}</Fragment>
			</div>
		</VisitDraftContext.Provider>
	);
}
