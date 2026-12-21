import { cache } from "react";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { calculateQuotationTotals } from "./quotation-items";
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
	pdf_url: string | null;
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
	pdf_url: string | null;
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

export const getQuotations = cache(async (query?: string) => {
	const supabase = await createSupabaseServerClient();

	// `quotations` es la fuente canónica. Incluimos tanto cotizaciones
	// vinculadas como independientes para no ocultar históricos aceptados.
	let request = supabase
		.from("quotations")
		.select(
			"id, quotation_number, trabajo_id, supplier_name, project, subtotal, total, status, created_at, pdf_url, trabajo:trabajos(current_stage, status), items:quotation_items(amount)",
		)
		.order("created_at", { ascending: false });

	if (query) {
		const normalized = query.trim();
		if (normalized) {
			request = request.or(
				`quotation_number.ilike.%${normalized}%,supplier_name.ilike.%${normalized}%,project.ilike.%${normalized}%`,
			);
		}
	}

	const { data, error } = await request;

	if (error) {
		throw new Error("No se pudieron cargar las cotizaciones.");
	}

	return (data ?? []).flatMap(({ trabajo, items, ...quotation }) => {
		const linkedTrabajo = Array.isArray(trabajo) ? trabajo[0] : trabajo;
		if (linkedTrabajo?.status === "archived") {
			return [];
		}

		return [
			{
				...quotation,
				current_stage: linkedTrabajo?.current_stage ?? null,
				...calculateQuotationTotals(
					(items ?? []).map((item) => ({ amount: Number(item.amount) })),
					Number(quotation.subtotal),
				),
			} as QuotationListItem,
		];
	});
});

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
			"id, quotation_number, status, subtotal, total, pdf_url, trabajo:trabajos(status), items:quotation_items(amount)",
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
		pdf_url: string | null;
	};
});
