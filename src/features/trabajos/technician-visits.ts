import { getBusinessToday } from "@/lib/business-date";
import type { TrabajoStage } from "@/types/trabajo";

type AssignedTrabajo = {
	appointment_at: string | null;
	current_stage: TrabajoStage;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const NEXT_DAYS = 3;

export function isVisitPending(trabajo: { current_stage: TrabajoStage }) {
	return trabajo.current_stage === "agenda" || trabajo.current_stage === "visita";
}

/**
 * Reparte las visitas de un técnico según el día de hoy en el negocio. Solo las
 * pendientes se ordenan por fecha; las que ya avanzaron van en `done`.
 */
export function groupTechnicianVisits<T extends AssignedTrabajo>(
	trabajos: T[],
	now = new Date(),
) {
	const groups = {
		overdue: [] as T[],
		today: [] as T[],
		next: [] as T[],
		later: [] as T[],
		done: [] as T[],
	};
	const today = Date.parse(getBusinessToday(now));

	for (const trabajo of trabajos) {
		if (!isVisitPending(trabajo)) {
			groups.done.push(trabajo);
			continue;
		}
		if (!trabajo.appointment_at) {
			groups.later.push(trabajo);
			continue;
		}
		// La agenda guarda la hora local como si fuera UTC, así que el día de la cita
		// es su día UTC.
		const day = Math.floor(Date.parse(trabajo.appointment_at) / DAY_MS) * DAY_MS;
		const daysAway = Math.round((day - today) / DAY_MS);
		if (daysAway < 0) groups.overdue.push(trabajo);
		else if (daysAway === 0) groups.today.push(trabajo);
		else if (daysAway <= NEXT_DAYS) groups.next.push(trabajo);
		else groups.later.push(trabajo);
	}

	const byAppointment = (a: T, b: T) =>
		(a.appointment_at ?? "9999").localeCompare(b.appointment_at ?? "9999");
	groups.overdue.sort(byAppointment);
	groups.today.sort(byAppointment);
	groups.next.sort(byAppointment);
	groups.later.sort(byAppointment);
	return groups;
}
