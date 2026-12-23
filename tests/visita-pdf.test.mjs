import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

import { PDFDocument, PDFName } from "pdf-lib";

import {
	buildVisitaPdfData,
	generateVisitaPdf,
	getVisitaFilename,
} from "../src/features/documents/visita-pdf.ts";

function buildTrabajoFixture(overrides = {}) {
	return {
		id: "trabajo-visita-1234",
		work_type: "Paneles solares",
		intake_name: "Cliente de respaldo",
		intake_phone: "6140000000",
		intake_address_text: "Dirección de respaldo",
		visita: {
			contact_name: "María González",
			contact_phone: "6141234567",
			confirmed_address: "Av. Tecnológico 5109, Chihuahua",
			execution_date: "2026-08-12",
			interest_package: "Paneles solares",
			quotation_type: "De contado",
			notes: "Revisar orientación del techo y espacio para el centro de carga.",
			utility_bill_asset_id: "receipt-asset",
			signature_asset_id: "signature-asset",
			house_attributes: {
				orientation: "Sur",
				floors: "2",
			},
			electrical_attributes: { voltage: "220v", has_mufa: "Sí" },
			roof_attributes: {},
			minisplit_attributes: { has_minisplit: "No" },
		},
		...overrides,
	};
}

test("construye datos de visita y conserva campos capturados", () => {
	const data = buildVisitaPdfData(buildTrabajoFixture());

	assert.equal(data.clientName, "María González");
	assert.equal(data.address, "Av. Tecnológico 5109, Chihuahua");
	assert.equal(data.executionDate, "12/08/2026");
	assert.equal(data.utilityBill, "Archivo capturado");
	assert.equal(data.signature, "Archivo capturado");
	assert.equal(data.groups.length, 3);
	assert.equal(data.groups[0].fields[0].label, "Orientación");
});

test("visita conserva la identidad configurada de la empresa", () => {
	const data = buildVisitaPdfData(buildTrabajoFixture(), {
		company_name: "Soluciones del Norte",
		contact_name: "Laura Configurada",
		phone: "8180000000",
		email: "hola@soluciones.test",
	});

	assert.equal(data.companyName, "Soluciones del Norte");
	assert.equal(data.companyContact, "Laura Configurada");
	assert.equal(data.companyPhone, "8180000000");
	assert.equal(data.companyEmail, "hola@soluciones.test");
});

test("incrusta imágenes capturadas en el PDF", async () => {
	const image =
		"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
	const base = buildTrabajoFixture();
	const data = buildVisitaPdfData({
		...base,
		visita: {
			...base.visita,
			house_attributes: { house_image: image },
		},
	});

	assert.equal(data.images.length, 1);
	const bytes = await generateVisitaPdf(data);
	const pdf = await PDFDocument.load(bytes);

	assert.ok(bytes.length > 0);
	assert.ok(pdf.getPageCount() >= 1);
});

test("genera un PDF legible y pagina textos largos", async () => {
	const longNotes = Array.from(
		{ length: 120 },
		(_, index) => `Observación técnica ${index + 1} capturada durante la visita.`,
	).join(" ");
	const data = buildVisitaPdfData(
		buildTrabajoFixture({
			visita: {
				...buildTrabajoFixture().visita,
				notes: longNotes,
			},
		}),
	);
	const bytes = await generateVisitaPdf(data);
	const pdf = await PDFDocument.load(bytes);

	assert.ok(bytes.length > 0);
	assert.ok(pdf.getPageCount() > 1);
	assert.equal(pdf.getPage(0).getWidth(), 612);
	assert.equal(pdf.getPage(0).getHeight(), 792);
});

// Encabezado correcto y contenido dañado o cortado.
const DAMAGED_PNG = "data:image/png;base64,iVBORw0KGgo=";
const DAMAGED_JPG = "data:image/jpeg;base64,/9j/4AAQ";
const VALID_PNG =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const countImages = (pdf) =>
	pdf.context
		.enumerateIndirectObjects()
		.filter(([, object]) => object.dict?.get(PDFName.of("Subtype")) === PDFName.of("Image")).length;

const reportWith = (visita) =>
	generateVisitaPdf(
		buildVisitaPdfData(
			buildTrabajoFixture({
				visita: { ...buildTrabajoFixture().visita, ...visita },
			}),
		),
	);

for (const [kind, damaged] of [["PNG", DAMAGED_PNG], ["JPG", DAMAGED_JPG], ["PNG cortado", VALID_PNG.slice(0, -40)]]) {
	test(`una firma y una foto dañadas (${kind}) no impiden el reporte ni las demás imágenes`, async () => {
		const pdf = await PDFDocument.load(
			await reportWith({
				signature_asset_id: damaged,
				roof_attributes: { roof_image: damaged },
				utility_bill_asset_id: VALID_PNG,
			}),
		);
		const onlyValid = await PDFDocument.load(
			await reportWith({ signature_asset_id: null, utility_bill_asset_id: VALID_PNG }),
		);

		assert.ok(countImages(onlyValid) > 0);
		assert.equal(countImages(pdf), countImages(onlyValid));
	});
}

// pdf-lib entra en un ciclo sin fin con estos archivos, no lanza un error: se prueba
// en otro proceso, que se puede detener.
test("un PNG de tamaño normal cortado o alterado no cuelga el reporte", () => {
	const script = `
		import { randomFillSync } from "node:crypto";
		import { crc32, deflateSync } from "node:zlib";
		import { generateVisitaPdf, buildVisitaPdfData } from "./src/features/documents/visita-pdf.ts";
		const chunk = (type, data) => {
			const body = Buffer.concat([Buffer.from(type), data]);
			const ends = Buffer.alloc(8);
			ends.writeUInt32BE(data.length, 0);
			ends.writeUInt32BE(crc32(body), 4);
			return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
		};
		const header = Buffer.from([0, 0, 2, 88, 0, 0, 0, 200, 8, 6, 0, 0, 0]);
		const pixels = randomFillSync(Buffer.alloc(200 * 2401));
		for (let row = 0; row < 200; row++) pixels[row * 2401] = 0;
		const png = Buffer.concat([
			Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
			chunk("IHDR", header),
			chunk("tEXt", Buffer.from("Comment\\0prueba")),
			chunk("IDAT", deflateSync(pixels)),
			chunk("IEND", Buffer.alloc(0)),
		]);
		const altered = (at) => { const copy = Buffer.from(png); copy[at] ^= 255; return copy; };
		const size = async (bytes) => {
			const image = "data:image/png;base64," + bytes.toString("base64");
			const visita = { signature_asset_id: image, utility_bill_asset_id: image, roof_attributes: { roof_image: image } };
			return (await generateVisitaPdf(buildVisitaPdfData({ id: "x", work_type: "p", intake_name: "a", visita }))).length;
		};
		const whole = await size(png);
		const damaged = [];
		for (const part of [0.01, 0.25, 0.5, 0.75, 0.99]) damaged.push(await size(png.subarray(0, png.length * part)));
		// Ancho, alto, largo y contenido de los bloques.
		for (const at of [16, 20, 33, 45, 200]) damaged.push(await size(altered(at)));
		damaged.push(await size(png.subarray(0, 45)));
		if (!(Math.max(...damaged) < whole / 2)) throw new Error(JSON.stringify({ whole, damaged }));
	`;
	const { status, signal, stderr } = spawnSync(
		process.execPath,
		["--import", "./tests/register-path-aliases.mjs", "--input-type=module", "-e", script],
		{ cwd: new URL("../", import.meta.url), timeout: 20_000, encoding: "utf8" },
	);
	assert.equal(signal, null, "el reporte se quedó colgado");
	assert.equal(status, 0, stderr);
});

test("devuelve null cuando la visita no existe", () => {
	assert.equal(
		buildVisitaPdfData({ ...buildTrabajoFixture(), visita: null }),
		null,
	);
});

test("crea un nombre de archivo seguro", () => {
	assert.equal(
		getVisitaFilename("María González / Cliente"),
		"visita-tecnica-maria-gonzalez-cliente.pdf",
	);
});
