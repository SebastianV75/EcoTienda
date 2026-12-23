import type { PDFFont } from "pdf-lib";

const PDF_TEXT_REPLACEMENTS: Record<string, string> = {
	"→": "->",
	"≥": ">=",
	"≤": "<=",
	"−": "-",
	"‑": "-",
	"₂": "2",
	Ω: "ohm",
};

type FontCharacters = Pick<PDFFont, "getCharacterSet">;

const fontCharacterSets = new WeakMap<FontCharacters, Set<number>>();

function getFontCharacters(font: FontCharacters): Set<number> {
	let supported = fontCharacterSets.get(font);
	if (!supported) {
		supported = new Set(font.getCharacterSet());
		fontCharacterSets.set(font, supported);
	}
	return supported;
}

/** Cómo se escribe un carácter, o `null` si se pierde. */
function toPrintableCharacter(
	character: string,
	supported: Set<number>,
): string | null {
	if (/\s/.test(character) || supported.has(character.codePointAt(0)!)) {
		return character;
	}
	if (/[\p{M}\p{Cf}]/u.test(character)) return "";
	return PDF_TEXT_REPLACEMENTS[character] ?? null;
}

/**
 * Las fuentes estándar del PDF no incluyen todos los caracteres (por ejemplo,
 * emojis) y uno solo impediría generar el documento.
 */
function toPrintableText(text: string, font: PDFFont): string {
	const supported = getFontCharacters(font);
	let printable = "";
	for (const character of text.normalize("NFC")) {
		printable += toPrintableCharacter(character, supported) ?? "?";
	}
	return printable;
}

/** Los símbolos de `text` que se imprimirían como «?», completos y sin repetir. */
export function findLostSymbols(text: string, font: FontCharacters): string[] {
	const supported = getFontCharacters(font);
	const symbols = new Intl.Segmenter("es").segment(text.normalize("NFC"));
	const lost = Array.from(symbols, ({ segment }) => segment).filter((symbol) =>
		Array.from(symbol).some(
			(character) => toPrintableCharacter(character, supported) === null,
		),
	);
	return [...new Set(lost)];
}

/** Texto imprimible, partido en los renglones que caben en `width`. */
export function wrapText(
	text: string,
	font: PDFFont,
	size: number,
	width: number,
): string[] {
	return toPrintableText(text, font).split("\n").flatMap((paragraph) => {
		const words = paragraph.split(/\s+/).filter(Boolean);
		if (words.length === 0) return [""];
		const lines: string[] = [];
		let line = "";
		for (const word of words) {
			const candidate = line ? `${line} ${word}` : word;
			if (line && font.widthOfTextAtSize(candidate, size) > width) {
				lines.push(line);
				line = word;
			} else {
				line = candidate;
			}
		}
		if (line) lines.push(line);
		return lines;
	});
}

/** Texto imprimible en un solo renglón: los saltos y tabuladores tampoco se pueden escribir. */
export function toPrintableLine(text: string, font: PDFFont): string {
	return toPrintableText(text, font).replace(/\s+/g, " ");
}
