"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getBusinessToday } from "@/lib/business-date";
import { requireRole } from "@/features/auth/session";
import { getArchivedWorkError } from "./archived-work";
import {
	ACCEPTED_ZERO_TOTAL_ERROR,
	ZERO_TOTAL_ERROR,
	hasPositiveTotal,
} from "./quotation-confirmation";
import { generateQuotationNumber } from "./quotation-number";
import {
	calculateQuotationTotals,
	normalizeQuotationItems,
	parseQuotationItems,
} from "./quotation-items";
import { claimQuotation, getQuotationVersion } from "./quotation-version";
import type { QuotationItem } from "@/types/quotation";

export type QuotationActionState = {
	error: string | null;
	success?: boolean;
	quotationId?: string;
	version?: string;
	conflictVersion?: string;
};

export type DraftSaveState = {
	success: boolean;
	quotationId?: string;
	version?: string;
	error?: string;
	conflictVersion?: string;
};

// El formulario lo sustituye por un aviso con opciones; el texto cubre las
// pestañas abiertas con una versión anterior de la app.
const CONFLICT_ERROR =
	"La cotización cambió desde que la abriste, así que no se guardó. Copia tus cambios, recarga la página y vuelve a intentarlo.";

const MISSING_QUOTATION_ERROR =
	"Esta cotización ya no existe o no se puede editar. Copia lo que necesites antes de salir de esta pantalla.";

const LINKED_SALE_ERROR =
	"Esta cotización está vinculada a una venta y no se puede eliminar. La cotización y sus productos no cambiaron.";

function getString(formData: FormData, key: string) {
	return formData.get(key)?.toString().trim() ?? "";
}

function logQuotationDatabaseError(
	context: string,
	error: { code?: string } | null,
) {
	if (!error) return;
	console.error("[Quotation database error]", {
		context,
		code: error.code,
	});
}

function isUniqueViolation(error: { code?: string } | null) {
	return error?.code === "23505";
}

function isQuotationNumberTaken(error: { message?: string } | null) {
	return error?.message?.includes("quotation_number") ?? false;
}

/**
 * Aceptar una cotización desde su formulario también la confirma. Las que ya
 * estaban aceptadas en $0 se pueden seguir editando.
 */
async function getZeroTotalError(
	supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
	quotationId: string,
	status: string | undefined,
	items: QuotationItem[],
) {
	if (status !== "accepted") return null;
	if (items.some((item) => hasPositiveTotal(item.amount))) return null;

	const { data, error } = await supabase
		.from("quotations")
		.select("status, total")
		.eq("id", quotationId)
		.maybeSingle();
	if (error) {
		logQuotationDatabaseError("getZeroTotalError", error);
		return "No se pudo validar el total de la cotización.";
	}

	const wasAcceptedAtZero =
		data?.status === "accepted" && !hasPositiveTotal(Number(data.total));
	// Si ya no existe, el guardado responde con su propio aviso.
	return !data || wasAcceptedAtZero ? null : ACCEPTED_ZERO_TOTAL_ERROR;
}

export async function deleteQuotationAction(
	_previousState: QuotationActionState,
	id: string,
): Promise<QuotationActionState> {
	await requireRole(["admin", "administrative"]);
	const supabase = await createSupabaseServerClient();

	const archivedError = await getArchivedWorkError(supabase, {
		quotationId: id,
	});
	if (archivedError) return { error: archivedError };

	const { data: linkedSale, error: linkedSaleError } = await supabase
		.from("trabajo_sale_stage")
		.select("trabajo_id")
		.eq("quotation_id", id)
		.limit(1)
		.maybeSingle();

	if (linkedSaleError) {
		logQuotationDatabaseError("deleteQuotationAction sale", linkedSaleError);
		return { error: "No se pudo validar si la cotización tiene una venta." };
	}

	if (linkedSale) {
		return { error: LINKED_SALE_ERROR };
	}

	// Los productos se eliminan en cascada junto con la cotización. Borrarlos
	// antes los perdería si la base de datos rechaza borrar la cotización.
	const { data: deletedQuotation, error: quotationError } = await supabase
		.from("quotations")
		.delete()
		.eq("id", id)
		.select("id")
		.maybeSingle();

	if (quotationError || !deletedQuotation) {
		logQuotationDatabaseError("deleteQuotationAction", quotationError);
		return {
			error:
				quotationError?.code === "23503"
					? LINKED_SALE_ERROR
					: "No se pudo eliminar la cotización.",
		};
	}

	revalidatePath("/admin/quotations");
	return { error: null, success: true };
}

export async function confirmQuotationAction(
	_previousState: QuotationActionState,
	formData: FormData,
): Promise<QuotationActionState> {
	await requireRole(["admin", "administrative"]);
	const quotationId = formData.get("quotation_id")?.toString();
	const trabajoId = formData.get("trabajo_id")?.toString();
	const returnToTrabajo = formData.get("return_to")?.toString() === "trabajo";

	if (!quotationId || !trabajoId) {
		return { error: "Faltan datos para confirmar la cotización." };
	}

	const supabase = await createSupabaseServerClient();

	const archivedError = await getArchivedWorkError(supabase, {
		quotationId,
		trabajoId,
	});
	if (archivedError) return { error: archivedError };

	// Obtener el total de la cotización
	const { data: quotation, error: quotationFetchError } = await supabase
		.from("quotations")
		.select("id, subtotal, status, supplier_name, updated_at")
		.eq("id", quotationId)
		.eq("trabajo_id", trabajoId)
		.single();

	if (quotationFetchError || !quotation) {
		logQuotationDatabaseError(
			"confirmQuotationAction quotation",
			quotationFetchError,
		);
		return { error: "No se pudo obtener la cotización." };
	}

	// La cotización automática de una visita nace sin proveedor.
	if (!quotation.supplier_name?.trim()) {
		return {
			error:
				"Falta el proveedor. Edita la cotización y complétalo antes de confirmarla.",
		};
	}

	const { data: quotationItems, error: quotationItemsError } = await supabase
		.from("quotation_items")
		.select("amount")
		.eq("quotation_id", quotationId);

	if (quotationItemsError) {
		logQuotationDatabaseError(
			"confirmQuotationAction items",
			quotationItemsError,
		);
		return { error: "No se pudieron obtener los productos de la cotización." };
	}

	const { total } = calculateQuotationTotals(
		(quotationItems ?? []).map((item) => ({ amount: Number(item.amount) })),
		Number(quotation.subtotal),
	);

	if (!hasPositiveTotal(total)) {
		return { error: ZERO_TOTAL_ERROR };
	}

	const { data: trabajo, error: trabajoFetchError } = await supabase
		.from("trabajos")
		.select("current_stage, visita_completed_at, cotizacion_completed_at")
		.eq("id", trabajoId)
		.single();

	if (trabajoFetchError || !trabajo) {
		logQuotationDatabaseError(
			"confirmQuotationAction trabajo",
			trabajoFetchError,
		);
		return { error: "No se pudo validar la etapa del trabajo." };
	}

	if (trabajo.current_stage !== "cotizacion") {
		return {
			error:
				"La cotización solo puede confirmarse cuando el trabajo está en la etapa de Cotización.",
		};
	}

	if (!trabajo.visita_completed_at) {
		return {
			error:
				"La visita técnica debe estar completada antes de confirmar la cotización.",
		};
	}

	const { error: quotationStatusError, count: quotationStatusCount } =
		await supabase
			.from("quotations")
			.update({ status: "accepted" }, { count: "exact" })
			.eq("id", quotationId)
			.eq("trabajo_id", trabajoId)
			// Si alguien la edita mientras tanto, lo que se validó ya no vale.
			.eq("updated_at", quotation.updated_at);

	if (quotationStatusError || quotationStatusCount !== 1) {
		logQuotationDatabaseError(
			"confirmQuotationAction status",
			quotationStatusError,
		);
		if (!quotationStatusError && quotationStatusCount !== 1) {
			console.error("[confirmQuotationAction] Unexpected quotation count", {
				count: quotationStatusCount,
			});
		}
		return {
			error: quotationStatusError
				? "No se pudo confirmar la cotización."
				: "La cotización cambió mientras la confirmabas. Recarga la página, revísala y vuelve a intentarlo.",
		};
	}

	// Actualizar el trabajo para avanzar a la etapa de venta
	const { error: trabajoError, count: trabajoUpdateCount } = await supabase
		.from("trabajos")
		.update(
			{
				current_stage: "venta",
				cotizacion_completed_at: new Date().toISOString(),
			},
			{ count: "exact" },
		)
		.eq("id", trabajoId)
		.eq("current_stage", "cotizacion");

	if (trabajoError || trabajoUpdateCount !== 1) {
		logQuotationDatabaseError(
			"confirmQuotationAction trabajo update",
			trabajoError,
		);
		if (!trabajoError && trabajoUpdateCount !== 1) {
			console.error("[confirmQuotationAction] Unexpected trabajo count", {
				count: trabajoUpdateCount,
			});
		}
		await supabase
			.from("quotations")
			.update({ status: quotation.status }, { count: "exact" })
			.eq("id", quotationId);
		return { error: "No se pudo avanzar el trabajo a la etapa de venta." };
	}

	if (!returnToTrabajo) {
		// La confirmación desde el listado también crea la entrada de venta.
		// Desde la vista del trabajo solo se avanza a Venta para mostrar su formulario.
		const today = getBusinessToday();
		const { error: saleStageError } = await supabase
			.from("trabajo_sale_stage")
			.upsert(
				{
					trabajo_id: trabajoId,
					quotation_id: quotationId,
					confirmed_on: today,
					agreed_amount: total,
					notes: "Venta confirmada desde cotización",
				},
				{ onConflict: "trabajo_id" },
			);

		if (saleStageError) {
			logQuotationDatabaseError(
				"confirmQuotationAction sale stage",
				saleStageError,
			);
			await supabase
				.from("trabajos")
				.update({
					current_stage: trabajo.current_stage,
					cotizacion_completed_at: trabajo.cotizacion_completed_at,
				})
				.eq("id", trabajoId);
			await supabase
				.from("quotations")
				.update({ status: quotation.status })
				.eq("id", quotationId);
			return { error: "No se pudo crear la etapa de venta." };
		}
	}

	revalidatePath("/admin");
	revalidatePath("/admin/quotations");
	revalidatePath(`/admin/quotations/${quotationId}`);
	revalidatePath("/admin/sales");
	revalidatePath("/admin/trabajos");
	revalidatePath(`/admin/trabajos/${trabajoId}`);

	if (returnToTrabajo) {
		redirect(`/admin/trabajos/${trabajoId}`);
	}

	redirect("/admin/sales");
}

export async function createQuotationAction(
	previousState: QuotationActionState,
	formData: FormData,
): Promise<QuotationActionState> {
	// El autoguardado ya creó esta cotización: se actualiza en vez de duplicarla.
	if (getString(formData, "quotation_id")) {
		return updateQuotationAction(previousState, formData);
	}

	await requireRole(["admin", "administrative"]);
	const trabajoId = getString(formData, "trabajo_id");
	const supplierName = getString(formData, "supplier_name");
	const project = getString(formData, "project");
	const termsAndConditions = getString(formData, "terms_and_conditions");
	const orderDeadline = getString(formData, "order_deadline");
	const expectedDelivery = getString(formData, "expected_delivery");

	if (!supplierName) {
		return { error: "El proveedor es obligatorio." };
	}

	if (!project) {
		return { error: "El cliente es obligatorio." };
	}

	const itemsResult = parseQuotationItems(getString(formData, "items"));
	if (itemsResult.error) {
		return { error: itemsResult.error };
	}

	const supabase = await createSupabaseServerClient();

	const archivedError = await getArchivedWorkError(supabase, { trabajoId });
	if (archivedError) return { error: archivedError };

	if (trabajoId) {
		const { data: trabajo, error: trabajoError } = await supabase
			.from("trabajos")
			.select("id, current_stage, visita_completed_at")
			.eq("id", trabajoId)
			.maybeSingle();

		if (trabajoError || !trabajo) {
			logQuotationDatabaseError("createQuotationAction trabajo", trabajoError);
			return { error: "No se encontró el trabajo vinculado." };
		}

		if (
			trabajo.current_stage !== "cotizacion" ||
			!trabajo.visita_completed_at
		) {
			return {
				error:
					"La visita técnica debe estar completada antes de crear una cotización vinculada.",
			};
		}

		const { data: existingQuotation, error: existingQuotationError } =
			await supabase
				.from("quotations")
				.select("id")
				.eq("trabajo_id", trabajoId)
				.maybeSingle();

		if (existingQuotationError) {
			logQuotationDatabaseError(
				"createQuotationAction existing quotation",
				existingQuotationError,
			);
			return { error: "No se pudo validar la cotización existente." };
		}

		if (existingQuotation) {
			return {
				error: "Este trabajo ya tiene una cotización vinculada.",
			};
		}
	}

	const quotationNumber = await generateQuotationNumber();

	// La función crea la cotización y sus productos en una sola transacción: si
	// algo falla, no queda una cotización incompleta.
	const { data: quotationId, error: quotationError } = await supabase.rpc(
		"save_quotation_draft",
		{
			p_quotation_id: null,
			p_trabajo_id: trabajoId || null,
			p_quotation_number: quotationNumber,
			p_supplier_name: supplierName,
			p_project: project,
			p_status: "draft",
			p_terms_and_conditions: termsAndConditions || null,
			p_order_deadline: orderDeadline || null,
			p_expected_delivery: expectedDelivery || null,
			p_items: itemsResult.items,
		},
	);

	if (quotationError || !quotationId) {
		logQuotationDatabaseError("createQuotationAction atomic", quotationError);
		if (isUniqueViolation(quotationError)) {
			return {
				error: isQuotationNumberTaken(quotationError)
					? "Otra persona creó una cotización al mismo tiempo. Intenta de nuevo."
					: "Este trabajo ya tiene una cotización vinculada.",
			};
		}

		// Sin código, la base no confirmó el rechazo: pudo haberse creado.
		return {
			error: quotationError?.code
				? "No se pudo crear la cotización. No se guardó ningún dato."
				: "No se pudo confirmar si la cotización se creó. Búscala en la lista de cotizaciones antes de volver a intentarlo.",
		};
	}

	revalidatePath("/admin");
	revalidatePath("/admin/quotations");
	if (trabajoId) {
		revalidatePath(`/agenda/${trabajoId}`);
		revalidatePath(`/admin/visits/${trabajoId}`);
		revalidatePath(`/admin/trabajos/${trabajoId}`);
	}

	const { version } = await getQuotationVersion(supabase, quotationId);
	return {
		error: null,
		success: true,
		quotationId,
		version: version ?? undefined,
	};
}

export async function updateQuotationAction(
	_previousState: QuotationActionState,
	formData: FormData,
): Promise<QuotationActionState> {
	await requireRole(["admin", "administrative"]);
	const quotationId = getString(formData, "quotation_id");
	const trabajoId = getString(formData, "trabajo_id");
	const supplierName = getString(formData, "supplier_name");
	const project = getString(formData, "project");
	const status = getString(formData, "status");
	const termsAndConditions = getString(formData, "terms_and_conditions");
	const orderDeadline = getString(formData, "order_deadline");
	const expectedDelivery = getString(formData, "expected_delivery");

	if (!supplierName) {
		return { error: "El proveedor es obligatorio." };
	}

	if (!project) {
		return { error: "El cliente es obligatorio." };
	}

	if (!quotationId) {
		return { error: "No se encontró la cotización que se quiere actualizar." };
	}

	const itemsResult = parseQuotationItems(getString(formData, "items"));
	if (itemsResult.error) {
		return { error: itemsResult.error };
	}

	const items = itemsResult.items;
	const supabase = await createSupabaseServerClient();

	const archivedError = await getArchivedWorkError(supabase, {
		quotationId,
		trabajoId,
	});
	if (archivedError) return { error: archivedError };

	const zeroTotalError = await getZeroTotalError(
		supabase,
		quotationId,
		status,
		items,
	);
	if (zeroTotalError) return { error: zeroTotalError };

	const claim = await claimQuotation(
		supabase,
		quotationId,
		getString(formData, "version"),
	);
	if (claim.status === "conflict") {
		return {
			error: CONFLICT_ERROR,
			quotationId,
			conflictVersion: claim.version,
		};
	}
	if (claim.status === "missing") return { error: MISSING_QUOTATION_ERROR };
	if (claim.status === "error") {
		logQuotationDatabaseError("updateQuotationAction claim", claim.error);
		return {
			error:
				"No se pudo actualizar la cotización. Los datos anteriores no cambiaron.",
		};
	}

	// La función guarda la cotización y reemplaza sus productos en una sola
	// transacción: si algo falla, se conservan los datos anteriores.
	const { data: savedQuotationId, error: quotationError } = await supabase.rpc(
		"save_quotation_draft",
		{
			p_quotation_id: quotationId,
			p_trabajo_id: trabajoId || null,
			p_quotation_number: null,
			p_supplier_name: supplierName,
			p_project: project,
			p_status: status || "draft",
			p_terms_and_conditions: termsAndConditions || null,
			p_order_deadline: orderDeadline || null,
			p_expected_delivery: expectedDelivery || null,
			p_items: items,
		},
	);

	if (quotationError || !savedQuotationId) {
		logQuotationDatabaseError("updateQuotationAction atomic", quotationError);
		if (isUniqueViolation(quotationError)) {
			return {
				error: "Este trabajo ya tiene otra cotización vinculada.",
				version: claim.version,
			};
		}

		// Sin código, la base no confirmó el rechazo (por ejemplo, se perdió la
		// respuesta): los cambios pudieron haberse guardado.
		return {
			error: quotationError?.code
				? "No se pudo actualizar la cotización. Los datos anteriores no cambiaron."
				: "No se pudo confirmar si la cotización se guardó. Ábrela en otra pestaña y revisa sus datos antes de volver a guardar.",
			version: claim.version,
		};
	}

	revalidatePath("/admin/quotations");
	revalidatePath("/admin/sales");
	revalidatePath("/admin/trabajos");
	if (trabajoId) {
		revalidatePath(`/agenda/${trabajoId}`);
		revalidatePath(`/admin/visits/${trabajoId}`);
		revalidatePath(`/admin/trabajos/${trabajoId}`);
	}

	const { version } = await getQuotationVersion(supabase, quotationId);
	return {
		error: null,
		success: true,
		quotationId,
		version: version ?? undefined,
	};
}

export async function saveDraftAction(data: {
	quotationId?: string;
	version?: string;
	trabajoId?: string;
	supplierName?: string;
	project?: string;
	status?: string;
	termsAndConditions?: string;
	orderDeadline?: string;
	expectedDelivery?: string;
	items?: QuotationItem[];
}): Promise<DraftSaveState> {
	await requireRole(["admin", "administrative"]);

	if (!data.supplierName?.trim() || !data.project?.trim()) {
		return {
			success: false,
			error: "Completa proveedor y cliente antes de guardar el borrador.",
		};
	}

	const supabase = await createSupabaseServerClient();

	const itemsResult = normalizeQuotationItems(data.items ?? []);
	if (itemsResult.error) {
		return { success: false, error: itemsResult.error };
	}

	const items = itemsResult.items;

	const archivedError = await getArchivedWorkError(supabase, {
		quotationId: data.quotationId,
		trabajoId: data.trabajoId,
	});
	if (archivedError) return { success: false, error: archivedError };

	let quotationNumber: string | null = null;
	if (!data.quotationId) {
		if (data.trabajoId) {
			const { data: existingQuotation, error: existingQuotationError } =
				await supabase
					.from("quotations")
					.select("id")
					.eq("trabajo_id", data.trabajoId)
					.maybeSingle();

			if (existingQuotationError) {
				logQuotationDatabaseError(
					"saveDraftAction existing quotation",
					existingQuotationError,
				);
				return {
					success: false,
					error: "No se pudo validar la cotización existente.",
				};
			}

			if (existingQuotation) {
				return {
					success: false,
					error: "Este trabajo ya tiene una cotización vinculada.",
				};
			}
		}

		quotationNumber = await generateQuotationNumber();
	}

	let claimedVersion: string | undefined;
	if (data.quotationId) {
		const zeroTotalError = await getZeroTotalError(
			supabase,
			data.quotationId,
			data.status,
			items,
		);
		if (zeroTotalError) return { success: false, error: zeroTotalError };

		const claim = await claimQuotation(
			supabase,
			data.quotationId,
			data.version,
		);
		if (claim.status === "conflict") {
			return {
				success: false,
				quotationId: data.quotationId,
				error: CONFLICT_ERROR,
				conflictVersion: claim.version,
			};
		}
		if (claim.status === "missing") {
			return { success: false, error: MISSING_QUOTATION_ERROR };
		}
		if (claim.status === "error") {
			logQuotationDatabaseError("saveDraftAction claim", claim.error);
			return { success: false, error: "No se pudo guardar el borrador." };
		}
		claimedVersion = claim.version;
	}

	const { data: savedQuotationId, error: draftError } = await supabase.rpc(
		"save_quotation_draft",
		{
			p_quotation_id: data.quotationId ?? null,
			p_trabajo_id: data.trabajoId || null,
			p_quotation_number: quotationNumber,
			p_supplier_name: data.supplierName.trim(),
			p_project: data.project.trim(),
			p_status: data.quotationId ? data.status || "draft" : "draft",
			p_terms_and_conditions: data.termsAndConditions || null,
			p_order_deadline: data.orderDeadline || null,
			p_expected_delivery: data.expectedDelivery || null,
			p_items: items,
		},
	);

	if (draftError || !savedQuotationId) {
		logQuotationDatabaseError("saveDraftAction atomic draft", draftError);
		return {
			success: false,
			error:
				data.trabajoId &&
				isUniqueViolation(draftError) &&
				!isQuotationNumberTaken(draftError)
					? "Este trabajo ya tiene una cotización vinculada."
					: "No se pudo guardar el borrador.",
			version: claimedVersion,
		};
	}

	const { version } = await getQuotationVersion(supabase, savedQuotationId);
	return {
		success: true,
		quotationId: savedQuotationId,
		version: version ?? undefined,
	};
}
