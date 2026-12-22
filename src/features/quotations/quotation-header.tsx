"use client";

import { DatePicker } from "./date-picker";

type QuotationHeaderProps = {
	quotationNumber?: string | null;
	status?: string | null;
	orderDeadline?: string | null;
	project?: string | null;
	isEditing?: boolean;
	canAccept: boolean;
	/** Ya estaba aceptada en $0 al abrirla: se puede seguir editando. */
	wasAcceptedAtZero?: boolean;
	onFieldChange?: (field: string, value: string) => void;
};

export function QuotationHeader({
	quotationNumber,
	status,
	orderDeadline,
	project,
	isEditing,
	canAccept,
	wasAcceptedAtZero,
	onFieldChange,
}: QuotationHeaderProps) {
	const isAccepted = status === "accepted";
	const showZeroTotalNote = !canAccept && !(isAccepted && wasAcceptedAtZero);

	return (
		<section className="rounded-[28px] border border-[var(--border-soft)] bg-white p-6 shadow-sm sm:p-7">
			<div className="space-y-5">
				<div className="space-y-2.5">
					<label
						htmlFor="project"
						className="text-sm font-medium text-[var(--brand-deep)]"
					>
						Cliente
					</label>
					{project ? (
						<input
							id="project"
							name="project"
							type="text"
							readOnly
							value={project}
							className="w-full rounded-[18px] border border-[var(--border-soft)] bg-[var(--surface-strong)] px-4 py-3 text-[var(--foreground)] outline-none"
						/>
					) : (
						<input
							id="project"
							name="project"
							type="text"
							defaultValue=""
							required
							placeholder="Nombre del cliente"
							onChange={(e) => onFieldChange?.("project", e.target.value)}
							className="w-full rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-3 text-[var(--foreground)] outline-none transition duration-200 ease-out focus:border-emerald-300"
						/>
					)}
				</div>

				<div className="space-y-5">
					<div className="space-y-2.5">
						<label
							htmlFor="status"
							className="text-sm font-medium text-[var(--brand-deep)]"
						>
							Estado
						</label>
						<select
							id="status"
							name="status"
							value={status ?? "draft"}
							onChange={(e) => onFieldChange?.("status", e.target.value)}
							aria-describedby={showZeroTotalNote ? "status-reason" : undefined}
							className="w-full rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-3 text-[var(--foreground)] outline-none transition duration-200 ease-out focus:border-emerald-300"
						>
							<option value="draft">Borrador</option>
							<option value="sent">Enviada</option>
							<option
								value="accepted"
								disabled={!canAccept && !isAccepted}
							>
								Aceptada
							</option>
							<option value="rejected">Rechazada</option>
						</select>
						{showZeroTotalNote ? (
							<p
								id="status-reason"
								className={
									isAccepted
										? "text-sm text-amber-800"
										: "text-xs text-[var(--muted)]"
								}
							>
								{isAccepted
									? "No se guardarán los cambios mientras esté aceptada con total de $0. Agrega un precio o cambia el estado."
									: "Una cotización con total de $0 se puede guardar, pero no aceptar."}
							</p>
						) : null}
					</div>

					<div className="space-y-2.5">
						<label
							htmlFor="order_deadline_display"
							className="text-sm font-medium text-[var(--brand-deep)]"
						>
							Vigencia de la cotización
						</label>
						<DatePicker
							id="order_deadline_display"
							name="order_deadline"
							value={orderDeadline}
							onChange={(value) => onFieldChange?.("order_deadline", value)}
							placeholder="Seleccionar fecha"
						/>
					</div>

					{isEditing && quotationNumber && (
						<div className="space-y-2.5">
							<label
								htmlFor="quotation_number"
								className="text-sm font-medium text-[var(--brand-deep)]"
							>
								Número de cotización
							</label>
							<input
								id="quotation_number"
								name="quotation_number"
								type="text"
								readOnly
								value={quotationNumber}
								className="w-full rounded-[18px] border border-[var(--border-soft)] bg-[var(--surface-strong)] px-4 py-3 text-[var(--foreground)] outline-none"
							/>
							<p className="text-xs text-[var(--muted)]">
								Al guardar se agregar&aacute; &ldquo;(editado)&rdquo; si no lo
								tiene.
							</p>
						</div>
					)}
				</div>
			</div>
		</section>
	);
}
