"use client";

import { useActionState, useEffect, useRef } from "react";

import { ActionButton } from "@/components/ui/action-button";
import { Alert } from "@/components/ui/feedback";
import { StatusFeedback } from "@/components/ui/status-feedback";

import { createVisitQuotationAction } from "../visit-quotation-actions";
import type { VisitQuotationStatus } from "../visit-quotation-status";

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

const notices = {
	ready: {
		title: "Visita guardada",
		text: "La cotización ya está creada. La oficina completa el proveedor y los precios.",
	},
	missing: {
		title: "La visita está guardada, pero falta su cotización",
		text: "No captures la visita otra vez. Crea la cotización con los datos que ya guardaste.",
	},
	incomplete: {
		title: "La visita está guardada, pero su cotización quedó sin productos",
		text: "No captures la visita otra vez. Avisa a la oficina para que agregue los productos a la cotización.",
	},
	unknown: {
		title: "La visita está guardada, pero no pudimos comprobar su cotización",
		text: "No captures la visita otra vez. Recarga la página para comprobarlo.",
	},
} satisfies Record<VisitQuotationStatus, { title: string; text: string }>;

export function VisitQuotationNotice({
	trabajoId,
	status,
}: {
	trabajoId: string;
	status: VisitQuotationStatus;
}) {
	const noticeRef = useRef<HTMLDivElement>(null);
	const previousStatus = useRef(status);

	// Al crearla desaparece el botón que tenía el foco: pasarlo al resultado.
	useEffect(() => {
		if (previousStatus.current === "missing" && status !== "missing") {
			noticeRef.current?.focus();
		}
		previousStatus.current = status;
	}, [status]);

	return (
		<div ref={noticeRef} tabIndex={-1} className="rounded-[22px]">
			<StatusFeedback
				variant={status === "ready" ? "success" : "warning"}
				className="space-y-3"
			>
				<div>
					<p className="font-semibold">{notices[status].title}</p>
					<p className="mt-1">{notices[status].text}</p>
				</div>
				{status === "missing" ? (
					<VisitQuotationRetry trabajoId={trabajoId} />
				) : null}
			</StatusFeedback>
		</div>
	);
}
