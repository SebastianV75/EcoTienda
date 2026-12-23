/** Una foto comprimida tarda mucho menos; pasado este tiempo, la señal se cortó. */
export const PHOTO_UPLOAD_TIMEOUT_MS = 120_000;

type UploadError = { statusCode?: string | number; status?: number };

/**
 * Sube un archivo y devuelve si quedó guardado. `path` es único por archivo, así que
 * "ya existe" significa que un intento anterior llegó aunque se perdiera la respuesta.
 */
export async function tryUpload(
	upload: () => Promise<{ error: unknown }>,
	{ signal, timeoutMs }: { signal: AbortSignal; timeoutMs?: number },
): Promise<boolean> {
	if (signal.aborted) return false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let stop = () => {};
	const stopped = new Promise<false>((resolve) => {
		stop = () => resolve(false);
		signal.addEventListener("abort", stop, { once: true });
		if (timeoutMs) timer = setTimeout(stop, timeoutMs);
	});
	const finished = upload().then(
		({ error }) => !error || isAlreadyUploaded(error),
		() => false,
	);
	try {
		return await Promise.race([finished, stopped]);
	} finally {
		clearTimeout(timer);
		signal.removeEventListener("abort", stop);
	}
}

function isAlreadyUploaded(error: unknown) {
	const { status, statusCode } = error as UploadError;
	return status === 409 || String(statusCode) === "409";
}
