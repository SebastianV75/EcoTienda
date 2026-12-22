import Link from "next/link";

import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { TrabajoCard } from "@/features/trabajos/components/trabajo-card";
import { TrabajoListFilters } from "@/features/trabajos/components/trabajo-list-filters";
import { TrabajosRealtimeListener } from "@/features/trabajos/components/trabajos-realtime-listener";
import { getTrabajosPage } from "@/features/trabajos/data";
import { parseTrabajoListFilters } from "@/features/trabajos/list-filters";
import { getActiveWorkers } from "@/features/workers/data";
import { requireRole } from "@/features/auth/session";
import { parsePage } from "@/lib/pagination";

type TrabajosPageProps = {
	searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function TrabajosPage({
	searchParams,
}: TrabajosPageProps) {
	const user = await requireRole(["admin", "administrative"]);
	const params = searchParams ? await searchParams : undefined;
	const filters = parseTrabajoListFilters(params ?? {});
	const [{ items: trabajos, total, page }, workers] = await Promise.all([
		getTrabajosPage(filters, parsePage(params?.page)),
		getActiveWorkers(),
	]);

	const activeFilterCount = [
		filters.stage,
		filters.status,
		filters.from,
		filters.to,
		filters.q,
		filters.assignee_worker_id,
	].filter(Boolean).length;

	return (
		<AppShell
			role={user.role}
			title="Trabajos"
			description="Seguimiento centralizado de todos los trabajos, desde la agenda hasta la venta."
			email={user.email}
		>
			<div className="space-y-4">
				<div className="flex flex-wrap gap-3">
					<Link href="/admin/trabajos/archivados" className="ui-secondary-action">
						Ver trabajos archivados
					</Link>
				</div>
				<TrabajoListFilters initialFilters={filters} workers={workers} />

				<TrabajosRealtimeListener />

				{trabajos.length > 0 ? (
					<>
						<section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
							{trabajos.map((trabajo) => (
								<TrabajoCard key={trabajo.id} trabajo={trabajo} />
							))}
						</section>
						<Pagination
							label="Páginas de trabajos"
							pathname="/admin/trabajos"
							params={params ?? {}}
							page={page}
							total={total}
						/>
					</>
				) : (
					<EmptyState
						eyebrow="Sin resultados"
						title={
							activeFilterCount > 0
								? "No hay trabajos que coincidan con los filtros"
								: "Todavía no hay trabajos registrados"
						}
						description={
							activeFilterCount > 0
								? "Probá ajustar el trabajador, la etapa, el estado, el rango de fechas o la búsqueda."
								: "Cuando crees trabajos desde Agenda, aparecerán aquí para seguir todo el flujo."
						}
						action={
							<Link
								href={activeFilterCount > 0 ? "/admin/trabajos" : "/agenda"}
								className="ui-secondary-action"
							>
								{activeFilterCount > 0 ? "Limpiar filtros" : "Abrir agenda"}
							</Link>
						}
					/>
				)}
			</div>
		</AppShell>
	);
}
