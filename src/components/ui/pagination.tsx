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
			<p role="status" className="text-sm text-[var(--muted)]">
				{first}–{last} de {total} · Página {page} de {pageCount}
			</p>
			<div className="flex gap-2">
				<PageLink
					href={getPageHref(pathname, params, Math.max(1, page - 1))}
					rel="prev"
					disabled={page === 1}
				>
					Anterior
				</PageLink>
				<PageLink
					href={getPageHref(pathname, params, Math.min(pageCount, page + 1))}
					rel="next"
					disabled={page === pageCount}
				>
					Siguiente
				</PageLink>
			</div>
		</nav>
	);
}

// En los extremos el enlace se queda, inactivo y apuntando a la misma página:
// si desapareciera, quien navega con teclado perdería el foco.
function PageLink({
	disabled,
	children,
	...props
}: {
	href: string;
	rel: "prev" | "next";
	disabled: boolean;
	children: string;
}) {
	return (
		<Link
			{...props}
			aria-disabled={disabled || undefined}
			className="ui-secondary-action aria-disabled:pointer-events-none aria-disabled:opacity-50"
		>
			{children}
		</Link>
	);
}
