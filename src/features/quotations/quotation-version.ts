import type { createSupabaseServerClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<
	ReturnType<typeof createSupabaseServerClient>
>;

export type QuotationClaim =
	| { status: "claimed"; version: string }
	| { status: "conflict"; version: string }
	| { status: "missing" }
	| { status: "error"; error: { code?: string } };

/**
 * `updated_at` cambia con cada escritura, así que sirve como versión de la
 * cotización. Se trata como texto opaco: no convertir a `Date`, que recorta los
 * microsegundos.
 */
export async function getQuotationVersion(
	supabase: SupabaseServerClient,
	quotationId: string,
) {
	const { data, error } = await supabase
		.from("quotations")
		.select("updated_at")
		.eq("id", quotationId)
		.maybeSingle();
	return { version: (data?.updated_at as string | undefined) ?? null, error };
}

/**
 * Reserva la cotización para guardar solo si nadie la cambió desde
 * `expectedVersion`. La comparación y la escritura ocurren en la misma
 * instrucción: de dos guardados simultáneos con la misma versión, solo uno pasa.
 */
export async function claimQuotation(
	supabase: SupabaseServerClient,
	quotationId: string,
	expectedVersion: string | null | undefined,
): Promise<QuotationClaim> {
	if (expectedVersion) {
		const { data, error } = await supabase
			.from("quotations")
			// La copia guardada del PDF deja de ser válida al editar. El trigger de la
			// tabla asigna la nueva versión.
			.update({ pdf_url: null })
			.eq("id", quotationId)
			.eq("updated_at", expectedVersion)
			.select("updated_at")
			.maybeSingle();
		if (error) return { status: "error", error };
		if (data) return { status: "claimed", version: data.updated_at as string };
	}

	const current = await getQuotationVersion(supabase, quotationId);
	if (current.error) return { status: "error", error: current.error };
	if (!current.version) return { status: "missing" };
	return { status: "conflict", version: current.version };
}
