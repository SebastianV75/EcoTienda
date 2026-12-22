import type { createSupabaseServerClient } from "@/lib/supabase/server";

import { generateQuotationItemsFromVisita } from "./visita-to-quotation";

/**
 * - `incomplete`: la cotización existe, pero se quedó sin los productos que la visita genera.
 * - `unknown`: no se pudo consultar, así que no se puede afirmar que falte.
 */
export type VisitQuotationStatus =
	| "ready"
	| "missing"
	| "incomplete"
	| "unknown";

export async function getVisitQuotationStatus(
	supabase: Pick<
		Awaited<ReturnType<typeof createSupabaseServerClient>>,
		"from"
	>,
	trabajoId: string,
	visita: Parameters<typeof generateQuotationItemsFromVisita>[0] | null,
): Promise<VisitQuotationStatus> {
	const [quotationResult, legacyResult] = await Promise.all([
		supabase
			.from("quotations")
			.select("id, status, items:quotation_items(id)")
			.eq("trabajo_id", trabajoId)
			.maybeSingle(),
		// Los trabajos anteriores guardaban su cotización en esta etapa.
		supabase
			.from("trabajo_quotation_stage")
			.select("trabajo_id")
			.eq("trabajo_id", trabajoId)
			.maybeSingle(),
	]);

	if (quotationResult.error) return "unknown";
	const quotation = quotationResult.data;
	if (!quotation) {
		if (legacyResult.error) return "unknown";
		return legacyResult.data ? "ready" : "missing";
	}

	const expectsItems =
		visita !== null && generateQuotationItemsFromVisita(visita).length > 0;

	return quotation.status === "draft" &&
		expectsItems &&
		!quotation.items?.length
		? "incomplete"
		: "ready";
}
