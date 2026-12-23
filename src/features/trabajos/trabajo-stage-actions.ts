"use server";

import { revalidatePath } from "next/cache";

import { requireRole } from "@/features/auth/session";
import {
	ARCHIVED_WORK_ERROR,
	getArchivedWorkError,
} from "@/features/quotations/archived-work";
import {
	ZERO_AMOUNT_ERROR,
	ZERO_SALE_AMOUNT_ERROR,
	ZERO_SALE_QUOTATION_ERROR,
	ZERO_TOTAL_ERROR,
	formatAmount,
	getQuotationChangedError,
	hasPositiveTotal,
	isSameAmount,
} from "@/features/quotations/quotation-confirmation";
import { calculateQuotationTotals } from "@/features/quotations/quotation-items";
import { hasSupabaseEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { TrabajoStatus } from "@/types/trabajo";

import {
	canAdvanceTrabajoStage,
	canCompleteTrabajoVenta,
	isTrabajoDescargablesReady,
	isTrabajoQuotationStageComplete,
	isTrabajoSaleStageComplete,
} from "./rules";

export type CotizacionActionState = {
	error: string | null;
	success: string | null;
};

export type CotizacionFormValues = {
	trabajo_id: string;
	scope_summary: string;
	amount: number;
	terms_and_conditions: string;
	outcome: string;
	quotation_type: string;
	rfc: string;
	rpu: string;
};

type CotizacionStagePayload = {
	trabajo_id: string;
	scope_summary: string;
	amount: number;
	terms_and_conditions: string;
	outcome: string;
	quotation_type: string;
	rfc: string;
	rpu: string;
	completed_at: string | null;
};

type ValidCotizacionInput =
	| {
			error: null;
			values: CotizacionFormValues;
			stagePayload: CotizacionStagePayload;
	  }
	| { error: string; values: null; stagePayload?: never };

function getString(formData: FormData, key: string) {
	return formData.get(key)?.toString().trim() ?? "";
}

function getNumber(formData: FormData, key: string) {
	const value = formData.get(key)?.toString().trim() ?? "";
	return value ? Number(value) : NaN;
}

function validateCotizacionInput(formData: FormData): ValidCotizacionInput {
	const values: CotizacionFormValues = {
		trabajo_id: getString(formData, "trabajo_id"),
		scope_summary: getString(formData, "scope_summary"),
		amount: getNumber(formData, "amount"),
		terms_and_conditions: getString(formData, "terms_and_conditions"),
		outcome: getString(formData, "outcome"),
		quotation_type: getString(formData, "quotation_type"),
		rfc: getString(formData, "rfc"),
		rpu: getString(formData, "rpu"),
	};

	const missing: string[] = [];

	if (!values.trabajo_id) missing.push("trabajo");
	if (!values.scope_summary) missing.push("alcance");
	if (!Number.isFinite(values.amount) || values.amount < 0)
		missing.push("monto válido");
	if (!values.terms_and_conditions) missing.push("términos y condiciones");
	if (!values.outcome) missing.push("resultado");
	if (!values.quotation_type) missing.push("tipo de cotización");
	if (!values.rfc) missing.push("RFC");
	if (!values.rpu) missing.push("RPU");

	if (missing.length > 0) {
		return { error: `Completa ${missing.join(", ")}.`, values: null };
	}

	const stagePayload: CotizacionStagePayload = {
		trabajo_id: values.trabajo_id,
		scope_summary: values.scope_summary,
		amount: values.amount,
		terms_and_conditions: values.terms_and_conditions,
		outcome: values.outcome,
		quotation_type: values.quotation_type,
		rfc: values.rfc,
		rpu: values.rpu,
		completed_at: new Date().toISOString(),
	};

	if (!hasPositiveTotal(values.amount)) {
		return { error: ZERO_AMOUNT_ERROR, values: null };
	}

	if (!isTrabajoQuotationStageComplete(stagePayload)) {
		return {
			error: "La cotización no cumple todos los datos obligatorios.",
			values: null,
		};
	}

	return { error: null, values, stagePayload };
}

export type VentaActionState = {
	error: string | null;
	success: string | null;
	/** Total vigente de la cotización cuando no es el que la persona vio. */
	quotationTotal?: number;
	/** La venta ya estaba cerrada: con qué quedó. */
	closedSale?: { amount: number; confirmedOn: string | null };
	/** Está marcada como no realizada y la persona no lo tenía a la vista. */
	isMarkedLost?: boolean;
};

export type VentaFormValues = {
	trabajo_id: string;
	quotation_id: string;
	confirmed_on: string;
	agreed_amount: number;
	notes: string;
};

export type DescargablesActionState = {
	error: string | null;
	success: string | null;
};

export type DescargablesFormValues = {
	trabajo_id: string;
};

type VentaStagePayload = {
	trabajo_id: string;
	quotation_id: string;
	confirmed_on: string;
	agreed_amount: number;
	notes: string;
	completed_at: string | null;
};

type ValidVentaInput =
	| { error: null; values: VentaFormValues; stagePayload: VentaStagePayload }
	| { error: string; values: null; stagePayload?: never };

function validateVentaInput(formData: FormData): ValidVentaInput {
	const values: VentaFormValues = {
		trabajo_id: getString(formData, "trabajo_id"),
		quotation_id:
			getString(formData, "quotation_id") ||
			getString(formData, "quotation_trabajo_id"),
		confirmed_on: getString(formData, "confirmed_on"),
		agreed_amount: getNumber(formData, "agreed_amount"),
		notes: getString(formData, "notes"),
	};

	const missing: string[] = [];

	if (!values.trabajo_id) missing.push("trabajo");
	if (!values.quotation_id) missing.push("cotización vinculada");
	if (!values.confirmed_on) missing.push("fecha de confirmación");
	if (!Number.isFinite(values.agreed_amount) || values.agreed_amount < 0)
		missing.push("monto acordado válido");

	if (missing.length > 0) {
		return { error: `Completa ${missing.join(", ")}.`, values: null };
	}

	if (!/^\d{4}-\d{2}-\d{2}$/.test(values.confirmed_on)) {
		return {
			error: "La fecha de confirmación debe usar el formato YYYY-MM-DD.",
			values: null,
		};
	}

	if (!hasPositiveTotal(values.agreed_amount)) {
		return { error: ZERO_SALE_AMOUNT_ERROR, values: null };
	}

	const stagePayload: VentaStagePayload = {
		trabajo_id: values.trabajo_id,
		quotation_id: values.quotation_id,
		confirmed_on: values.confirmed_on,
		agreed_amount: values.agreed_amount,
		notes: values.notes,
		completed_at: new Date().toISOString(),
	};

	if (!isTrabajoSaleStageComplete(stagePayload)) {
		return {
			error: "La venta no cumple todos los datos obligatorios.",
			values: null,
		};
	}

	return { error: null, values, stagePayload };
}

const MARKED_LOST_ERROR =
	"Esta venta está marcada como no realizada, así que no se cerró. Si el cliente la retomó, confírmala desde el trabajo.";

const UNKNOWN_CLOSE_ERROR =
	"No se pudo comprobar si la venta se cerró. Recarga la página y revisa su monto antes de volver a intentarlo.";

/** La base también rechaza cerrar en $0: 20261222110000_block_zero_sales.sql. */
function getZeroSaleError(error: { code?: string } | null) {
	if (error?.code === "ZS001") return ZERO_SALE_AMOUNT_ERROR;
	if (error?.code === "ZS002") return ZERO_SALE_QUOTATION_ERROR;
	return null;
}

type TrabajoSnapshot = {
	id: string;
	current_stage: "agenda" | "visita" | "cotizacion" | "venta" | "descargables";
	visita_completed_at: string | null;
	cotizacion_completed_at: string | null;
	venta_completed_at: string | null;
	descargables_completed_at: string | null;
};

type SaleTrabajoSnapshot = TrabajoSnapshot & { status: TrabajoStatus };

type QuotationStageSnapshot = CotizacionStagePayload;

type SaleStageSnapshot = {
	trabajo_id: string;
	quotation_id: string;
	confirmed_on: string;
	agreed_amount: number;
	notes: string;
	completed_at: string | null;
};

async function restoreTrabajo(
	supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
	snapshot: TrabajoSnapshot | null,
) {
	if (!snapshot) return;
	await supabase.from("trabajos").upsert(snapshot, { onConflict: "id" });
}

async function restoreQuotationStage(
	supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
	snapshot: QuotationStageSnapshot | null,
) {
	if (!snapshot) return;
	await supabase
		.from("trabajo_quotation_stage")
		.upsert(snapshot, { onConflict: "trabajo_id" });
}

/**
 * Guarda la venta solo si sigue como se leyó, para no pisar la de otra persona
 * que la esté cerrando al mismo tiempo.
 */
async function writeSaleStage(
	supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
	snapshot: SaleStageSnapshot | null,
	payload: VentaStagePayload,
) {
	if (!snapshot) {
		const { error } = await supabase.from("trabajo_sale_stage").insert(payload);
		return error?.code === "23505"
			? { error: null, taken: true }
			: { error, taken: false };
	}

	const update = supabase
		.from("trabajo_sale_stage")
		.update(payload, { count: "exact" })
		.eq("trabajo_id", payload.trabajo_id);
	const { error, count } = await (snapshot.completed_at
		? update.eq("completed_at", snapshot.completed_at)
		: update.is("completed_at", null));
	return { error, taken: !error && count !== 1 };
}

/**
 * Mientras una venta se cierra ya tiene `completed_at` pero su trabajo sigue
 * abierto. Pasado este tiempo es un cierre que se cortó y se puede retomar.
 */
const SALE_CLOSE_WINDOW_MS = 2 * 60 * 1000;

function isSaleBeingClosed(saleStage: SaleStageSnapshot | null) {
	return Boolean(
		saleStage?.completed_at &&
			Date.now() - Date.parse(saleStage.completed_at) < SALE_CLOSE_WINDOW_MS,
	);
}

/**
 * Deshace un cierre y comprueba que no quede nada de él. `completedAt` identifica
 * lo que escribió este intento: si otra persona cerró la venta mientras tanto, la
 * suya no se toca.
 */
async function undoSaleClose(
	supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
	trabajo: SaleTrabajoSnapshot,
	saleStage: SaleStageSnapshot | null,
	completedAt: string,
) {
	const fail = (error: { code?: string; message?: string } | null) => {
		console.error("[undoSaleClose] No se pudo deshacer el cierre", {
			trabajoId: trabajo.id,
			code: error?.code,
			message: error?.message,
		});
		return false;
	};

	const { error: trabajoError, count: reopened } = await supabase
		.from("trabajos")
		.update(
			{
				current_stage: trabajo.current_stage,
				venta_completed_at: trabajo.venta_completed_at,
			},
			{ count: "exact" },
		)
		.eq("id", trabajo.id)
		.eq("venta_completed_at", completedAt);

	// Con el trabajo todavía cerrado, su venta debe conservar los datos.
	if (trabajoError) return fail(trabajoError);

	// El cierre le quitó la marca de no realizada. Si mientras tanto lo archivaron,
	// sigue archivado y la marca vuelve al restaurarlo.
	if (reopened && trabajo.status === "lost") {
		for (const [status, mark] of [
			["open", { status: "lost" }],
			["archived", { archived_previous_status: "lost" }],
		] as const) {
			const { error } = await supabase
				.from("trabajos")
				.update(mark)
				.eq("id", trabajo.id)
				.eq("status", status);
			if (error) return fail(error);
		}
	}

	if (!saleStage) {
		const { error } = await supabase
			.from("trabajo_sale_stage")
			.delete()
			.eq("trabajo_id", trabajo.id)
			.eq("completed_at", completedAt);
		if (error) return fail(error);
	}

	// Vuelve a quedar abierta. También cubre una venta nueva que los permisos no
	// dejaron borrar: el borrado no da error, solo no borra.
	const { error: saleStageError } = await supabase
		.from("trabajo_sale_stage")
		.update({ ...saleStage, completed_at: null })
		.eq("trabajo_id", trabajo.id)
		.eq("completed_at", completedAt);
	if (saleStageError) return fail(saleStageError);

	const { data: remaining, error: remainingError } = await supabase
		.from("trabajo_sale_stage")
		.select("trabajo_id")
		.eq("trabajo_id", trabajo.id)
		.eq("completed_at", completedAt);
	return remainingError || remaining.length > 0 ? fail(remainingError) : true;
}

/** El mismo total que muestran las pantallas. */
async function getCanonicalQuotation(
	supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
	trabajoId: string,
) {
	const { data, error } = await supabase
		.from("quotations")
		.select("id, subtotal, items:quotation_items(amount)")
		.eq("trabajo_id", trabajoId)
		.maybeSingle();

	if (error || !data) return null;

	const { total } = calculateQuotationTotals(
		(data.items ?? []).map((item) => ({ amount: Number(item.amount) })),
		Number(data.subtotal),
	);
	return { id: data.id as string, total };
}

type LegacyQuotationSnapshot = {
	id: string;
	total: number | string | null;
	project: string | null;
	terms_and_conditions: string | null;
};

/**
 * Keeps the sale FK-compatible projection aligned with the canonical
 * `quotations` row. The legacy stage is not authoritative for price or
 * scope; it only remains until the sale FK is migrated to quotations.
 */
async function ensureTrabajoQuotationStage(
	supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
	trabajoId: string,
	completedAt: string | null,
): Promise<{
	stage: QuotationStageSnapshot | null;
	created: boolean;
	error: string | null;
}> {
	const [existingStageResult, canonicalQuotationResult] = await Promise.all([
		supabase
			.from("trabajo_quotation_stage")
			.select(
				"trabajo_id, scope_summary, amount, terms_and_conditions, outcome, quotation_type, rfc, rpu, completed_at",
			)
			.eq("trabajo_id", trabajoId)
			.maybeSingle(),
		supabase
			.from("quotations")
			.select("id, total, project, terms_and_conditions")
			.eq("trabajo_id", trabajoId)
			.maybeSingle(),
	]);

	if (existingStageResult.error || canonicalQuotationResult.error) {
		return {
			stage: null,
			created: false,
			error:
				existingStageResult.error?.message ??
				canonicalQuotationResult.error?.message ??
				"No se pudo leer la cotización vinculada.",
		};
	}

	const existingStage =
		existingStageResult.data as QuotationStageSnapshot | null;
	const canonicalQuotation =
		canonicalQuotationResult.data as LegacyQuotationSnapshot | null;

	if (!canonicalQuotation && existingStage) {
		// Preserve old stage-only records until they are migrated explicitly.
		return { stage: existingStage, created: false, error: null };
	}

	if (!canonicalQuotation) {
		return {
			stage: null,
			created: false,
			error: "No existe una cotización vinculada al trabajo.",
		};
	}

	const amount = Number(canonicalQuotation.total);
	if (!Number.isFinite(amount) || amount < 0) {
		return {
			stage: null,
			created: false,
			error: "La cotización vinculada no tiene un total válido.",
		};
	}

	const payload: QuotationStageSnapshot = {
		trabajo_id: trabajoId,
		scope_summary:
			canonicalQuotation.project?.trim() ||
			existingStage?.scope_summary ||
			"Cotización aceptada",
		amount,
		terms_and_conditions:
			canonicalQuotation.terms_and_conditions?.trim() ??
			existingStage?.terms_and_conditions ??
			"",
		outcome: existingStage?.outcome || "approved",
		quotation_type: existingStage?.quotation_type || "Cotización general",
		rfc: existingStage?.rfc || "",
		rpu: existingStage?.rpu || "",
		completed_at: existingStage?.completed_at ?? completedAt,
	};

	const { data: projectedStage, error: projectionError } = await supabase
		.from("trabajo_quotation_stage")
		.upsert(payload, { onConflict: "trabajo_id" })
		.select(
			"trabajo_id, scope_summary, amount, terms_and_conditions, outcome, quotation_type, rfc, rpu, completed_at",
		)
		.single();

	if (projectionError || !projectedStage) {
		return {
			stage: null,
			created: false,
			error:
				projectionError?.message ??
				"No se pudo sincronizar la cotización vinculada.",
		};
	}

	return {
		stage: projectedStage as QuotationStageSnapshot,
		created: !existingStage,
		error: null,
	};
}

async function removeCreatedQuotationStage(
	supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
	trabajoId: string,
) {
	await supabase
		.from("trabajo_quotation_stage")
		.delete()
		.eq("trabajo_id", trabajoId);
}

export async function saveTrabajoCotizacionAction(
	_previousState: CotizacionActionState,
	formData: FormData,
): Promise<CotizacionActionState> {
	if (hasSupabaseEnv()) {
		await requireRole(["admin", "administrative"]);
	}

	const result = validateCotizacionInput(formData);

	if (result.error || !result.values) {
		return { error: result.error, success: null };
	}

	const supabase = await createSupabaseServerClient();
	const completionIso = result.stagePayload.completed_at;

	const archivedError = await getArchivedWorkError(supabase, {
		trabajoId: result.values.trabajo_id,
	});
	if (archivedError) return { error: archivedError, success: null };

	const [trabajoSnapshotResult, quotationStageSnapshotResult] =
		await Promise.all([
			supabase
				.from("trabajos")
				.select(
					"id, current_stage, visita_completed_at, cotizacion_completed_at, venta_completed_at, descargables_completed_at",
				)
				.eq("id", result.values.trabajo_id)
				.maybeSingle(),
			supabase
				.from("trabajo_quotation_stage")
				.select(
					"trabajo_id, scope_summary, amount, terms_and_conditions, outcome, quotation_type, rfc, rpu, completed_at",
				)
				.eq("trabajo_id", result.values.trabajo_id)
				.maybeSingle(),
		]);

	if (trabajoSnapshotResult.error || quotationStageSnapshotResult.error) {
		return {
			error: "No se pudo preparar la cotización para guardarse.",
			success: null,
		};
	}

	const trabajoSnapshot =
		(trabajoSnapshotResult.data as TrabajoSnapshot | null) ?? null;
	const quotationStageSnapshot =
		(quotationStageSnapshotResult.data as QuotationStageSnapshot | null) ??
		null;

	if (
		!trabajoSnapshot ||
		!trabajoSnapshot.visita_completed_at ||
		!canAdvanceTrabajoStage(
			trabajoSnapshot.current_stage,
			"venta",
			!!result.stagePayload.completed_at,
		)
	) {
		return {
			error:
				"La visita debe estar completada y el trabajo debe estar en la etapa de Cotización.",
			success: null,
		};
	}

	const { data: linkedQuotation, error: linkedQuotationError } = await supabase
		.from("quotations")
		.select("total")
		.eq("trabajo_id", result.values.trabajo_id)
		.maybeSingle();

	if (linkedQuotationError) {
		return {
			error: "No se pudo validar el total de la cotización.",
			success: null,
		};
	}
	if (linkedQuotation && !hasPositiveTotal(Number(linkedQuotation.total))) {
		return { error: ZERO_TOTAL_ERROR, success: null };
	}

	const { error: cotizacionError } = await supabase
		.from("trabajo_quotation_stage")
		.upsert(result.stagePayload, { onConflict: "trabajo_id" });

	if (cotizacionError) {
		console.error("[saveTrabajoCotizacionAction] Error al guardar etapa", {
			trabajoId: result.values.trabajo_id,
			code: cotizacionError.code,
			message: cotizacionError.message,
			details: cotizacionError.details,
			hint: cotizacionError.hint,
		});
		return { error: "No se pudo guardar la cotización.", success: null };
	}

	const { error: trabajoError, count: trabajoUpdateCount } = await supabase
		.from("trabajos")
		.update(
			{
				current_stage: "venta",
				cotizacion_completed_at: completionIso,
			},
			{ count: "exact" },
		)
		.eq("id", result.values.trabajo_id)
		.eq("current_stage", "cotizacion");

	if (trabajoError || trabajoUpdateCount !== 1) {
		await restoreTrabajo(supabase, trabajoSnapshot);
		await restoreQuotationStage(supabase, quotationStageSnapshot);
		return {
			error: "Se guardó la cotización, pero no se pudo avanzar el trabajo.",
			success: null,
		};
	}

	revalidatePath("/admin/trabajos");
	revalidatePath(`/admin/trabajos/${result.values.trabajo_id}`);
	revalidatePath(`/admin/visits/${result.values.trabajo_id}`);
	revalidatePath("/admin/documents");
	revalidatePath("/admin/documents/trabajos");
	revalidatePath("/admin/documents/carta-poder/preview");
	revalidatePath("/admin/documents/ubicacion-cliente/preview");
	revalidatePath("/admin/documents/diagrama-unifilar/preview");

	return {
		error: null,
		success: "Cotización confirmada y trabajo avanzado a Venta.",
	};
}

export async function saveTrabajoVentaAction(
	_previousState: VentaActionState,
	formData: FormData,
): Promise<VentaActionState> {
	if (hasSupabaseEnv()) {
		await requireRole(["admin", "administrative"]);
	}

	const result = validateVentaInput(formData);

	if (result.error || !result.values) {
		return { error: result.error, success: null };
	}

	const supabase = await createSupabaseServerClient();

	const [trabajoSnapshotResult, saleStageSnapshotResult] = await Promise.all([
		supabase
			.from("trabajos")
			.select(
				"id, status, current_stage, visita_completed_at, cotizacion_completed_at, venta_completed_at, descargables_completed_at",
			)
			.eq("id", result.values.trabajo_id)
			.maybeSingle(),
		supabase
			.from("trabajo_sale_stage")
			.select(
				"trabajo_id, quotation_id, confirmed_on, agreed_amount, notes, completed_at",
			)
			.eq("trabajo_id", result.values.trabajo_id)
			.maybeSingle(),
	]);

	if (trabajoSnapshotResult.error || saleStageSnapshotResult.error) {
		console.error("[saveTrabajoVentaAction] Error al preparar venta", {
			trabajoError: trabajoSnapshotResult.error?.message,
			saleStageError: saleStageSnapshotResult.error?.message,
		});
		return {
			error: "No se pudo preparar la venta para guardarse.",
			success: null,
		};
	}

	const trabajoSnapshot =
		(trabajoSnapshotResult.data as SaleTrabajoSnapshot | null) ?? null;
	const saleStageSnapshot =
		(saleStageSnapshotResult.data as SaleStageSnapshot | null) ?? null;

	if (trabajoSnapshot?.status === "archived") {
		return { error: ARCHIVED_WORK_ERROR, success: null };
	}

	// Con una sola de las dos fechas el cierre quedó a medias, y se puede completar.
	if (trabajoSnapshot?.venta_completed_at && saleStageSnapshot?.completed_at) {
		const amount = Number(saleStageSnapshot.agreed_amount);
		return {
			error: `Esta venta ya estaba cerrada por ${formatAmount(amount)}, así que no se guardó este cierre.`,
			success: null,
			closedSale: { amount, confirmedOn: saleStageSnapshot.confirmed_on },
		};
	}

	if (
		!trabajoSnapshot ||
		!canCompleteTrabajoVenta(
			trabajoSnapshot.current_stage,
			trabajoSnapshot.cotizacion_completed_at,
		)
	) {
		return {
			error: "La cotización debe estar completada antes de confirmar la venta.",
			success: null,
		};
	}

	// Retomar una venta no realizada es válido, pero solo a sabiendas.
	const isRetaken = trabajoSnapshot.status === "lost";
	if (isRetaken && getString(formData, "sale_status") !== "lost") {
		return { error: MARKED_LOST_ERROR, success: null, isMarkedLost: true };
	}

	if (isSaleBeingClosed(saleStageSnapshot)) {
		return {
			error:
				"Ya hay un cierre de esta venta en curso, así que no se guardó este. Espera dos minutos, recarga la página y revísala.",
			success: null,
		};
	}

	const canonicalQuotation = await getCanonicalQuotation(
		supabase,
		trabajoSnapshot.id,
	);

	if (!canonicalQuotation) {
		return {
			error: "No existe una cotización canónica válida para guardar la venta.",
			success: null,
		};
	}

	// La cotización pudo volver a borrador y quedar en $0 después de confirmarse.
	if (!hasPositiveTotal(canonicalQuotation.total)) {
		return { error: ZERO_SALE_QUOTATION_ERROR, success: null };
	}

	// Se compara la cotización con la que la persona vio, no con el monto acordado:
	// ese puede ser distinto a propósito.
	const seenTotal = getNumber(formData, "quotation_total");
	if (!isSameAmount(seenTotal, canonicalQuotation.total)) {
		return {
			error: getQuotationChangedError(seenTotal, canonicalQuotation.total),
			success: null,
			quotationTotal: canonicalQuotation.total,
		};
	}

	const quotationStageResult = await ensureTrabajoQuotationStage(
		supabase,
		trabajoSnapshot.id,
		trabajoSnapshot.cotizacion_completed_at,
	);

	if (quotationStageResult.error || !quotationStageResult.stage) {
		console.error(
			"[saveTrabajoVentaAction] Error al preparar cotización vinculada",
			{
				trabajoId: trabajoSnapshot.id,
				message: quotationStageResult.error,
			},
		);
		return {
			error: "No existe una cotización vinculada válida para guardar la venta.",
			success: null,
		};
	}

	const completedAt = new Date().toISOString();
	const salePayload: VentaStagePayload = {
		...result.stagePayload,
		completed_at: completedAt,
		quotation_id: canonicalQuotation.id,
	};

	const { error: ventaError, taken } = await writeSaleStage(
		supabase,
		saleStageSnapshot,
		salePayload,
	);

	if (taken) {
		return {
			error:
				"Otra persona cambió esta venta al mismo tiempo, así que no se guardó la tuya. Recarga la página y revísala.",
			success: null,
		};
	}

	if (ventaError) {
		console.error("[saveTrabajoVentaAction] Error al guardar etapa de venta", {
			trabajoId: result.values.trabajo_id,
			code: ventaError.code,
			message: ventaError.message,
			details: ventaError.details,
			hint: ventaError.hint,
		});
		// La base pudo guardarla aunque la respuesta no haya llegado.
		const undone = await undoSaleClose(
			supabase,
			trabajoSnapshot,
			saleStageSnapshot,
			completedAt,
		);
		if (undone && quotationStageResult.created) {
			await removeCreatedQuotationStage(supabase, trabajoSnapshot.id);
		}
		return {
			error: undone
				? (getZeroSaleError(ventaError) ?? "No se pudo guardar la venta.")
				: UNKNOWN_CLOSE_ERROR,
			success: null,
		};
	}

	const { error: trabajoError, count: trabajoUpdateCount } = await supabase
		.from("trabajos")
		.update(
			{
				current_stage: "descargables",
				venta_completed_at: completedAt,
				...(isRetaken ? { status: "open" } : {}),
			},
			{ count: "exact" },
		)
		.eq("id", result.values.trabajo_id)
		.eq("current_stage", "venta")
		// Si mientras tanto se marcó como no realizada o se archivó, no se cierra.
		.eq("status", trabajoSnapshot.status);

	if (trabajoError || trabajoUpdateCount !== 1) {
		console.error("[saveTrabajoVentaAction] Error al completar trabajo", {
			trabajoId: result.values.trabajo_id,
			code: trabajoError?.code,
			message: trabajoError?.message,
			details: trabajoError?.details,
			hint: trabajoError?.hint,
			count: trabajoUpdateCount,
		});
		const undone = await undoSaleClose(
			supabase,
			trabajoSnapshot,
			saleStageSnapshot,
			completedAt,
		);
		if (undone && trabajoError && quotationStageResult.created) {
			await removeCreatedQuotationStage(supabase, trabajoSnapshot.id);
		}
		return {
			error: undone
				? trabajoError
					? (getZeroSaleError(trabajoError) ??
						"No se pudo cerrar la venta. Recarga la página y vuelve a intentarlo.")
					: "Otra persona cambió este trabajo mientras cerrabas la venta, así que no se cerró. Recarga la página y revísalo."
				: UNKNOWN_CLOSE_ERROR,
			success: null,
		};
	}

	// La cotización pudo cambiar entre la revisión y el cierre. Si sigue igual ya
	// cerrada la venta, el monto que se confirmó era el vigente.
	const currentQuotation = await getCanonicalQuotation(
		supabase,
		trabajoSnapshot.id,
	);
	if (
		!currentQuotation ||
		!isSameAmount(currentQuotation.total, canonicalQuotation.total)
	) {
		const undone = await undoSaleClose(
			supabase,
			trabajoSnapshot,
			saleStageSnapshot,
			completedAt,
		);
		if (undone && quotationStageResult.created) {
			await removeCreatedQuotationStage(supabase, trabajoSnapshot.id);
		}
		if (!undone) return { error: UNKNOWN_CLOSE_ERROR, success: null };
		if (!currentQuotation) {
			return {
				error:
					"No se pudo comprobar el total de la cotización, así que la venta no se cerró. Vuelve a intentarlo.",
				success: null,
			};
		}
		if (!hasPositiveTotal(currentQuotation.total)) {
			return { error: ZERO_SALE_QUOTATION_ERROR, success: null };
		}
		return {
			error: getQuotationChangedError(
				canonicalQuotation.total,
				currentQuotation.total,
			),
			success: null,
			quotationTotal: currentQuotation.total,
		};
	}

	revalidatePath("/admin");
	revalidatePath("/admin/trabajos");
	revalidatePath(`/admin/trabajos/${result.values.trabajo_id}`);
	revalidatePath(`/admin/visits/${result.values.trabajo_id}`);
	revalidatePath("/admin/sales");
	revalidatePath("/admin/descargables");

	return {
		error: null,
		success: "Venta confirmada y trabajo avanzado a Descargables.",
	};
}

function validateDescargablesInput(formData: FormData):
	| {
			error: null;
			values: DescargablesFormValues;
			stagePayload: { trabajo_id: string; completed_at: string | null };
	  }
	| { error: string; values: null; stagePayload?: never } {
	const values: DescargablesFormValues = {
		trabajo_id: getString(formData, "trabajo_id"),
	};

	if (!values.trabajo_id) {
		return { error: "Selecciona un trabajo.", values: null };
	}

	return {
		error: null,
		values,
		stagePayload: {
			trabajo_id: values.trabajo_id,
			completed_at: new Date().toISOString(),
		},
	};
}

const ARCHIVED_DESCARGABLES_ERROR =
	"El trabajo está archivado, así que sus descargables no se pueden completar. Restáuralo desde Trabajos archivados para continuar.";

export async function saveTrabajoDescargablesAction(
	_previousState: DescargablesActionState,
	formData: FormData,
): Promise<DescargablesActionState> {
	if (hasSupabaseEnv()) {
		await requireRole(["admin", "administrative"]);
	}

	const result = validateDescargablesInput(formData);

	if (result.error || !result.values) {
		return { error: result.error, success: null };
	}

	const supabase = await createSupabaseServerClient();
	const completionIso = result.stagePayload.completed_at;

	const { data: trabajoData, error: trabajoSnapshotError } = await supabase
		.from("trabajos")
		.select(
			"id, status, current_stage, visita_completed_at, cotizacion_completed_at, venta_completed_at, descargables_completed_at",
		)
		.eq("id", result.values.trabajo_id)
		.maybeSingle();

	if (trabajoSnapshotError) {
		return {
			error: "No se pudo preparar Descargables para guardarse.",
			success: null,
		};
	}

	const trabajoSnapshot = (trabajoData as TrabajoSnapshot | null) ?? null;

	if (trabajoData?.status === "archived") {
		return { error: ARCHIVED_DESCARGABLES_ERROR, success: null };
	}

	if (!trabajoSnapshot || !isTrabajoDescargablesReady(trabajoSnapshot)) {
		return {
			error:
				"La etapa anterior (Venta) debe estar completada antes de avanzar.",
			success: null,
		};
	}

	if (trabajoSnapshot.descargables_completed_at) {
		return { error: null, success: "Descargables ya estaba completado." };
	}

	const { count, error: trabajoError } = await supabase
		.from("trabajos")
		.update(
			{
				current_stage: "descargables",
				descargables_completed_at: completionIso,
			},
			{ count: "exact" },
		)
		.eq("id", result.values.trabajo_id)
		// Si mientras tanto se archivó o se deshizo el cierre de la venta, no se completa.
		.eq("venta_completed_at", trabajoSnapshot.venta_completed_at)
		.neq("status", "archived");

	if (trabajoError || count !== 1) {
		return {
			error:
				"No se pudo completar Descargables. Recarga la página para ver cómo quedó el trabajo.",
			success: null,
		};
	}

	revalidatePath("/admin/trabajos");
	revalidatePath(`/admin/trabajos/${result.values.trabajo_id}`);
	revalidatePath("/admin/descargables");
	revalidatePath("/admin/documents");
	revalidatePath("/admin/documents/trabajos");
	revalidatePath("/admin/documents/carta-poder/preview");
	revalidatePath("/admin/documents/ubicacion-cliente/preview");
	revalidatePath("/admin/documents/diagrama-unifilar/preview");

	return {
		error: null,
		success: "Descargables completado.",
	};
}
