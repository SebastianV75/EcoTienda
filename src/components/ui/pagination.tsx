import Link from "next/link";

import { getPageCount, getPageHref, LIST_PAGE_SIZE } from "@/lib/pagination";

type PaginationProps = {
	label: string;
	pathname: string;
	params: Record<string, string | string[] | undefined>;
	page: number;
	total: number;
};

export function Pagination({
	label,
	pathname,
	params,
	page,
	total,
}: PaginationProps) {
	const pageCount = getPageCount(total);
	if (pageCount === 1) return null;

	const first = (page - 1) * LIST_PAGE_SIZE + 1;
	const last = Math.min(page * LIST_PAGE_SIZE, total);

	return (
		<nav
			aria-label={label}
			className="flex flex-wrap items-center justify-between gap-3"
		>
			<p className="text-sm text-[var(--muted)]">
				{first}–{last} de {total} · Página {page} de {pageCount}
			</p>
			<div className="flex gap-2">
				{page > 1 ? (
					<Link
						href={getPageHref(pathname, params, page - 1)}
						rel="prev"
						className="ui-secondary-action"
					>
						Anterior
					</Link>
				) : null}
				{page < pageCount ? (
					<Link
						href={getPageHref(pathname, params, page + 1)}
						rel="next"
						className="ui-secondary-action"
					>
						Siguiente
					</Link>
				) : null}
			</div>
		</nav>
	);
}
