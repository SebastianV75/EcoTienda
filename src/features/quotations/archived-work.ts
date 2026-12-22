import type { createSupabaseServerClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export const ARCHIVED_WORK_ERROR =
	"El trabajo está archivado, así que su cotización y su venta no se pueden cambiar. Restáuralo desde Trabajos archivados para continuar.";

const LOOKUP_ERROR =
	"No se pudo comprobar si el trabajo está archivado. No se guardó ningún cambio; intenta de nuevo.";

/**
 * Motivo por el que no se puede escribir la cotización o la venta, o `null` si se puede.
 * Al editar se mira el trabajo que la cotización tiene guardado, no solo el que
 * manda el formulario.
 */
export async function getArchivedWorkError(
	supabase: Supabase,
	{ quotationId, trabajoId }: { quotationId?: string; trabajoId?: string },
): Promise<string | null> {
	const [quotationResult, trabajoResult] = await Promise.all([
		quotationId
			? supabase
					.from("quotations")
					.select("trabajo:trabajos(status)")
					.eq("id", quotationId)
					.maybeSingle()
			: null,
		trabajoId
			? supabase
					.from("trabajos")
					.select("status")
					.eq("id", trabajoId)
					.maybeSingle()
			: null,
	]);

	if (quotationResult?.error || trabajoResult?.error) return LOOKUP_ERROR;

	const linked = quotationResult?.data?.trabajo;
	const linkedTrabajo = Array.isArray(linked) ? linked[0] : linked;
	return linkedTrabajo?.status === "archived" ||
		trabajoResult?.data?.status === "archived"
		? ARCHIVED_WORK_ERROR
		: null;
}
