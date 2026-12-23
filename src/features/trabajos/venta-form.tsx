"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";

import { ActionButton } from "@/components/ui/action-button";
import { Input, Textarea } from "@/components/ui/field";
import {
	ZERO_SALE_QUOTATION_ERROR,
	formatAmount,
	hasPositiveTotal,
	isSameAmount,
} from "@/features/quotations/quotation-confirmation";
import { submitPreservingValues } from "@/lib/form-submit";

import {
	saveTrabajoVentaAction,
	type VentaActionState,
	type VentaFormValues,
} from "@/features/trabajos/trabajo-stage-actions";

type VentaFormProps = {
	trabajoId: string;
	quotationId: string;
	/** Total actual de la cotización vinculada, si existe. */
	quotationTotal?: number;
	defaultValues?: Partial<VentaFormValues>;
	/** El monto guardado es una copia del total de la cotización, no uno acordado aparte. */
	isAmountCopied?: boolean;
	/** La venta está marcada como no realizada: cerrarla es retomarla. */
	isMarkedLost?: boolean;
};

const initialState: VentaActionState = {
	error: null,
	success: null,
};

function sectionFieldClass() {
	return "w-full rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-3 text-[var(--foreground)] outline-none transition duration-200 ease-out focus:border-emerald-300";
}

export function VentaForm({
	trabajoId,
	quotationId,
	quotationTotal,
	defaultValues = {},
	isAmountCopied = false,
	isMarkedLost = false,
}: VentaFormProps) {
	const router = useRouter();
	const [state, formAction] = useActionState(
		saveTrabajoVentaAction,
		initialState,
	);

	const savedAmount = defaultValues.agreed_amount;
	// El total que la persona tiene a la vista. No sigue a `quotationTotal`: si la
	// página se actualiza sola, el servidor debe avisar del cambio.
	const [seenTotal, setSeenTotal] = useState(quotationTotal);
	const [amount, setAmount] = useState(
		String((isAmountCopied ? quotationTotal : undefined) ?? savedAmount ?? ""),
	);
	// Igual con la marca de no realizada: cuenta la que tenía a la vista.
	const [seenLost, setSeenLost] = useState(isMarkedLost);
	const [handledState, setHandledState] = useState(state);
	if (state !== handledState) {
		setHandledState(state);
		if (state.isMarkedLost) setSeenLost(true);
		if (state.quotationTotal !== undefined) {
			// Un monto igual al total anterior quedó viejo; uno distinto se acordó.
			if (seenTotal !== undefined && isSameAmount(Number(amount), seenTotal)) {
				setAmount(String(state.quotationTotal));
			}
			setSeenTotal(state.quotationTotal);
		}
	}

	const differsFromQuotation =
		seenTotal !== undefined &&
		amount !== "" &&
		!isSameAmount(Number(amount), seenTotal);
	const changedSinceConfirmed =
		isAmountCopied &&
		state.quotationTotal === undefined &&
		savedAmount !== undefined &&
		seenTotal !== undefined &&
		!isSameAmount(savedAmount, seenTotal);

	const isZeroTotal =
		quotationTotal !== undefined && !hasPositiveTotal(quotationTotal);

	return (
		<form
			action={formAction}
			onSubmit={submitPreservingValues(formAction)}
			className="space-y-4"
		>
			<Input type="hidden" name="trabajo_id" value={trabajoId} />
			<Input type="hidden" name="quotation_id" value={quotationId} />
			<Input type="hidden" name="quotation_total" value={seenTotal ?? ""} />
			<Input type="hidden" name="sale_status" value={seenLost ? "lost" : ""} />

			<div className="grid gap-4 md:grid-cols-2">
				<div className="space-y-2.5">
					<label
						htmlFor="confirmed_on"
						className="text-sm font-medium text-[var(--brand-deep)]"
					>
						Fecha de confirmación
					</label>
					<Input
						id="confirmed_on"
						name="confirmed_on"
						type="date"
						defaultValue={defaultValues.confirmed_on}
						required
						className={sectionFieldClass()}
					/>
				</div>

				<div className="space-y-2.5">
					<label
						htmlFor="agreed_amount"
						className="text-sm font-medium text-[var(--brand-deep)]"
					>
						Monto acordado
					</label>
					<Input
						id="agreed_amount"
						name="agreed_amount"
						type="number"
						step="0.01"
						min="0"
						value={amount}
						onChange={(event) => setAmount(event.target.value)}
						required
						aria-describedby={
							seenTotal === undefined ? undefined : "agreed-amount-hint"
						}
						className={sectionFieldClass()}
					/>
					{seenTotal === undefined ? null : (
						<p id="agreed-amount-hint" className="text-xs text-[var(--muted)]">
							Total de la cotización: {formatAmount(seenTotal)}.
							{differsFromQuotation
								? " La venta se cerrará con el monto acordado que escribiste."
								: null}
						</p>
					)}
				</div>

				<div className="space-y-2.5 md:col-span-2">
					<label
						htmlFor="notes"
						className="text-sm font-medium text-[var(--brand-deep)]"
					>
						Notas
					</label>
					<Textarea
						id="notes"
						name="notes"
						defaultValue={defaultValues.notes}
						rows={4}
						className={sectionFieldClass()}
					/>
				</div>
			</div>

			{changedSinceConfirmed && !isZeroTotal ? (
				<p className="text-sm text-amber-800">
					El monto guardado era de {formatAmount(savedAmount)} y la cotización es
					de {formatAmount(seenTotal)}.
					Revisa el monto acordado antes de cerrar la venta.
				</p>
			) : null}

			{seenLost ? (
				<p role="status" className="text-sm text-amber-800">
					{state.isMarkedLost ? "La venta no se cerró. " : null}
					Está marcada como no realizada: si el cliente la retomó, confírmala y
					dejará de estarlo.
				</p>
			) : null}

			{state.error && !state.isMarkedLost ? (
				<p className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
					{state.error}
					{state.closedSale ? (
						<>
							{" "}
							<button
								type="button"
								onClick={() => router.refresh()}
								className="font-semibold underline"
							>
								Ver cómo quedó
							</button>
						</>
					) : null}
				</p>
			) : null}

			{state.success ? (
				<p className="rounded-[18px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
					{state.success}
				</p>
			) : null}

			{isZeroTotal ? (
				<div className="space-y-2">
					<p id="sale-zero-total-reason" className="text-sm text-amber-800">
						{ZERO_SALE_QUOTATION_ERROR}
					</p>
					<button
						type="submit"
						disabled
						aria-describedby="sale-zero-total-reason"
						className="inline-flex min-h-[44px] cursor-not-allowed items-center justify-center rounded-full bg-[var(--brand-action)] px-5 py-3.5 text-sm font-medium text-white opacity-60"
					>
						Confirmar venta
					</button>
				</div>
			) : (
				<ActionButton
					type="submit"
					pendingLabel="Guardando..."
					className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[var(--brand-action)] px-5 py-3.5 text-sm font-medium text-white transition duration-200 ease-out hover:bg-[var(--brand-strong)] disabled:cursor-not-allowed disabled:opacity-70"
				>
					Confirmar venta
				</ActionButton>
			)}
		</form>
	);
}
