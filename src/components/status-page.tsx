import type { ReactNode } from "react";

type StatusPageProps = {
	eyebrow: string;
	title: string;
	description: string;
	children?: ReactNode;
};

export function StatusPage({
	eyebrow,
	title,
	description,
	children,
}: StatusPageProps) {
	return (
		<main className="flex min-h-dvh items-center justify-center px-4 py-10 sm:px-6">
			<section className="w-full max-w-lg rounded-panel border border-[var(--border-soft)] bg-white p-6 shadow-panel sm:p-10">
				<p className="text-sm font-semibold text-[var(--brand-deep)]">
					EcoTienda
				</p>
				<p className="mt-8 text-xs font-semibold uppercase tracking-label text-[var(--brand-strong)]">
					{eyebrow}
				</p>
				<h1 className="mt-3 text-balance text-3xl font-semibold leading-tight tracking-display text-[var(--brand-deep)]">
					{title}
				</h1>
				<p className="mt-4 text-pretty text-base leading-7 text-[var(--muted)]">
					{description}
				</p>
				{children ? (
					<div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
						{children}
					</div>
				) : null}
			</section>
		</main>
	);
}
