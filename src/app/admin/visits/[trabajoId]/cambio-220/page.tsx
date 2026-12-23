import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { VisitDraft } from "@/features/trabajos/components/visit-draft";
import { loadAuthorizedVisitWork } from "@/features/trabajos/visit-access";
import { Cambio220Form } from "@/features/trabajos/cambio-220-form";

export default async function Cambio220Page({
	params,
}: {
	params: Promise<{ trabajoId: string }>;
}) {
	const { trabajoId } = await params;
	const { user, work, shellRole, hubHref } = await loadAuthorizedVisitWork(
		trabajoId,
	);

	return (
		<AppShell
			role={shellRole}
			title={work.agenda?.contact_name || work.intake_name}
			description="Cambio a 220"
			email={user.email}
		>
			<div className="space-y-4">
				<section className="rounded-[28px] border border-[var(--border-soft)] bg-white p-5 shadow-sm sm:p-6">
					<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
						<div className="min-w-0">
							<h1 className="text-2xl font-semibold tracking-[-0.05em] text-[var(--brand-deep)] sm:text-[1.9rem]">
								Cambio a 220
							</h1>
							<p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--muted)]">
								Completa el formulario de visita técnica para cambio a 220.
							</p>
						</div>

						<Link
							href={hubHref}
							className="ui-secondary-action"
						>
							Volver a la visita
						</Link>
					</div>
				</section>

				<section className="rounded-[24px] border border-[var(--border-soft)] bg-white p-5 shadow-sm sm:p-6">
					<VisitDraft userId={user.id} trabajoId={trabajoId} form="cambio-220">
						<Cambio220Form trabajoId={trabajoId} />
					</VisitDraft>
				</section>
			</div>
		</AppShell>
	);
}
