type VisitRequestSource = {
	work_type?: string | null;
	agenda?: { work_type?: string | null; note?: string | null } | null;
};

export type VisitRequest = { workType: string | null; note: string | null };

/** Lo que la oficina pidió al agendar: el técnico elige el formulario con esto. */
export function getVisitRequest(source: VisitRequestSource): VisitRequest {
	return {
		workType:
			source.work_type?.trim() || source.agenda?.work_type?.trim() || null,
		note: source.agenda?.note?.trim() || null,
	};
}
