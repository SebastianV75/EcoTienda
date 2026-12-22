/** Zona horaria en la que trabaja EcoTienda; no depende del servidor ni del navegador. */
export const BUSINESS_TIME_ZONE = "America/Chihuahua";

/** Día de hoy en el negocio, como `YYYY-MM-DD`. */
export function getBusinessToday(now = new Date()): string {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: BUSINESS_TIME_ZONE,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).formatToParts(now);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((value) => value.type === type)?.value;
	return `${part("year")}-${part("month")}-${part("day")}`;
}

/**
 * Instante en que empieza un día del negocio (`YYYY-MM-DD`), para comparar con
 * fechas guardadas en UTC. `dayOffset` 1 da el inicio del día siguiente.
 */
export function getBusinessDayStart(day: string, dayOffset = 0): Date {
	const [year, month, date] = day.split("-").map(Number);
	const midnight = Date.UTC(year, month - 1, date + dayOffset);
	// La diferencia con UTC se mide cerca de esa medianoche porque ha cambiado con
	// los años; la segunda pasada corrige los días con cambio de horario.
	let start = midnight;
	for (let pass = 0; pass < 2; pass++) {
		start = midnight - getBusinessUtcOffset(new Date(start));
	}
	return new Date(start);
}

/** Milisegundos que hay que sumar a UTC para obtener la hora del negocio. */
function getBusinessUtcOffset(instant: Date): number {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: BUSINESS_TIME_ZONE,
		hourCycle: "h23",
		year: "numeric",
		month: "numeric",
		day: "numeric",
		hour: "numeric",
		minute: "numeric",
		second: "numeric",
	}).formatToParts(instant);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		Number(parts.find((value) => value.type === type)?.value);
	return (
		Date.UTC(
			part("year"),
			part("month") - 1,
			part("day"),
			part("hour"),
			part("minute"),
			part("second"),
		) - instant.getTime()
	);
}
