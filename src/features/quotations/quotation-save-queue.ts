export type QuotationSaveTarget = {
	quotationId: string | null;
	/** Versión que esta pantalla conoce; ver `quotation-version.ts`. */
	version: string | null;
};

type SaveResult = { quotationId?: string; version?: string };

/**
 * Ejecuta los guardados de una cotización de uno en uno y entrega a cada uno el
 * id y la versión que dejó el anterior. Así el autoguardado y el envío del
 * formulario nunca crean dos cotizaciones ni chocan entre sí.
 */
export function createQuotationSaveQueue(initial: QuotationSaveTarget) {
	let target = initial;
	let lastSave: Promise<unknown> = Promise.resolve();

	return function enqueueSave<T extends SaveResult | void>(
		save: (target: QuotationSaveTarget) => Promise<T>,
	): Promise<T> {
		const nextSave = lastSave.then(async () => {
			const result = await save(target);
			target = {
				quotationId: result?.quotationId ?? target.quotationId,
				version: result?.version ?? target.version,
			};
			return result;
		});
		lastSave = nextSave.catch(() => undefined);
		return nextSave;
	};
}
