export const ZERO_TOTAL_ERROR =
	"No se puede confirmar una cotización con total de $0. Agrega el precio de sus productos y guárdala antes de confirmarla.";

export const ACCEPTED_ZERO_TOTAL_ERROR =
	"No se guardaron los cambios: una cotización aceptada no puede quedar con total de $0. Agrega el precio de sus productos o cambia el estado.";

export const ZERO_AMOUNT_ERROR =
	"No se puede confirmar una cotización de $0. Escribe un monto mayor a $0.";

export const ZERO_SALE_QUOTATION_ERROR =
	"No se puede cerrar la venta: su cotización tiene un total de $0. Agrega el precio de sus productos y guárdala antes de cerrar la venta.";

export const ZERO_SALE_AMOUNT_ERROR =
	"No se puede cerrar una venta de $0. Escribe un monto acordado mayor a $0.";

/** Compara en centavos, como se guarda el total: $0.004 también es $0. */
export function hasPositiveTotal(total: number) {
	return Math.round(total * 100) > 0;
}

/** Misma cantidad en centavos. */
export function isSameAmount(a: number, b: number) {
	return Math.round(a * 100) === Math.round(b * 100);
}

export function formatAmount(amount: number) {
	return new Intl.NumberFormat("es-MX", {
		style: "currency",
		currency: "MXN",
	}).format(amount);
}

/** `seen` es el total que la persona tenía en pantalla, si se conoce. */
export function getQuotationChangedError(seen: number, current: number) {
	const change = Number.isFinite(seen)
		? `La cotización cambió de ${formatAmount(seen)} a ${formatAmount(current)}`
		: `La cotización ahora tiene un total de ${formatAmount(current)}`;
	return `${change} y la venta no se cerró. Revisa el monto y confírmalo para cerrarla.`;
}
