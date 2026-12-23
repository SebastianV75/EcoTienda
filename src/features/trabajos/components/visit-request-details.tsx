import type { VisitRequest } from "../visit-request";

export function VisitRequestDetails({ request }: { request: VisitRequest }) {
	return (
		<dl className="space-y-3 rounded-card border border-[var(--border-soft)] bg-[var(--surface-strong)] p-4 text-sm">
			<div>
				<dt className="font-medium text-[var(--brand-deep)]">
					Trabajo solicitado
				</dt>
				<dd className="mt-1 break-words text-base font-semibold text-[var(--brand-deep)]">
					{request.workType || "Sin tipo de trabajo registrado"}
				</dd>
			</div>
			{request.note ? (
				<div>
					<dt className="font-medium text-[var(--brand-deep)]">
						Nota de la oficina
					</dt>
					<dd className="mt-1 whitespace-pre-line break-words leading-6 text-[var(--foreground)]">
						{request.note}
					</dd>
				</div>
			) : null}
		</dl>
	);
}
