// Múltiplo de 2 y de 3: llena las filas de tarjetas en todos los anchos.
export const LIST_PAGE_SIZE = 24;

export type ListPage<T> = {
	items: T[];
	total: number;
	page: number;
};

export function parsePage(value: string | string[] | undefined): number {
	const raw = Array.isArray(value) ? value[0] : value;
	return raw && /^\d{1,6}$/.test(raw) ? Math.max(1, Number(raw)) : 1;
}

export function getPageRange(page: number): [from: number, to: number] {
	const from = (page - 1) * LIST_PAGE_SIZE;
	return [from, from + LIST_PAGE_SIZE - 1];
}

export function getPageCount(total: number): number {
	return Math.max(1, Math.ceil(total / LIST_PAGE_SIZE));
}

/** PostgREST responde así cuando la página pedida empieza después del último registro. */
export function isPageOutOfRange(error: { code?: string } | null): boolean {
	return error?.code === "PGRST103";
}

/** Conserva los filtros de la URL; la primera página no lleva parámetro. */
export function getPageHref(
	pathname: string,
	params: Record<string, string | string[] | undefined>,
	page: number,
): string {
	const next = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		const first = Array.isArray(value) ? value[0] : value;
		if (first && key !== "page") next.set(key, first);
	}
	if (page > 1) next.set("page", String(page));
	const query = next.toString();
	return query ? `${pathname}?${query}` : pathname;
}
