type SaveResult = { quotationId?: string };

/**
 * Ejecuta los guardados de una cotización de uno en uno y entrega a cada uno el
 * id obtenido por el anterior. Así el autoguardado y el envío del formulario
 * nunca crean dos cotizaciones para la misma captura.
 */
export function createQuotationSaveQueue(initialQuotationId: string | null) {
	let quotationId = initialQuotationId;
	let lastSave: Promise<unknown> = Promise.resolve();

	return function enqueueSave<T extends SaveResult | void>(
		save: (quotationId: string | null) => Promise<T>,
	): Promise<T> {
		const nextSave = lastSave.then(async () => {
			const result = await save(quotationId);
			if (result?.quotationId) quotationId = result.quotationId;
			return result;
		});
		lastSave = nextSave.catch(() => undefined);
		return nextSave;
	};
}
