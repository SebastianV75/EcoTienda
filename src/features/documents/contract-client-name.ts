import { StandardFontEmbedder, StandardFonts } from "pdf-lib";

import type { TrabajoDocumentSource } from "@/features/trabajos/data";
import { findLostSymbols } from "@/lib/pdf-text";

import { buildTrabajoPreviewSubject } from "./preview-data";

/** La letra con la que el contrato escribe el nombre del cliente. */
export const CONTRACT_NAME_FONT = StandardFonts.HelveticaBold;

const { supportedCodePoints } = StandardFontEmbedder.for(
	CONTRACT_NAME_FONT as string as Parameters<typeof StandardFontEmbedder.for>[0],
).encoding;
const contractNameFont = { getCharacterSet: () => supportedCodePoints };

/** Para el cliente: sin decir qué dato es ni por qué. */
export const CONTRACT_ON_HOLD_FOR_CLIENT =
	"EcoTienda necesita corregir un dato de este contrato antes de que lo firmes. Comunícate con la persona de EcoTienda que te envió el enlace.";

/** El nombre del cliente que se imprime en el contrato. */
export function getContractClientName(trabajo: TrabajoDocumentSource): string {
	return buildTrabajoPreviewSubject(trabajo, "carta-poder").full_name.trim();
}

/**
 * Por qué no se puede emitir ni firmar un contrato con este nombre, o `null` si se
 * puede: nadie debe firmar con un «?» en lugar de una parte de su nombre.
 */
export function getContractNameProblem(clientName: string): string | null {
	const lost = findLostSymbols(clientName, contractNameFont);
	if (lost.length === 0) return null;
	const symbols = lost.map((symbol) =>
		/^\p{C}+$/u.test(symbol) ? "un carácter invisible" : `«${symbol}»`,
	);
	return `El nombre del cliente tiene ${symbols.join(", ")}, que no se puede imprimir en el contrato.`;
}
