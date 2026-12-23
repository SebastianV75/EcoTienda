/**
 * Coordenadas que siguen valiendo cuando el técnico escribe la dirección. Un punto del
 * GPS o puesto en el mapa se conserva; el de una sugerencia solo mientras el texto la
 * complete ("Av. X 123" → "Av. X 123, int. 4").
 */
export function coordinatesAfterTyping(
	address: string,
	coordinates: string,
	suggestedAddress: string,
) {
	if (!suggestedAddress) return coordinates;
	const completed =
		address.startsWith(suggestedAddress) &&
		/^($|[\s,])/.test(address.slice(suggestedAddress.length));
	return completed ? coordinates : "";
}
