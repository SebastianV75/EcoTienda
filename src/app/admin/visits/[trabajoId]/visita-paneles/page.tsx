import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { VisitDraft } from "@/features/trabajos/components/visit-draft";
import { loadAuthorizedVisitWork } from "@/features/trabajos/visit-access";
import { VisitaPanelesForm } from "@/features/trabajos/visita-paneles-form";

export default async function VisitaPanelesPage({
	params,
}: {
	params: Promise<{ trabajoId: string }>;
}) {
	const { trabajoId } = await params;
	const { user, work, shellRole, hubHref } =
		await loadAuthorizedVisitWork(trabajoId);
	const googleMapsApiKey = process.env.GOOGLE_MAPS_API_KEY ?? null;

	return (
		<AppShell
			role={shellRole}
			title={work.agenda?.contact_name || work.intake_name}
			description="Paneles solares: levantamiento completo"
			email={user.email}
		>
			<div className="space-y-4">
				<section className="rounded-[28px] border border-[var(--border-soft)] bg-white p-5 shadow-sm sm:p-6">
					<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
						<div className="min-w-0">
							<h1 className="text-2xl font-semibold tracking-[-0.05em] text-[var(--brand-deep)] sm:text-[1.9rem]">
								Paneles solares: levantamiento completo
							</h1>
							<p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--muted)]">
								Completa el formulario de visita técnica para paneles solares.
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
					<VisitDraft userId={user.id} trabajoId={trabajoId} form="visita-paneles">
						<VisitaPanelesForm
							trabajoId={trabajoId}
							googleMapsApiKey={googleMapsApiKey}
						/>
					</VisitDraft>
				</section>
			</div>
		</AppShell>
	);
}
