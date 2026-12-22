"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getLinkedWorker, requireRole } from "@/features/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import {
	createQuotationFromVisita,
	type VisitaPayload,
} from "./create-quotation-from-visita";
import { needsVisitQuotation } from "./rules";
import { canAccessAssignedVisit } from "./visit-contact";

export type VisitQuotationActionState = { error: string | null };

const RETRY_ERROR =
	"No se pudo crear la cotización. La visita sigue guardada; intenta de nuevo en un momento.";

/**
 * Crea la cotización de una visita ya guardada. Si la cotización ya existe, la
 * reutiliza: pulsar dos veces no la duplica.
 */
export async function createVisitQuotationAction(
	_previousState: VisitQuotationActionState,
	formData: FormData,
): Promise<VisitQuotationActionState> {
	const user = await requireRole(["admin", "administrative", "technician"]);
	const trabajoId = formData.get("trabajo_id")?.toString().trim() ?? "";
	if (!trabajoId) return { error: "Falta el identificador del trabajo." };

	const supabase = await createSupabaseServerClient();
	const [trabajoResult, agendaResult, visitaResult] = await Promise.all([
		supabase
			.from("trabajos")
			.select("status, current_stage, visita_completed_at")
			.eq("id", trabajoId)
			.maybeSingle(),
		supabase
			.from("trabajo_agenda_stage")
			.select("assignee_worker_id")
			.eq("trabajo_id", trabajoId)
			.maybeSingle(),
		supabase
			.from("trabajo_visita_stage")
			.select(
				"trabajo_id, contact_name, contact_phone, confirmed_address, interest_package, quotation_type, notes, house_attributes, electrical_attributes, roof_attributes, minisplit_attributes",
			)
			.eq("trabajo_id", trabajoId)
			.maybeSingle(),
	]);

	if (trabajoResult.error || agendaResult.error || visitaResult.error) {
		return { error: RETRY_ERROR };
	}

	if (user.role === "technician") {
		const worker = await getLinkedWorker(user.id);
		if (
			!canAccessAssignedVisit(
				user.role,
				worker,
				agendaResult.data?.assignee_worker_id,
			)
		) {
			return { error: "Solo el técnico asignado puede crear esta cotización." };
		}
	}

	const trabajo = trabajoResult.data;
	if (trabajo?.status === "archived") {
		return {
			error: "El trabajo está archivado. Restáuralo para poder cotizarlo.",
		};
	}
	if (!trabajo || !visitaResult.data || !needsVisitQuotation(trabajo)) {
		return {
			error:
				"Este trabajo ya no está esperando cotización. Recarga la página para ver su estado.",
		};
	}

	// Un trabajo antiguo puede tener su cotización en la etapa, sin fila propia.
	const { data: stageQuotation, error: stageError } = await supabase
		.from("trabajo_quotation_stage")
		.select("trabajo_id")
		.eq("trabajo_id", trabajoId)
		.maybeSingle();
	if (stageError) return { error: RETRY_ERROR };
	if (stageQuotation) {
		return { error: "Este trabajo ya tiene una cotización registrada." };
	}

	const { quotationId, error } = await createQuotationFromVisita(
		supabase,
		visitaResult.data as VisitaPayload,
	);
	if (error || !quotationId) return { error: RETRY_ERROR };

	revalidatePath("/admin/quotations");
	revalidatePath(`/admin/trabajos/${trabajoId}`);
	revalidatePath(`/admin/visits/${trabajoId}`);

	if (user.role === "technician") return { error: null };
	redirect(`/admin/quotations/${quotationId}/edit`);
}
