import { cache } from "react";

import { getBusinessDayStart } from "@/lib/business-date";
import {
	getPageRange,
	isPageOutOfRange,
	type ListPage,
} from "@/lib/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { WorkerSummary } from "@/types/worker";
import type {
	Trabajo,
	TrabajoAgendaStage,
	TrabajoDocumentOverride,
	TrabajoMediaAsset,
	TrabajoQuotationStage,
	TrabajoSaleStage,
	TrabajoStage,
	TrabajoStatus,
	TrabajoVisitaStage,
} from "@/types/trabajo";
import { trabajoStageLabels } from "@/types/trabajo";
import { getVisitContact, type VisitContact } from "./visit-contact";

export type TrabajoStageSnapshots = {
	agenda: TrabajoAgendaStage | null;
	visita: TrabajoVisitaStage | null;
	cotizacion: TrabajoQuotationStage | null;
	venta: TrabajoSaleStage | null;
};

export type TrabajoDocumentSource = Trabajo &
	TrabajoStageSnapshots & {
		media_assets: TrabajoMediaAsset[];
		document_overrides: TrabajoDocumentOverride[];
	};

export type TrabajoArchiveEvent = {
	id: string;
	trabajo_id: string;
	action: "archived" | "restored";
	actor_user_id: string | null;
	reason: string | null;
	previous_status: string | null;
	created_at: string;
};

export type ArchivedTrabajoListItem = {
	id: string;
	intake_name: string;
	current_stage: TrabajoStage;
	archived_previous_status: string | null;
	archived_at: string | null;
	archive_reason: string | null;
	created_at: string;
};

export type TrabajoDocumentSelectionItem = {
	id: string;
	current_stage: TrabajoStage;
	status: string;
	intake_name: string;
	intake_phone: string;
	intake_address_text: string;
};

export type TrabajoDashboardSummary = {
	totalTrabajos: number;
	agendaTrabajos: number;
	visitaTrabajos: number;
	cotizacionTrabajos: number;
	ventaTrabajos: number;
	descargablesTrabajos: number;
};

type ActiveTrabajoDashboardAgendaRow = Pick<
	TrabajoAgendaStage,
	"appointment_at" | "assignee_name"
> & {
	assignee_worker:
		| Pick<WorkerSummary, "full_name">
		| Pick<WorkerSummary, "full_name">[]
		| null;
};

type ActiveTrabajoDashboardRow = Pick<
	Trabajo,
	"id" | "current_stage" | "intake_name"
> & {
	agenda:
		| ActiveTrabajoDashboardAgendaRow
		| ActiveTrabajoDashboardAgendaRow[]
		| null;
};

type ActiveTrabajoDashboardTitleRow = {
	id: string;
	titulo: string | null;
};

export type ActiveTrabajoDashboardItem = {
	id: string;
	title: string;
	currentStage: TrabajoStage;
	currentStageLabel: string;
	assignedWorkerName: string | null;
	appointmentAt: string | null;
};

export type TrabajoListFilters = {
	stage?: TrabajoStage;
	status?: TrabajoStatus;
	from?: string;
	to?: string;
	q?: string;
	assignee_worker_id?: string;
};

export type TrabajoListItem = {
	id: string;
	current_stage: TrabajoStage;
	status: TrabajoStatus;
	intake_name: string;
	intake_address_text: string;
	created_at: string;
	agenda_work_type: string | null;
	assigned_worker_name: string | null;
	appointment_at: string | null;
	visit_contact: VisitContact;
	assignee_worker_id: string | null;
};

export const trabajoStageOrder = [
	"agenda",
	"visita",
	"cotizacion",
	"venta",
	"descargables",
] as const satisfies readonly TrabajoStage[];

export function getTrabajoStagePosition(stage: TrabajoStage) {
	return trabajoStageOrder.indexOf(stage);
}

export function getTrabajoLatestCompletedStage(
	documentSource: Pick<Trabajo, "current_stage"> &
		Partial<TrabajoStageSnapshots>,
): TrabajoStage | null {
	if (documentSource.venta) {
		return "venta";
	}

	if (documentSource.cotizacion) {
		return "cotizacion";
	}

	if (documentSource.visita) {
		return "visita";
	}

	if (documentSource.agenda) {
		return "agenda";
	}

	return documentSource.current_stage ?? null;
}

export function sortTrabajoMediaAssetsByCreatedAt(
	assets: TrabajoMediaAsset[],
): TrabajoMediaAsset[] {
	return [...assets].sort((left, right) => {
		return left.created_at.localeCompare(right.created_at);
	});
}

export function groupTrabajoDocumentOverridesByTemplate(
	overrides: TrabajoDocumentOverride[],
): Record<string, TrabajoDocumentOverride[]> {
	return overrides.reduce<Record<string, TrabajoDocumentOverride[]>>(
		(groups, override) => {
			const bucket = groups[override.template_key] ?? [];
			bucket.push(override);
			groups[override.template_key] = bucket;
			return groups;
		},
		{},
	);
}

type TrabajoAgendaStageRow = Omit<TrabajoAgendaStage, "assignee_worker"> & {
	assignee_worker: WorkerSummary | WorkerSummary[] | null;
};

type TrabajoVisitaRow = Trabajo & {
	agenda: TrabajoAgendaStageRow | TrabajoAgendaStageRow[] | null;
	visita: TrabajoVisitaStage | TrabajoVisitaStage[] | null;
};

const trabajoVisitaSelect = `
id,
current_stage,
status,
intake_name,
intake_phone,
intake_address_text,
intake_latitude,
intake_longitude,
work_type,
agenda_completed_at,
visita_completed_at,
cotizacion_completed_at,
venta_completed_at,
descargables_completed_at,
created_at,
updated_at,
agenda:trabajo_agenda_stage (
	trabajo_id,
	appointment_at,
	work_type,
	assignee_worker_id,
	assignee_name,
	assignee_worker:workers (
		id,
		full_name,
		role,
		active
	),
	note,
	contact_name,
	contact_phone,
	address_text,
	latitude,
	longitude,
	completed_at,
	created_at,
	updated_at
),
visita:trabajo_visita_stage (
	trabajo_id,
	execution_date,
	contact_name,
	contact_phone,
	confirmed_address,
	utility_bill_asset_id,
	interest_package,
	quotation_type,
	minisplit_attributes,
	house_attributes,
	electrical_attributes,
	roof_attributes,
	notes,
	signature_asset_id,
	completed_at,
	created_at,
	updated_at
)
`;

const trabajoListSelect = `
id,
current_stage,
status,
intake_name,
intake_phone,
intake_address_text,
intake_latitude,
intake_longitude,
work_type,
created_at,
agenda:trabajo_agenda_stage (
	work_type,
	appointment_at,
	assignee_worker_id,
	assignee_name,
	contact_name,
	contact_phone,
	address_text,
	latitude,
	longitude,
	assignee_worker:workers (
		full_name
	)
)
`;

const trabajoDocumentSelect = `
id,
current_stage,
status,
intake_name,
intake_phone,
intake_address_text,
intake_latitude,
intake_longitude,
work_type,
agenda_completed_at,
visita_completed_at,
cotizacion_completed_at,
venta_completed_at,
descargables_completed_at,
created_at,
updated_at,
archived_at,
archived_by,
archive_reason,
archived_previous_status,
agenda:trabajo_agenda_stage (
	trabajo_id,
	appointment_at,
	work_type,
	assignee_worker_id,
	assignee_name,
	assignee_worker:workers (
		id,
		full_name,
		role,
		active
	),
	note,
	contact_name,
	contact_phone,
	address_text,
	latitude,
	longitude,
	completed_at,
	created_at,
	updated_at
),
visita:trabajo_visita_stage (
	trabajo_id,
	execution_date,
	contact_name,
	contact_phone,
	confirmed_address,
	utility_bill_asset_id,
	interest_package,
	quotation_type,
	minisplit_attributes,
	house_attributes,
	electrical_attributes,
	roof_attributes,
	notes,
	signature_asset_id,
	completed_at,
	created_at,
	updated_at
),
cotizacion:trabajo_quotation_stage (
	trabajo_id,
	scope_summary,
	amount,
	terms_and_conditions,
	outcome,
	quotation_type,
	rfc,
	rpu,
	completed_at,
	created_at,
	updated_at
),
venta:trabajo_sale_stage (
	trabajo_id,
	quotation_id,
	confirmed_on,
	agreed_amount,
	notes,
	completed_at,
	created_at,
	updated_at
),
media_assets:trabajo_media_assets (
	id,
	trabajo_id,
	stage,
	kind,
	storage_path,
	mime_type,
	size_bytes,
	capture_metadata,
	created_at,
	updated_at
),
document_overrides:trabajo_document_overrides (
	id,
	trabajo_id,
	template_key,
	export_instance_key,
	field_key,
	field_value,
	created_at,
	updated_at
)
`;

function normalizeOneToOne<T>(value: T | T[] | null): T | null {
	if (!value) {
		return null;
	}

	return Array.isArray(value) ? (value[0] ?? null) : value;
}

function normalizeWorkerSummary(
	worker: WorkerSummary | WorkerSummary[] | null,
): WorkerSummary | null {
	return normalizeOneToOne(worker);
}

function normalizeTrabajoAgendaStage(
	stage: TrabajoAgendaStageRow | TrabajoAgendaStageRow[] | null,
): TrabajoAgendaStage | null {
	const normalizedStage = normalizeOneToOne(stage);

	if (!normalizedStage) {
		return null;
	}

	return {
		...normalizedStage,
		assignee_worker: normalizeWorkerSummary(normalizedStage.assignee_worker),
	};
}

export type TrabajoVisitaRecord = Trabajo & {
	agenda: TrabajoAgendaStage | null;
	visita: TrabajoVisitaStage | null;
};

export type TrabajoDocumentRecord = TrabajoDocumentSource & {
	agenda: TrabajoAgendaStage | null;
	visita: TrabajoVisitaStage | null;
	cotizacion: TrabajoQuotationStage | null;
	venta: TrabajoSaleStage | null;
	media_assets: TrabajoMediaAsset[];
	document_overrides: TrabajoDocumentOverride[];
};

function normalizeTrabajoVisitaRow(row: TrabajoVisitaRow): TrabajoVisitaRecord {
	return {
		...row,
		agenda: normalizeTrabajoAgendaStage(row.agenda),
		visita: normalizeOneToOne(row.visita),
	};
}

type TrabajoListAgendaRow = Pick<
	TrabajoAgendaStage,
	| "work_type"
	| "appointment_at"
	| "assignee_name"
	| "assignee_worker_id"
	| "contact_name"
	| "contact_phone"
	| "address_text"
	| "latitude"
	| "longitude"
> & {
	assignee_worker:
		| Pick<WorkerSummary, "full_name">
		| Pick<WorkerSummary, "full_name">[]
		| null;
};

type TrabajoListRow = {
	id: string;
	current_stage: TrabajoStage;
	status: TrabajoStatus;
	intake_name: string;
	intake_phone: string;
	intake_address_text: string;
	intake_latitude: number | null;
	intake_longitude: number | null;
	work_type: string | null;
	created_at: string;
	agenda: TrabajoListAgendaRow | TrabajoListAgendaRow[] | null;
};

function normalizeTrabajoListRow(row: TrabajoListRow): TrabajoListItem {
	const agenda = Array.isArray(row.agenda)
		? (row.agenda[0] ?? null)
		: row.agenda;

	const agendaWorker = Array.isArray(agenda?.assignee_worker)
		? (agenda.assignee_worker[0] ?? null)
		: (agenda?.assignee_worker ?? null);

	return {
		id: row.id,
		current_stage: row.current_stage,
		status: row.status,
		intake_name: row.intake_name,
		intake_address_text: row.intake_address_text,
		created_at: row.created_at,
		agenda_work_type:
			row.work_type?.trim() || agenda?.work_type?.trim() || null,
		assigned_worker_name:
			agendaWorker?.full_name ?? agenda?.assignee_name?.trim() ?? null,
		appointment_at: agenda?.appointment_at ?? null,
		visit_contact: getVisitContact({ ...row, agenda }),
		assignee_worker_id: agenda?.assignee_worker_id ?? null,
	};
}

function escapePostgRESTPattern(value: string): string {
	return value.replace(/\\/g, "\\\\").replace(/[,()]/g, "\\$&");
}

export const getTrabajosForList = cache(
	async (
		filters: TrabajoListFilters = {},
		options: { strictAssignee?: boolean } = {},
	): Promise<TrabajoListItem[]> =>
		(await loadTrabajos(filters, options)).items,
);

/** Una página de la lista; si la página pedida ya no existe, devuelve la primera. */
export const getTrabajosPage = cache(
	async (
		filters: TrabajoListFilters,
		page: number,
	): Promise<ListPage<TrabajoListItem>> => {
		const result = await loadTrabajos(filters, { page });
		return page > 1 && result.items.length === 0
			? { ...(await loadTrabajos(filters, { page: 1 })), page: 1 }
			: { ...result, page };
	},
);

async function loadTrabajos(
	filters: TrabajoListFilters,
	options: { strictAssignee?: boolean; page?: number },
): Promise<{ items: TrabajoListItem[]; total: number }> {
	if (options.strictAssignee && !filters.assignee_worker_id) {
		return { items: [], total: 0 };
	}
	const supabase = await createSupabaseServerClient();
	let request = supabase
		.from("trabajos")
		.select(trabajoListSelect, options.page ? { count: "exact" } : undefined)
		.neq("status", "archived")
		.order("created_at", { ascending: false })
		// Desempate: sin él, un registro podría repetirse o faltar entre páginas.
		.order("id");

	if (filters.stage) {
		request = request.eq("current_stage", filters.stage);
	}

	if (filters.status && filters.status !== "archived") {
		request = request.eq("status", filters.status);
	}

	if (filters.from) {
		request = request.gte(
			"created_at",
			getBusinessDayStart(filters.from).toISOString(),
		);
	}

	if (filters.to) {
		request = request.lt(
			"created_at",
			getBusinessDayStart(filters.to, 1).toISOString(),
		);
	}

	if (filters.q) {
		const normalized = filters.q.trim();
		if (normalized) {
			const escaped = escapePostgRESTPattern(normalized);
			const pattern = `%${escaped}%`;
			const textConditions = [
				`intake_address_text.ilike.${pattern}`,
				`intake_name.ilike.${pattern}`,
			];

			// UUID regex pattern
			const uuidPattern =
				/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
			if (uuidPattern.test(normalized)) {
				textConditions.unshift(`id.eq.${normalized}`);
			}

			request = request.or(textConditions.join(","));
		}
	}

	if (filters.assignee_worker_id) {
		const { data: workerRow, error: workerError } = options.strictAssignee
			? { data: null, error: null }
			: await supabase
					.from("workers")
					.select("full_name")
					.eq("id", filters.assignee_worker_id)
					.maybeSingle();

		if (workerError) {
			throw new Error(
				`No se pudo resolver el trabajador del filtro. ${workerError.message}`,
			);
		}

		let stageRequest = supabase
			.from("trabajo_agenda_stage")
			.select("trabajo_id")
			.eq("assignee_worker_id", filters.assignee_worker_id);

		const legacyAssigneeName = workerRow?.full_name?.trim();
		if (legacyAssigneeName) {
			stageRequest = supabase
				.from("trabajo_agenda_stage")
				.select("trabajo_id")
				.or(
					`assignee_worker_id.eq.${filters.assignee_worker_id},assignee_name.eq.${legacyAssigneeName}`,
				);
		}

		const { data: stageRows, error: stageError } = await stageRequest;

		if (stageError) {
			throw new Error(
				`No se pudieron filtrar los trabajos por trabajador. ${stageError.message}`,
			);
		}

		const trabajoIds = [
			...new Set((stageRows ?? []).map((row) => row.trabajo_id)),
		];

		if (trabajoIds.length === 0) {
			return { items: [], total: 0 };
		}

		request = request.in("id", trabajoIds);
	}

	if (options.page) {
		request = request.range(...getPageRange(options.page));
	}

	const { data, error, count } = await request;

	if (options.page && isPageOutOfRange(error)) {
		return { items: [], total: 0 };
	}

	if (error) {
		throw new Error(`No se pudieron cargar los trabajos. ${error.message}`);
	}

	const items = ((data ?? []) as unknown as TrabajoListRow[]).map(
		normalizeTrabajoListRow,
	);
	// Defense in depth: do not return contact details after reassignment or
	// from a legacy name match to a different technician with the same name.
	const visibleItems = options.strictAssignee
		? items.filter(
				(item) => item.assignee_worker_id === filters.assignee_worker_id,
			)
		: items;
	return { items: visibleItems, total: count ?? visibleItems.length };
}

export const getTrabajoVisitaById = cache(async (id: string) => {
	const supabase = await createSupabaseServerClient();
	const { data, error } = await supabase
		.from("trabajos")
		.select(trabajoVisitaSelect)
		.eq("id", id)
		.neq("status", "archived")
		.maybeSingle();

	if (error) {
		throw new Error(`No se pudo cargar el trabajo. ${error.message}`);
	}

	if (!data) {
		return null;
	}

	return normalizeTrabajoVisitaRow(data as unknown as TrabajoVisitaRow);
});

type TrabajoDocumentRow = Trabajo & {
	agenda: TrabajoAgendaStageRow | TrabajoAgendaStageRow[] | null;
	visita: TrabajoVisitaStage | TrabajoVisitaStage[] | null;
	cotizacion: TrabajoQuotationStage | TrabajoQuotationStage[] | null;
	venta: TrabajoSaleStage | TrabajoSaleStage[] | null;
	media_assets: TrabajoMediaAsset[] | null;
	document_overrides: TrabajoDocumentOverride[] | null;
};

type TrabajoDocumentSelectionRow = {
	id: string;
	current_stage: TrabajoStage;
	status: string;
	intake_name: string;
	intake_phone: string;
	intake_address_text: string;
};

function normalizeDocumentCollection<T>(value: T[] | null): T[] {
	return value ?? [];
}

function normalizeTrabajoDocumentRow(
	row: TrabajoDocumentRow,
): TrabajoDocumentRecord {
	return {
		...row,
		agenda: normalizeTrabajoAgendaStage(row.agenda),
		visita: normalizeOneToOne(row.visita),
		cotizacion: normalizeOneToOne(row.cotizacion),
		venta: normalizeOneToOne(row.venta),
		media_assets: normalizeDocumentCollection(row.media_assets),
		document_overrides: normalizeDocumentCollection(row.document_overrides),
	};
}

function normalizeTrabajoDocumentSelectionRow(
	row: TrabajoDocumentSelectionRow,
): TrabajoDocumentSelectionItem {
	return {
		id: row.id,
		current_stage: row.current_stage,
		status: row.status,
		intake_name: row.intake_name,
		intake_phone: row.intake_phone,
		intake_address_text: row.intake_address_text,
	};
}

function normalizeActiveTrabajoDashboardItem(
	row: ActiveTrabajoDashboardRow,
	title: string | null,
): ActiveTrabajoDashboardItem {
	const fallbackTitle =
		title?.trim() || row.intake_name.trim() || "Trabajo sin título";
	const agenda = Array.isArray(row.agenda)
		? (row.agenda[0] ?? null)
		: row.agenda;
	const agendaWorker = Array.isArray(agenda?.assignee_worker)
		? (agenda.assignee_worker[0] ?? null)
		: (agenda?.assignee_worker ?? null);
	const assignedWorkerName =
		agendaWorker?.full_name ?? agenda?.assignee_name?.trim() ?? null;

	return {
		id: row.id,
		title: fallbackTitle,
		currentStage: row.current_stage,
		currentStageLabel: trabajoStageLabels[row.current_stage],
		assignedWorkerName,
		appointmentAt: agenda?.appointment_at ?? null,
	};
}

export const getTrabajoDocumentById = cache(
	async (id: string, includeArchived = false) => {
		const supabase = await createSupabaseServerClient();
		let request = supabase
			.from("trabajos")
			.select(trabajoDocumentSelect)
			.eq("id", id);

		if (!includeArchived) {
			request = request.neq("status", "archived");
		}

		const { data, error } = await request.maybeSingle();

		if (error) {
			throw new Error(
				`No se pudo cargar el trabajo para documentos. ${error.message}`,
			);
		}

		if (!data) {
			return null;
		}

		return normalizeTrabajoDocumentRow(data as unknown as TrabajoDocumentRow);
	},
);

export const getArchivedTrabajoDocumentById = cache(async (id: string) =>
	getTrabajoDocumentById(id, true),
);

export const getArchivedTrabajos = cache(
	async (): Promise<ArchivedTrabajoListItem[]> => {
		const supabase = await createSupabaseServerClient();
		const { data, error } = await supabase
			.from("trabajos")
			.select(
				"id, intake_name, current_stage, status, archived_previous_status, archived_at, archive_reason, created_at",
			)
			.eq("status", "archived")
			.order("archived_at", { ascending: false });

		if (error) {
			throw new Error(
				`No se pudieron cargar los trabajos archivados. ${error.message}`,
			);
		}

		return (data ?? []) as ArchivedTrabajoListItem[];
	},
);

export const getTrabajoArchiveEvents = cache(async (trabajoId: string) => {
	const supabase = await createSupabaseServerClient();
	const { data, error } = await supabase
		.from("trabajo_archive_events")
		.select(
			"id, trabajo_id, action, actor_user_id, reason, previous_status, created_at",
		)
		.eq("trabajo_id", trabajoId)
		.order("created_at", { ascending: false });

	if (error) {
		throw new Error(
			`No se pudo cargar el historial de archivado. ${error.message}`,
		);
	}

	return (data ?? []) as TrabajoArchiveEvent[];
});

export const getTrabajosForDocumentSelection = cache(async () => {
	const supabase = await createSupabaseServerClient();
	const { data, error } = await supabase
		.from("trabajos")
		.select(
			"id, current_stage, status, intake_name, intake_phone, intake_address_text",
		)
		.neq("status", "archived")
		.order("updated_at", { ascending: false });

	if (error) {
		throw new Error(
			`No se pudieron cargar los trabajos para descargables. ${error.message}`,
		);
	}

	return ((data ?? []) as unknown as TrabajoDocumentSelectionRow[]).map(
		normalizeTrabajoDocumentSelectionRow,
	);
});

export const getTrabajoDashboardSummary = cache(
	async (): Promise<TrabajoDashboardSummary> => {
		const supabase = await createSupabaseServerClient();

		const [
			totalResult,
			agendaResult,
			visitaResult,
			cotizacionResult,
			ventaResult,
			descargablesResult,
		] = await Promise.all([
			supabase
				.from("trabajos")
				.select("id", { count: "exact", head: true })
				.neq("status", "archived"),
				supabase
					.from("trabajos")
					.select("id", { count: "exact", head: true })
					.eq("current_stage", "agenda")
					.neq("status", "archived"),
				supabase
					.from("trabajos")
					.select("id", { count: "exact", head: true })
					.eq("current_stage", "visita")
					.neq("status", "archived"),
				supabase
					.from("trabajos")
					.select("id", { count: "exact", head: true })
					.eq("current_stage", "cotizacion")
					.neq("status", "archived"),
				supabase
					.from("trabajos")
					.select("id", { count: "exact", head: true })
					.eq("current_stage", "venta")
					.neq("status", "archived"),
				supabase
					.from("trabajos")
					.select("id", { count: "exact", head: true })
					.eq("current_stage", "descargables")
					.neq("status", "archived"),
		]);

		for (const result of [
			totalResult,
			agendaResult,
			visitaResult,
			cotizacionResult,
			ventaResult,
			descargablesResult,
		]) {
			if (result.error) {
				throw new Error(
					`No se pudo cargar el resumen de trabajos. ${result.error.message}`,
				);
			}
		}

		return {
			totalTrabajos: totalResult.count ?? 0,
			agendaTrabajos: agendaResult.count ?? 0,
			visitaTrabajos: visitaResult.count ?? 0,
			cotizacionTrabajos: cotizacionResult.count ?? 0,
			ventaTrabajos: ventaResult.count ?? 0,
			descargablesTrabajos: descargablesResult.count ?? 0,
		};
	},
);

export const getActiveTrabajosForDashboard = cache(
	async (): Promise<ActiveTrabajoDashboardItem[]> => {
		const supabase = await createSupabaseServerClient();
		const { data: activeTrabajos, error: activeTrabajosError } = await supabase
			.from("trabajos")
			.select(
				"id, current_stage, intake_name, agenda:trabajo_agenda_stage(appointment_at, assignee_name, assignee_worker:workers(full_name))",
			)
			.eq("status", "open")
			.order("updated_at", { ascending: false })
			.limit(5);

		if (activeTrabajosError) {
			throw new Error(
				`No se pudieron cargar los trabajos activos del tablero. ${activeTrabajosError.message}`,
			);
		}

		const normalizedActiveTrabajos = (activeTrabajos ??
			[]) as ActiveTrabajoDashboardRow[];

		if (normalizedActiveTrabajos.length === 0) {
			return [];
		}

		const { data: agendaItems, error: agendaItemsError } = await supabase
			.from("agenda_items")
			.select("id, titulo")
			.in(
				"id",
				normalizedActiveTrabajos.map((trabajo) => trabajo.id),
			);

		if (agendaItemsError) {
			throw new Error(
				`No se pudieron cargar los títulos del tablero. ${agendaItemsError.message}`,
			);
		}

		const titleByTrabajoId = new Map(
			((agendaItems ?? []) as ActiveTrabajoDashboardTitleRow[]).map((item) => [
				item.id,
				item.titulo,
			]),
		);

		return normalizedActiveTrabajos.map((trabajo) =>
			normalizeActiveTrabajoDashboardItem(
				trabajo,
				titleByTrabajoId.get(trabajo.id) ?? null,
			),
		);
	},
);

export type StageStats = {
	agenda: number;
	visita: number;
	cotizacion: number;
	venta: number;
	descargables: number;
};

export const getTrabajoStageStats = cache(async (): Promise<StageStats> => {
	const supabase = await createSupabaseServerClient();
	const { data, error } = await supabase
		.from("trabajos")
		.select("current_stage")
		.eq("status", "open");

	if (error) {
		throw new Error(
			`No se pudieron cargar las estadísticas por etapa. ${error.message}`,
		);
	}

	const stats: StageStats = {
		agenda: 0,
		visita: 0,
		cotizacion: 0,
		venta: 0,
		descargables: 0,
	};

	(data ?? []).forEach((trabajo) => {
		const stage = trabajo.current_stage as keyof StageStats;
		if (stage in stats) {
			stats[stage]++;
		}
	});

	return stats;
});
