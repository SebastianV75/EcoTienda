import { cache } from "react";

import {
	getPageRange,
	isPageOutOfRange,
	type ListPage,
} from "@/lib/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { calculateQuotationTotals } from "./quotation-items";
import { quotationStatusOrder, type QuotationStatus } from "./quotation-status";
import type { Supplier } from "@/types/quotation";

export type QuotationListItem = {
	id: string;
	quotation_number: string | null;
	trabajo_id: string | null;
	supplier_name: string;
	project: string | null;
	subtotal: number;
	total: number;
	status: string;
	current_stage: string | null;
	created_at: string;
};

export type QuotationItem = {
	id: string;
	quotation_id: string;
	type: "product" | "section" | "note";
	product_name: string;
	quantity: number;
	unit: string;
	unit_price: number;
	amount: number;
	sort_order: number;
};

export type QuotationDetail = {
	id: string;
	quotation_number: string | null;
	trabajo_id: string | null;
	supplier_name: string;
	project: string | null;
	terms_and_conditions: string | null;
	order_deadline: string | null;
	expected_delivery: string | null;
	subtotal: number;
	total: number;
	status: string;
	created_at: string;
	updated_at: string;
	items: QuotationItem[];
};

export const getSuppliers = cache(async (query?: string) => {
	const supabase = await createSupabaseServerClient();
	let request = supabase
		.from("suppliers")
		.select("id, name, nif, email, phone, reference, created_at, updated_at")
		.order("name", { ascending: true });

	if (query) {
		const normalized = query.trim();
		if (normalized) {
			request = request.or(
				`name.ilike.%${normalized}%,nif.ilike.%${normalized}%,email.ilike.%${normalized}%,reference.ilike.%${normalized}%`,
			);
		}
	}

	const { data, error } = await request;

	if (error) {
		throw new Error("No se pudieron cargar los proveedores.");
	}

	return (data ?? []) as Supplier[];
});

export const getSupplierById = cache(async (id: string) => {
	const supabase = await createSupabaseServerClient();
	const { data, error } = await supabase
		.from("suppliers")
		.select("id, name, nif, email, phone, reference, created_at, updated_at")
		.eq("id", id)
		.single();

	if (error) {
		throw new Error("No se pudo cargar el proveedor.");
	}

	return data as Supplier;
});

type QuotationClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

// `quotations` es la fuente canónica. Incluimos tanto cotizaciones vinculadas
// como independientes para no ocultar históricos aceptados; solo se excluyen
// las de trabajos archivados.
function selectVisibleQuotations(
	supabase: QuotationClient,
	query: string,
	options: { head?: boolean } = {},
) {
	let request = supabase
		.from("quotations")
		.select(
			"id, quotation_number, trabajo_id, supplier_name, project, subtotal, total, status, created_at, trabajo:trabajos(current_stage), items:quotation_items(amount)",
			{ count: "exact", head: options.head },
		)
		.neq("trabajo.status", "archived")
		.or("trabajo_id.is.null,trabajo.not.is.null");

	if (query) {
		request = request.or(
			`quotation_number.ilike.%${query}%,supplier_name.ilike.%${query}%,project.ilike.%${query}%`,
		);
	}

	return request;
}

async function loadQuotations(
	supabase: QuotationClient,
	query: string,
	page: number,
): Promise<{ items: QuotationListItem[]; total: number }> {
	const { data, error, count } = await selectVisibleQuotations(supabase, query)
		.order("created_at", { ascending: false })
		// Desempate: sin él, un registro podría repetirse o faltar entre páginas.
		.order("id")
		.range(...getPageRange(page));

	if (isPageOutOfRange(error)) {
		return { items: [], total: 0 };
	}

	if (error) {
		throw new Error("No se pudieron cargar las cotizaciones.");
	}

	const items = (data ?? []).map(({ trabajo, items, ...quotation }) => {
		const linkedTrabajo = Array.isArray(trabajo) ? trabajo[0] : trabajo;
		return {
			...quotation,
			current_stage: linkedTrabajo?.current_stage ?? null,
			...calculateQuotationTotals(
				(items ?? []).map((item) => ({ amount: Number(item.amount) })),
				Number(quotation.subtotal),
			),
		} as QuotationListItem;
	});

	return { items, total: count ?? items.length };
}

/** Una página de la lista; si la página pedida ya no existe, devuelve la primera. */
export const getQuotationsPage = cache(
	async (query: string, page: number): Promise<ListPage<QuotationListItem>> => {
		const supabase = await createSupabaseServerClient();
		const search = query.trim();
		const result = await loadQuotations(supabase, search, page);
		return page > 1 && result.items.length === 0
			? { ...(await loadQuotations(supabase, search, 1)), page: 1 }
			: { ...result, page };
	},
);

/** Cuenta en la base todas las cotizaciones de la búsqueda, no solo las de la página. */
export const getQuotationStatusCounts = cache(
	async (query: string): Promise<Record<QuotationStatus, number>> => {
		const supabase = await createSupabaseServerClient();
		const counts = await Promise.all(
			quotationStatusOrder.map(async (status) => {
				const { count, error } = await selectVisibleQuotations(
					supabase,
					query.trim(),
					{ head: true },
				).eq("status", status);

				if (error) {
					throw new Error("No se pudieron contar las cotizaciones.");
				}

				return [status, count ?? 0] as const;
			}),
		);
		return Object.fromEntries(counts) as Record<QuotationStatus, number>;
	},
);

export const getQuotationById = cache(async (id: string) => {
	const supabase = await createSupabaseServerClient();

	const { data: quotation, error: quotationError } = await supabase
		.from("quotations")
		.select("*, trabajo:trabajos(status)")
		.eq("id", id)
		.single();

	if (quotationError || !quotation) {
		throw new Error("No se pudo cargar la cotización.");
	}

	const linkedTrabajo = Array.isArray(quotation.trabajo)
		? quotation.trabajo[0]
		: quotation.trabajo;
	if (linkedTrabajo?.status === "archived") {
		throw new Error("La cotización pertenece a un trabajo archivado.");
	}

	const { data: items, error: itemsError } = await supabase
		.from("quotation_items")
		.select("*")
		.eq("quotation_id", id)
		.order("sort_order", { ascending: true });

	if (itemsError) {
		throw new Error("No se pudieron cargar los productos.");
	}

	const quotationItems = (items ?? []) as QuotationItem[];
	return {
		...quotation,
		...calculateQuotationTotals(quotationItems, Number(quotation.subtotal)),
		items: quotationItems,
	} as QuotationDetail;
});

export const getQuotationByTrabajoId = cache(async (trabajoId: string) => {
	const supabase = await createSupabaseServerClient();
	const { data, error } = await supabase
		.from("quotations")
		.select(
			"id, quotation_number, status, subtotal, total, trabajo:trabajos(status), items:quotation_items(amount)",
		)
		.eq("trabajo_id", trabajoId)
		.order("created_at", { ascending: false })
		.limit(1)
		.maybeSingle();

	if (error || !data) {
		return null;
	}

	const { trabajo, items, ...quotation } = data;
	const linkedTrabajo = Array.isArray(trabajo) ? trabajo[0] : trabajo;
	if (linkedTrabajo?.status === "archived") {
		return null;
	}

	const { total } = calculateQuotationTotals(
		(items ?? []).map((item) => ({ amount: Number(item.amount) })),
		Number(quotation.subtotal),
	);

	return { ...quotation, total } as {
		id: string;
		quotation_number: string | null;
		status: string;
		total: number;
	};
});
