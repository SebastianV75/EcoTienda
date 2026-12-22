"use client";

import { useActionState } from "react";

import { ActionButton } from "@/components/ui/action-button";
import { Input, Textarea } from "@/components/ui/field";
import {
	ZERO_SALE_QUOTATION_ERROR,
	hasPositiveTotal,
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
}: VentaFormProps) {
	const [state, formAction] = useActionState(
		saveTrabajoVentaAction,
		initialState,
	);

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
						defaultValue={defaultValues.agreed_amount}
						required
						className={sectionFieldClass()}
					/>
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

			{state.error ? (
				<p className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
					{state.error}
				</p>
			) : null}

			{state.success ? (
				<p className="rounded-[18px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
					{state.success}
				</p>
			) : null}

			{isZeroTotal ? (
				<div className="space-y-2">
					<button
						type="submit"
						disabled
						aria-describedby="sale-zero-total-reason"
						className="inline-flex min-h-[44px] cursor-not-allowed items-center justify-center rounded-full bg-[var(--brand-action)] px-5 py-3.5 text-sm font-medium text-white opacity-60"
					>
						Confirmar venta
					</button>
					<p id="sale-zero-total-reason" className="text-sm text-amber-800">
						{ZERO_SALE_QUOTATION_ERROR}
					</p>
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
