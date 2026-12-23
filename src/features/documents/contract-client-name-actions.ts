"use server";

import { revalidatePath } from "next/cache";

import { requireRole } from "@/features/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { getContractNameProblem } from "./contract-client-name";

export type ContractClientNameState = { error: string | null };

/** Los documentos que comparten el "Nombre del titular" de Información para descargables. */
const TEMPLATES_WITH_NAME = [
	"carta-poder",
	"ubicacion-cliente",
	"diagrama-unifilar",
];

/** Corrige solo el nombre, sin pedir los demás datos de los descargables. */
export async function saveContractClientNameAction(
	_previousState: ContractClientNameState,
	formData: FormData,
): Promise<ContractClientNameState> {
	await requireRole(["admin", "administrative"]);

	const trabajoId = formData.get("trabajo_id")?.toString() ?? "";
	const clientName = formData.get("full_name")?.toString().trim() ?? "";
	// Los mismos límites que pide la firma.
	if (clientName.length < 2 || clientName.length > 160) {
		return { error: "Escribe el nombre completo del cliente." };
	}
	const problem = getContractNameProblem(clientName);
	if (problem) return { error: problem };

	const supabase = await createSupabaseServerClient();
	const { data: trabajo, error: trabajoError } = await supabase
		.from("trabajos")
		.select("current_stage, status")
		.eq("id", trabajoId)
		.maybeSingle();
	if (trabajoError || !trabajo) {
		return { error: "No se pudo comprobar el trabajo. Vuelve a intentarlo." };
	}
	if (
		trabajo.status === "archived" ||
		!["venta", "descargables"].includes(trabajo.current_stage)
	) {
		return {
			error:
				"El trabajo ya no está en Venta ni en Descargables. Recarga la página para ver cómo está.",
		};
	}

	const { error } = await supabase.from("trabajo_document_overrides").upsert(
		TEMPLATES_WITH_NAME.map((templateKey) => ({
			trabajo_id: trabajoId,
			template_key: templateKey,
			export_instance_key: "preview",
			field_key: "full_name",
			field_value: clientName,
		})),
		{ onConflict: "trabajo_id,template_key,export_instance_key,field_key" },
	);
	if (error) {
		console.error("[saveContractClientNameAction] Error al guardar el nombre", {
			trabajoId,
			code: error.code,
		});
		return { error: "No se pudo guardar el nombre. Vuelve a intentarlo." };
	}

	revalidatePath(`/admin/trabajos/${trabajoId}`);
	return { error: null };
}
