import type { SupabaseClient } from "@supabase/supabase-js";
import { generateQuotationNumber } from "@/features/quotations/quotation-number";
import {
	generateQuotationItemsFromVisita,
	generateTermsFromVisita,
	generateProjectNameFromVisita,
} from "./visita-to-quotation";
import {
	calculateQuotationTotals,
	normalizeQuotationItems,
	toQuotationItemRows,
} from "@/features/quotations/quotation-items";
import { getVisitContact } from "./visit-contact";

const MAX_NUMBER_ATTEMPTS = 3;

export type VisitaPayload = {
	trabajo_id: string;
	contact_name: string;
	contact_phone: string;
	confirmed_address: string;
	interest_package: string;
	quotation_type: string;
	notes: string;
	house_attributes: Record<string, unknown>;
	electrical_attributes: Record<string, unknown>;
	roof_attributes: Record<string, unknown>;
	minisplit_attributes: Record<string, unknown>;
};

/**
 * Crea automáticamente una cotización vinculada al trabajo después de completar la visita técnica.
 * La cotización se autocompleta con los datos de la visita (cliente, dirección, productos sugeridos).
 */
export async function createQuotationFromVisita(
	supabase: SupabaseClient,
	visita: VisitaPayload,
): Promise<{ quotationId: string | null; error: string | null }> {
	try {
		// Verificar si ya existe una cotización para este trabajo
		const { data: existingQuotation, error: existingQuotationError } =
			await supabase
				.from("quotations")
				.select("id")
				.eq("trabajo_id", visita.trabajo_id)
				.maybeSingle();

		if (existingQuotationError) {
			return {
				quotationId: null,
				error:
					"No se pudo validar si el trabajo ya tiene una cotización vinculada.",
			};
		}

		if (existingQuotation) {
			// Ya existe una cotización, retornar su ID
			return { quotationId: existingQuotation.id, error: null };
		}

		// El técnico puede dejar el nombre en blanco: se usa el de la agenda para que
		// la cotización diga de quién es.
		const { data: trabajo, error: trabajoError } = await supabase
			.from("trabajos")
			.select("status, intake_name, agenda:trabajo_agenda_stage(contact_name)")
			.eq("id", visita.trabajo_id)
			.maybeSingle();

		if (trabajoError || !trabajo) {
			return { quotationId: null, error: "No se pudo consultar el trabajo." };
		}
		if (trabajo.status === "archived") {
			return { quotationId: null, error: "El trabajo está archivado." };
		}

		const agenda = Array.isArray(trabajo.agenda)
			? trabajo.agenda[0]
			: trabajo.agenda;
		const contactName =
			visita.contact_name.trim() ||
			getVisitContact({ intake_name: trabajo.intake_name, agenda }).name ||
			"";

		// Generar datos autocompletados
		const generatedItems = generateQuotationItemsFromVisita(visita);
		const itemsResult = normalizeQuotationItems(generatedItems);
		if (itemsResult.error) {
			return { quotationId: null, error: itemsResult.error };
		}

		const items = itemsResult.items;
		const { subtotal, total } = calculateQuotationTotals(items);
		const draft = {
			trabajo_id: visita.trabajo_id,
			// La visita no captura proveedor y la columna es obligatoria. Queda vacío
			// para que la oficina lo complete: el formulario lo exige al editar.
			supplier_name: "",
			project: generateProjectNameFromVisita({
				...visita,
				contact_name: contactName,
			}),
			terms_and_conditions: generateTermsFromVisita(visita),
			subtotal,
			total,
			status: "draft",
		};

		let quotation: { id: string } | null = null;
		for (let attempt = 1; !quotation; attempt++) {
			const { data, error: quotationError } = await supabase
				.from("quotations")
				.insert({ ...draft, quotation_number: await generateQuotationNumber() })
				.select("id")
				.single();

			if (data) {
				quotation = data;
				break;
			}

			// El índice único protege contra dos finalizaciones simultáneas.
			// En ese caso, reutilizar la cotización que ganó la carrera.
			if (quotationError?.code === "23505") {
				const { data: concurrentQuotation } = await supabase
					.from("quotations")
					.select("id")
					.eq("trabajo_id", visita.trabajo_id)
					.maybeSingle();

				if (concurrentQuotation) {
					return { quotationId: concurrentQuotation.id, error: null };
				}

				// Otra persona tomó el mismo número para otro trabajo: pedir uno nuevo.
				if (attempt < MAX_NUMBER_ATTEMPTS) continue;
			}

			console.error("[Visita→Cotización] Error creando cotización:", {
				code: quotationError?.code,
			});
			return { quotationId: null, error: "No se pudo crear la cotización." };
		}

		// Insertar items de la cotización
		if (items.length > 0) {
			const itemsWithQuotationId = toQuotationItemRows(quotation.id, items);

			const { error: itemsError } = await supabase
				.from("quotation_items")
				.insert(itemsWithQuotationId);

			if (itemsError) {
				console.error(
					"[Visita→Cotización] Error insertando items:",
					itemsError,
				);
				await supabase
					.from("quotation_items")
					.delete()
					.eq("quotation_id", quotation.id);
				const { error: cleanupError } = await supabase
					.from("quotations")
					.delete()
					.eq("id", quotation.id);
				if (cleanupError) {
					// Queda sin productos: el aviso de la visita la muestra como incompleta.
					console.error(
						"[Visita→Cotización] No se pudo retirar la cotización incompleta:",
						{ code: cleanupError.code },
					);
				}
				return {
					quotationId: null,
					error: "No se pudo completar la cotización generada desde la visita.",
				};
			}
		}

		return { quotationId: quotation.id, error: null };
	} catch (error) {
		console.error("[Visita→Cotización] Error inesperado:", error);
		return {
			quotationId: null,
			error: error instanceof Error ? error.message : "Error desconocido",
		};
	}
}
