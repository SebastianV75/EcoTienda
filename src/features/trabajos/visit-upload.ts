/** Una foto comprimida tarda mucho menos; pasado este tiempo, la señal se cortó. */
export const PHOTO_UPLOAD_TIMEOUT_MS = 120_000;

type UploadError = { statusCode?: string | number; status?: number };

export type UploadFailure =
	| "signal"
	| "cancelled"
	| "too-large"
	| "denied"
	| "rejected";

/**
 * Sube un archivo y devuelve `null` si quedó guardado, o por qué no. `path` es único
 * por archivo, así que "ya existe" significa que un intento anterior llegó aunque se
 * perdiera la respuesta.
 */
export async function tryUpload(
	upload: (signal: AbortSignal) => Promise<{ error: unknown }>,
	{ signal, timeoutMs }: { signal: AbortSignal; timeoutMs?: number },
): Promise<UploadFailure | null> {
	if (signal.aborted) return "cancelled";
	const request = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let cancel = () => {};
	const stopped = new Promise<UploadFailure>((resolve) => {
		const stop = (reason: UploadFailure) => {
			resolve(reason);
			// Sin esto la petición sigue gastando la señal del siguiente intento.
			request.abort();
		};
		cancel = () => stop("cancelled");
		signal.addEventListener("abort", cancel, { once: true });
		if (timeoutMs) timer = setTimeout(() => stop("signal"), timeoutMs);
	});
	const finished = upload(request.signal).then(
		({ error }) => (error ? classifyUploadError(error) : null),
		() => "signal" as const,
	);
	try {
		return await Promise.race([stopped, finished]);
	} finally {
		clearTimeout(timer);
		signal.removeEventListener("abort", cancel);
	}
}

function classifyUploadError(error: unknown): UploadFailure | null {
	// Storage puede responder 400 y poner el código real en `statusCode`.
	const { status, statusCode } = error as UploadError;
	const is = (code: number) => status === code || String(statusCode) === String(code);
	if (is(409)) return null;
	if (is(413)) return "too-large";
	if (is(403)) return "denied";
	if (["400", "415"].includes(String(statusCode ?? status))) return "rejected";
	return "signal";
}
