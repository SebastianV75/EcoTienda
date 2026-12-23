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

const fontCharacterSets = new WeakMap<PDFFont, Set<number>>();

/**
 * Las fuentes estándar del PDF no incluyen todos los caracteres (por ejemplo,
 * emojis) y uno solo impediría generar el documento.
 */
function toPrintableText(text: string, font: PDFFont): string {
	let supported = fontCharacterSets.get(font);
	if (!supported) {
		supported = new Set(font.getCharacterSet());
		fontCharacterSets.set(font, supported);
	}

	let printable = "";
	for (const character of text.normalize("NFC")) {
		if (/\s/.test(character) || supported.has(character.codePointAt(0)!)) {
			printable += character;
		} else if (!/[\p{M}\p{Cf}]/u.test(character)) {
			printable += PDF_TEXT_REPLACEMENTS[character] ?? "?";
		}
	}
	return printable;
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
