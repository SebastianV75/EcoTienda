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
