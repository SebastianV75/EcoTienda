import type { SupabaseClient } from "@supabase/supabase-js";

import {
	formatAmount,
	isSameAmount,
} from "@/features/quotations/quotation-confirmation";
import { calculateQuotationTotals } from "@/features/quotations/quotation-items";
import type { TrabajoStatus } from "@/types/trabajo";

export type ContractAmount =
	| { status: "ok"; amount: number }
	/** La cotización cambió y falta confirmar la venta con el monto nuevo. */
	| { status: "stale"; error: string }
	/** El trabajo está archivado o su venta no se realizó. */
	| { status: "inactive"; error: string }
	/** No se pudo comprobar. */
	| { status: "unknown"; error: string };

/**
 * Monto con el que se puede emitir el contrato. Mientras la venta sigue abierta,
 * `agreedAmount` es una copia del total de la cotización y puede estar viejo.
 */
export function getContractAmount({
	trabajoStatus,
	isClosed,
	agreedAmount,
	quotationTotal,
}: {
	trabajoStatus: TrabajoStatus;
	isClosed: boolean;
	agreedAmount: number;
	quotationTotal: number | null;
}): ContractAmount {
	if (trabajoStatus === "archived") {
		return {
			status: "inactive",
			error: "El trabajo está archivado. Restáuralo antes de generar el contrato.",
		};
	}
	// Una venta "no realizada" que después se cerró sí se realizó.
	if (trabajoStatus === "lost" && !isClosed) {
		return {
			status: "inactive",
			error:
				"La venta está marcada como no realizada. Si se retomó, confírmala antes de generar el contrato.",
		};
	}
	if (isClosed) return { status: "ok", amount: agreedAmount };
	if (quotationTotal === null) {
		return {
			status: "unknown",
			error: "No se pudo comprobar el total de la cotización. Vuelve a intentarlo.",
		};
	}
	if (!isSameAmount(agreedAmount, quotationTotal)) {
		return {
			status: "stale",
			error: `La cotización cambió de ${formatAmount(agreedAmount)} a ${formatAmount(quotationTotal)}. Confirma la venta con el monto vigente antes de generar el contrato.`,
		};
	}
	return { status: "ok", amount: agreedAmount };
}

/**
 * Un enlace de firma guarda el monto con el que se creó: si ya no es el vigente, o
 * el trabajo ya no está activo, no sirve.
 */
export function isContractOutdated(
	snapshotAmount: unknown,
	current: ContractAmount,
) {
	if (current.status === "unknown") return false;
	return (
		current.status !== "ok" ||
		!isSameAmount(Number(snapshotAmount), current.amount)
	);
}

/**
 * Un contrato firmado solo se repite si ya hay otro monto confirmado. Mientras no se
 * confirme, o si la venta no se realizó, sigue siendo el contrato del trabajo.
 */
export function needsNewSignature(
	signedAmount: unknown,
	current: ContractAmount,
) {
	return current.status === "ok" && isContractOutdated(signedAmount, current);
}

export async function loadContractAmount(
	supabase: Pick<SupabaseClient, "from">,
	trabajoId: string,
): Promise<ContractAmount> {
	const [trabajo, sale, quotation] = await Promise.all([
		supabase
			.from("trabajos")
			.select("status, venta_completed_at")
			.eq("id", trabajoId)
			.maybeSingle(),
		supabase
			.from("trabajo_sale_stage")
			.select("agreed_amount, completed_at")
			.eq("trabajo_id", trabajoId)
			.maybeSingle(),
		supabase
			.from("quotations")
			.select("subtotal, items:quotation_items(amount)")
			.eq("trabajo_id", trabajoId)
			.maybeSingle(),
	]);

	if (trabajo.error || !trabajo.data || sale.error || !sale.data) {
		return {
			status: "unknown",
			error: "No se pudo comprobar el monto de la venta. Vuelve a intentarlo.",
		};
	}

	return getContractAmount({
		trabajoStatus: trabajo.data.status,
		isClosed: Boolean(trabajo.data.venta_completed_at && sale.data.completed_at),
		agreedAmount: Number(sale.data.agreed_amount),
		quotationTotal:
			quotation.error || !quotation.data
				? null
				: calculateQuotationTotals(
						(quotation.data.items ?? []).map((item) => ({
							amount: Number(item.amount),
						})),
						Number(quotation.data.subtotal),
					).total,
	});
}
