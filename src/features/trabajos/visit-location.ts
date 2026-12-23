const UNIT_WORDS = [
	"int",
	"interior",
	"depto",
	"departamento",
	"casa",
	"local",
	"piso",
	"edificio",
	"lote",
];

/** Lo añadido a la dirección es el interior y no otra calle ni otro número. */
function addsOnlyUnit(added: string) {
	if (/^\s*($|[,#])/.test(added)) return true;
	const [, word, rest] = added.match(/^\s+([\p{L}\p{N}]+)(.*)$/u) ?? [];
	if (!word) return false;
	const typed = word.toLowerCase();
	// Se revisa en cada tecla: "i" todavía puede llegar a ser "interior".
	return UNIT_WORDS.some((unit) =>
		rest ? unit === typed : unit.startsWith(typed),
	);
}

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
		addsOnlyUnit(address.slice(suggestedAddress.length));
	return completed ? coordinates : "";
}
