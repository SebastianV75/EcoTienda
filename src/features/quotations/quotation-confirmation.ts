export const ZERO_TOTAL_ERROR =
	"No se puede confirmar una cotización con total de $0. Agrega el precio de sus productos y guárdala antes de confirmarla.";

/** Compara en centavos, como se guarda el total: $0.004 también es $0. */
export function hasPositiveTotal(total: number) {
	return Math.round(total * 100) > 0;
}
