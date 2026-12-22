import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";

import { buildMonthGrid, parseMonthParam } from "../src/features/agenda/calendar-utils.ts";
import { generateContractPdf } from "../src/features/documents/contract-pdf.ts";
import { groupTechnicianVisits } from "../src/features/trabajos/technician-visits.ts";
import { getBusinessDayStart, getBusinessToday } from "../src/lib/business-date.ts";
import { formatDisplayDate } from "../src/lib/date-utils.ts";

// 31 de diciembre, 20:30 en Chihuahua: en UTC ya es 1 de enero.
const EVENING = new Date("2027-01-01T02:30:00Z");

test("en la noche, hoy sigue siendo el día del negocio", () => {
	assert.equal(getBusinessToday(EVENING), "2026-12-31");
	assert.equal(getBusinessToday(new Date("2027-01-01T06:00:00Z")), "2027-01-01");
});

test("el día del negocio empieza a su medianoche, también con horarios anteriores", () => {
	const start = (...args) => getBusinessDayStart(...args).toISOString();
	assert.equal(start("2026-12-31"), "2026-12-31T06:00:00.000Z");
	assert.equal(start("2026-12-31", 1), "2027-01-01T06:00:00.000Z");
	assert.equal(start("2026-02-28", 1), "2026-03-01T06:00:00.000Z");
	// Hasta 2022 Chihuahua estaba en UTC-7 y tenía horario de verano.
	assert.equal(start("2022-01-15"), "2022-01-15T07:00:00.000Z");
	assert.equal(start("2022-04-03"), "2022-04-03T07:00:00.000Z");
	assert.equal(start("2022-04-03", 1), "2022-04-04T06:00:00.000Z");
});

test("el calendario marca el día y abre el mes del negocio", (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: EVENING });
	assert.deepEqual(parseMonthParam(null), { year: 2026, month: 12 });
	const today = buildMonthGrid(2026, 12).filter((day) => day.isToday);
	assert.deepEqual(today.map((day) => day.isoDate), ["2026-12-31"]);
});

test("las fechas se muestran igual en cualquier servidor o navegador", () => {
	const original = process.env.TZ;
	try {
		for (const zone of ["UTC", "Asia/Tokyo", "America/Chihuahua"]) {
			process.env.TZ = zone;
			assert.equal(formatDisplayDate("2026-12-31"), "31/12/2026");
			assert.equal(formatDisplayDate(EVENING.toISOString()), "31/12/2026");
		}
	} finally {
		if (original === undefined) delete process.env.TZ;
		else process.env.TZ = original;
	}
});

test("las visitas del técnico separan atrasadas, hoy y las que ya avanzaron", () => {
	// La agenda guarda la hora local como si fuera UTC.
	const visit = (id, appointment_at, current_stage = "agenda") => ({ id, appointment_at, current_stage });
	const groups = groupTechnicianVisits(
		[
			visit("más tarde", "2027-01-10T09:00:00+00:00"),
			visit("hoy tarde", "2026-12-31T18:00:00+00:00"),
			visit("hoy mañana", "2026-12-31T08:00:00+00:00", "visita"),
			visit("ayer", "2026-12-30T17:00:00+00:00"),
			visit("mañana", "2027-01-01T08:00:00+00:00"),
			visit("ayer realizada", "2026-12-30T08:00:00+00:00", "cotizacion"),
			visit("sin fecha", null),
		],
		EVENING,
	);
	const ids = Object.fromEntries(Object.entries(groups).map(([key, items]) => [key, items.map((item) => item.id)]));
	assert.deepEqual(ids, {
		overdue: ["ayer"],
		today: ["hoy mañana", "hoy tarde"],
		next: ["mañana"],
		later: ["más tarde", "sin fecha"],
		done: ["ayer realizada"],
	});
});

test("el contrato firmado de noche lleva el día del negocio", async () => {
	const signaturePng = Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
		"base64",
	);
	const pdf = Buffer.from(
		await generateContractPdf({
			clientName: "Ana Pérez",
			agreedAmount: 1000,
			confirmedOn: "2026-12-30",
			signaturePng,
			signedAt: EVENING.toISOString(),
		}),
	);
	const signedLine = pdfTextLines(pdf).find((line) => line.startsWith("Firma electrónica:"));
	assert.match(signedLine, /31.*diciembre.*2026/i);
});

/** Texto que pdf-lib escribe en hexadecimal dentro de los flujos comprimidos. */
function pdfTextLines(pdf) {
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
