export const ZERO_TOTAL_ERROR =
	"No se puede confirmar una cotización con total de $0. Agrega el precio de sus productos y guárdala antes de confirmarla.";

export const ACCEPTED_ZERO_TOTAL_ERROR =
	"No se guardaron los cambios: una cotización aceptada no puede quedar con total de $0. Agrega el precio de sus productos o cambia el estado.";

export const ZERO_AMOUNT_ERROR =
	"No se puede confirmar una cotización de $0. Escribe un monto mayor a $0.";

/** Compara en centavos, como se guarda el total: $0.004 también es $0. */
export function hasPositiveTotal(total: number) {
	return Math.round(total * 100) > 0;
}
