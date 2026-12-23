"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/features/auth/session";
import { getArchivedWorkError } from "@/features/quotations/archived-work";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { saveTrabajoVentaAction } from "@/features/trabajos/trabajo-stage-actions";

export type SaleActionState = {
	error: string | null;
	success: string | null;
	/** Total vigente de la cotización cuando no es el que la persona vio. */
	quotationTotal?: number;
	/** La venta ya estaba cerrada: con qué quedó, para mostrarla en la tarjeta. */
	closedSale?: { amount: number; confirmedOn: string | null };
	/** Está marcada como no realizada y la persona no lo tenía a la vista. */
	isMarkedLost?: boolean;
};

export async function confirmSaleAction(
	_previousState: SaleActionState,
	formData: FormData,
): Promise<SaleActionState> {
	const result = await saveTrabajoVentaAction(
		{ error: null, success: null },
		formData,
	);

	if (result.error) {
		return result;
	}

	// Revalidar las rutas necesarias
	revalidatePath("/admin/sales");
	revalidatePath("/admin/trabajos");
	revalidatePath("/admin/documents");

	return { error: null, success: result.success };
}

/** Por qué no se marcó como no realizada, con el estado actual de la venta. */
async function explainSaleNotLost(
	supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
	trabajoId: string,
): Promise<SaleActionState> {
	const [archivedError, trabajo, sale] = await Promise.all([
		getArchivedWorkError(supabase, { trabajoId }),
		supabase
			.from("trabajos")
			.select("venta_completed_at")
			.eq("id", trabajoId)
			.maybeSingle(),
		supabase
			.from("trabajo_sale_stage")
			.select("agreed_amount, confirmed_on")
			.eq("trabajo_id", trabajoId)
			.maybeSingle(),
	]);

	if (archivedError) return { error: archivedError, success: null };

	if (!trabajo.data?.venta_completed_at || !sale.data) {
		return {
			error:
				"No se pudo marcar la venta como no realizada. Recarga la página y revisa el trabajo.",
			success: null,
		};
	}

	return {
		error:
			"Esta venta ya se cerró, así que no se marcó como no realizada. La tarjeta muestra cómo quedó.",
		success: null,
		closedSale: {
			amount: Number(sale.data.agreed_amount),
			confirmedOn: sale.data.confirmed_on,
		},
	};
}

export async function markSaleAsLostAction(
	_previousState: SaleActionState,
	formData: FormData,
): Promise<SaleActionState> {
	await requireRole(["admin", "administrative"]);

	const trabajoId = formData.get("trabajo_id") as string;

	if (!trabajoId) {
		return { error: "ID de trabajo no proporcionado", success: null };
	}

	const supabase = await createSupabaseServerClient();

	const archivedError = await getArchivedWorkError(supabase, { trabajoId });
	if (archivedError) return { error: archivedError, success: null };

	// Se decide al escribir: la tarjeta pudo quedarse vieja y otra persona cerrar la
	// venta incluso después de leerla aquí.
	const { error, count } = await supabase
		.from("trabajos")
		.update({ status: "lost" }, { count: "exact" })
		.eq("id", trabajoId)
		.eq("current_stage", "venta")
		.is("venta_completed_at", null)
		.neq("status", "archived");

	if (error) {
		return { error: "Error al marcar venta como perdida", success: null };
	}

	if (count !== 1) return explainSaleNotLost(supabase, trabajoId);

	revalidatePath("/admin/sales");
	revalidatePath("/admin/trabajos");

	return { error: null, success: "Venta marcada como perdida" };
}
