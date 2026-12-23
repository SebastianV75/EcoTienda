import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";

import { generateCfePdf } from "../src/features/documents/cfe-pdf.ts";
import { generateContractPdf } from "../src/features/documents/contract-pdf.ts";
import { buildVisitaPdfData, generateVisitaPdf } from "../src/features/documents/visita-pdf.ts";

/** Renglones dibujados; pdf-lib los escribe en hexadecimal WinAnsi. */
function drawnLines(bytes) {
	const pdf = Buffer.from(bytes);
	const lines = [];
	for (const match of pdf.toString("latin1").matchAll(/stream\r?\n/g)) {
		const start = match.index + match[0].length;
		let content;
		try {
			content = inflateSync(pdf.subarray(start, pdf.indexOf("endstream", start))).toString("latin1");
		} catch {
			continue;
		}
		for (const [, hex] of content.matchAll(/<([0-9A-F]+)> Tj/g)) lines.push(Buffer.from(hex, "hex").toString("latin1"));
	}
	return lines;
}

test("un emoji o una flecha en la visita no impide su reporte", async () => {
	const data = buildVisitaPdfData(
		{
			id: "trabajo-inventado",
			work_type: "Paneles solares",
			intake_name: "Clara Muñoz",
			intake_phone: "6140000000",
			intake_address_text: "Calle Inventada 123",
			visita: {
				contact_name: "Clara 🌞 Muñoz",
				confirmed_address: "Peñón 12 → portón café",
				notes: "Perro 🐕 suelto\nSubir → techo\nInstalación pequeña, año 2026",
				house_attributes: { "dato 🏠 nuevo": "Sí ✅" },
			},
		},
		{ company_name: "Energía 🌱 Ñandú", contact_name: "Laura ☀️", phone: "6140000000", email: "hola@example.test" },
	);
	const lines = drawnLines(await generateVisitaPdf(data));

	for (const line of [
		"Energía ? Ñandú",
		"Clara ? Muñoz",
		"Peñón 12 -> portón café",
		"Perro ? suelto",
		"Subir -> techo",
		"Instalación pequeña, año 2026",
		"Sí ?",
	]) assert.ok(lines.includes(line), `falta «${line}» en ${JSON.stringify(lines)}`);
});

// La «ñ» de «Mun\u0303oz» viene en dos caracteres, como la escriben algunos teclados.
const NAME = "Clara 🌞\tMun\u0303oz\nPérez";
const PRINTED_NAME = "Clara ? Muñoz Pérez";

// Con un emoji en el nombre del cliente el contrato se bloquea: contract-client-name.test.mjs.
test("el contrato se genera y escribe lo que la letra no tiene", async () => {
	const lines = drawnLines(
		await generateContractPdf({ clientName: "Clara\tMun\u0303oz\nPérez", companyCity: "Peñón → Sur", agreedAmount: 45000, confirmedOn: "2026-08-05" }),
	);
	assert.ok(lines.includes("Clara Muñoz Pérez"), JSON.stringify(lines));
	assert.ok(lines.includes("Peñón -> Sur, el"), JSON.stringify(lines));
	assert.ok(lines.some((line) => /Monto total acordado: \$45,000\.00/.test(line)), JSON.stringify(lines));
});

test("la solicitud de CFE se genera con caracteres que la letra no tiene", async () => {
	const lines = drawnLines(
		await generateCfePdf({
			applicantName: NAME,
			applicantStreet: "Peñón → Sur",
			applicationDate: "2026-08-05",
			operationDate: "2026-09-05",
			coordinates: { latitude: 28.6353, longitude: -106.0889 },
		}),
	);
	assert.equal(lines.filter((line) => line === PRINTED_NAME).length, 2, JSON.stringify(lines));
	assert.ok(lines.includes("Peñón -> Sur"), JSON.stringify(lines));
});
