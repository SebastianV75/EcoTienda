"use client";

import { useActionState, useEffect, useId, useState } from "react";

import { ActionButton } from "@/components/ui/action-button";
import { Input } from "@/components/ui/field";
import { Alert } from "@/components/ui/feedback";

import { saveContractClientNameAction } from "./contract-client-name-actions";

/** Avisa que el contrato está bloqueado por el nombre del cliente y deja corregirlo ahí mismo. */
export function ContractClientNameForm({
	trabajoId,
	clientName,
	problem,
}: {
	trabajoId: string;
	clientName: string;
	problem: string;
}) {
	const [state, formAction] = useActionState(saveContractClientNameAction, {
		error: null,
	});
	const [name, setName] = useState(clientName);
	const inputId = useId();
	const errorId = useId();

	useEffect(() => {
		// La descarga bloqueada regresa a `#contrato`, pero este aviso aparece después de cargar la página.
		if (window.location.hash === "#contrato") {
			document.getElementById("contrato")?.scrollIntoView();
		}
	}, []);

	return (
		<Alert variant="warning" className="w-full">
			<p className="font-semibold">Corrige el nombre para generar el contrato</p>
			<p className="mt-1">{problem} Hasta corregirlo no se puede descargar ni firmar.</p>
			<form action={formAction} className="mt-3 space-y-2">
				<input type="hidden" name="trabajo_id" value={trabajoId} />
				<label htmlFor={inputId} className="block font-medium">
					Nombre del cliente en el contrato
				</label>
				<div className="flex flex-col gap-2 sm:flex-row">
					<Input
						id={inputId}
						name="full_name"
						value={name}
						onChange={(event) => setName(event.target.value)}
						required
						maxLength={160}
						autoComplete="off"
						aria-invalid={state.error ? true : undefined}
						aria-describedby={state.error ? errorId : undefined}
						className="min-w-0 flex-1 bg-white"
					/>
					<ActionButton
						type="submit"
						pendingLabel="Guardando…"
						className="ui-primary-action justify-center"
					>
						Guardar nombre
					</ActionButton>
				</div>
				{state.error ? (
					<p id={errorId} role="alert" className="text-rose-700">
						{state.error}
					</p>
				) : null}
				<p>
					También cambia en la carta poder y los demás descargables. Los datos
					de la visita se quedan como están.
				</p>
			</form>
		</Alert>
	);
}
