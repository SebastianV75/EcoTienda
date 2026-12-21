"use client";

import { useEffect } from "react";

import { StatusPage } from "@/components/status-page";

export default function ErrorPage({
	error,
	unstable_retry,
}: {
	error: Error & { digest?: string };
	unstable_retry: () => void;
}) {
	useEffect(() => {
		console.error(error);
	}, [error]);

	return (
		<StatusPage
			eyebrow="Error al cargar"
			title="No pudimos cargar esta página"
			description="Revisa tu conexión y vuelve a intentarlo. Si continúa, avisa al equipo de EcoTienda."
		>
			<button
				type="button"
				onClick={() => unstable_retry()}
				className="ui-primary-action"
			>
				Reintentar
			</button>
			{error.digest ? (
				<p className="text-xs text-[var(--muted)]">Código: {error.digest}</p>
			) : null}
		</StatusPage>
	);
}
