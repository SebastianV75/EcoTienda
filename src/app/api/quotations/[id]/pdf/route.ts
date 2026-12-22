import { NextResponse } from "next/server";

import { getCurrentUser } from "@/features/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
	generateQuotationPDF,
	logQuotationPdfFailure,
} from "@/features/quotations/pdf-generator";

export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ id: string }> },
) {
	const user = await getCurrentUser();

	if (!user) {
		return NextResponse.json(
			{ error: "Necesitas iniciar sesión para descargar este PDF." },
			{ status: 401 },
		);
	}

	if (user.role !== "admin" && user.role !== "administrative") {
		return NextResponse.json(
			{ error: "No tienes permiso para descargar este PDF." },
			{ status: 403 },
		);
	}

	const { id } = await params;
	const supabase = await createSupabaseServerClient();

	const { data: quotation, error } = await supabase
		.from("quotations")
		.select("quotation_number, trabajo:trabajos(status)")
		.eq("id", id)
		.single();

	if (error || !quotation) {
		return NextResponse.json(
			{ error: "Cotización no encontrada." },
			{ status: 404 },
		);
	}

	const linkedTrabajo = Array.isArray(quotation.trabajo)
		? quotation.trabajo[0]
		: quotation.trabajo;
	if (linkedTrabajo?.status === "archived") {
		return NextResponse.json(
			{ error: "La cotización pertenece a un trabajo archivado." },
			{ status: 404 },
		);
	}

	let pdf: Buffer;
	try {
		pdf = await generateQuotationPDF(id);
	} catch (error) {
		logQuotationPdfFailure(id, error);
		// El enlace se abre como página: se regresa al detalle, que muestra el aviso.
		return new NextResponse(null, {
			status: 303,
			headers: {
				Location: `/admin/quotations/${id}?pdf=error`,
				"Cache-Control": "private, no-store",
			},
		});
	}

	return new NextResponse(new Uint8Array(pdf), {
		headers: {
			"Content-Type": "application/pdf",
			"Content-Disposition": `attachment; filename="${quotation.quotation_number ?? "Cotizacion"}.pdf"`,
			"Cache-Control": "private, no-store",
		},
	});
}
