import { clearVisitDrafts, classifyVisitActionError } from "./visit-draft-storage";

/**
 * Envuelve una acción que cierra la sesión y termina con un `redirect`. Los
 * borradores tienen datos y firmas de clientes: se quitan antes de llamarla, para
 * que no se queden si se cierra la pestaña a la mitad, y vuelven si la sesión
 * sigue abierta porque la acción falló o respondió con un error.
 */
export function withDraftsClearedOnExit<Args extends unknown[], Result>(
	action: (...args: Args) => Promise<Result>,
) {
	return async (...args: Args): Promise<Result> => {
		const restore = clearDrafts();
		try {
			const result = await action(...args);
			restore();
			return result;
		} catch (error) {
			if (classifyVisitActionError(error) === "failed") restore();
			throw error;
		}
	};
}

function clearDrafts() {
	try {
		const restore = clearVisitDrafts(window.localStorage);
		return () => {
			try {
				restore();
			} catch {
				// Lo capturado sigue en pantalla y se vuelve a guardar al editar.
			}
		};
	} catch {
		// Sin acceso al almacenamiento no hay borradores que quitar.
		return () => {};
	}
}
