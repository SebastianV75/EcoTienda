import assert from "node:assert/strict";
import test from "node:test";

import { buildMonthGrid, parseMonthParam } from "../src/features/agenda/calendar-utils.ts";
import { groupTechnicianVisits } from "../src/features/trabajos/technician-visits.ts";
import { getBusinessToday } from "../src/lib/business-date.ts";
import { formatDisplayDate } from "../src/lib/date-utils.ts";

// 31 de diciembre, 20:30 en Chihuahua: en UTC ya es 1 de enero.
const EVENING = new Date("2027-01-01T02:30:00Z");

test("en la noche, hoy sigue siendo el día del negocio", () => {
	assert.equal(getBusinessToday(EVENING), "2026-12-31");
	assert.equal(getBusinessToday(new Date("2027-01-01T06:00:00Z")), "2027-01-01");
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
