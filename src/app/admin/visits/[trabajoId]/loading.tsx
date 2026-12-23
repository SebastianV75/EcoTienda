import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/ui/feedback";

export default function VisitLoading() {
	return (
		<AppShell
			role="admin"
			navigationLoading
			title="Visita técnica"
			description="Cargando la visita…"
		>
			<div className="space-y-4">
				<p role="status" className="sr-only">
					Cargando la visita…
				</p>
				<section className="rounded-panel border border-[var(--border-soft)] bg-white p-5 shadow-panel sm:p-6">
					<Skeleton className="h-3 w-24" />
					<Skeleton className="mt-3 h-8 w-3/4" />
					<Skeleton className="mt-3 h-4 w-full" />
					<Skeleton className="mt-4 h-11 w-40 rounded-full" />
				</section>
				<section className="space-y-4 rounded-panel border border-[var(--border-soft)] bg-white p-5 shadow-panel sm:p-6">
					{Array.from({ length: 5 }).map((_, index) => (
						<Skeleton key={index} className="h-14 rounded-card" />
					))}
				</section>
			</div>
		</AppShell>
	);
}
