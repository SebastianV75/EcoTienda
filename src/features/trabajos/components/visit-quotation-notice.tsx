"use client";

import { useActionState } from "react";

import { ActionButton } from "@/components/ui/action-button";
import { Alert } from "@/components/ui/feedback";
import { StatusFeedback } from "@/components/ui/status-feedback";

import { createVisitQuotationAction } from "../visit-quotation-actions";

/** Genera la cotización con los datos ya guardados de la visita. */
export function VisitQuotationRetry({ trabajoId }: { trabajoId: string }) {
	const [state, formAction] = useActionState(createVisitQuotationAction, {
		error: null,
	});

	return (
		<form action={formAction} className="space-y-3">
			<input type="hidden" name="trabajo_id" value={trabajoId} />
			{state.error ? <Alert>{state.error}</Alert> : null}
			<ActionButton
				type="submit"
				pendingLabel="Creando…"
				className="ui-primary-action min-h-11 w-full sm:w-auto"
			>
				Crear cotización de la visita
			</ActionButton>
		</form>
	);
}

export function VisitQuotationNotice({
	trabajoId,
	hasQuotation,
}: {
	trabajoId: string;
	hasQuotation: boolean;
}) {
	if (hasQuotation) {
		return (
			<StatusFeedback variant="success">
				<p className="font-semibold">Visita guardada</p>
				<p className="mt-1">
					La cotización ya está creada. La oficina completa el proveedor y los
					precios.
				</p>
			</StatusFeedback>
		);
	}

	return (
		<Alert variant="warning" className="space-y-3">
			<div>
				<p className="font-semibold">
					La visita está guardada, pero falta su cotización
				</p>
				<p className="mt-1">
					No captures la visita otra vez. Crea la cotización con los datos que ya
					guardaste.
				</p>
			</div>
			<VisitQuotationRetry trabajoId={trabajoId} />
		</Alert>
	);
}
