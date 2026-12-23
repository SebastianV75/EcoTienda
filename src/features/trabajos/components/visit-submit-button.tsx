import { useRef } from "react";

import type { FormUploads } from "./upload-tracker";

type VisitSubmitButtonProps = {
	isPending: boolean;
	uploads: FormUploads;
};

export function VisitSubmitButton({
	isPending,
	uploads: { pending, failed },
}: VisitSubmitButtonProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const isUploading = pending > 0;
	// Guardar sin una foto que falló la perdería sin que nadie lo note.
	const hasFailed = !isUploading && failed.length > 0;
	const retryable = failed.filter((upload) => upload.canRetry);

	function retryAll() {
		retryable.forEach((upload) => upload.retry());
		// El botón desaparece: el foco no debe perderse.
		containerRef.current?.focus({ preventScroll: true });
	}

	function showFirst() {
		const [first] = failed
			.map((upload) => upload.field())
			.filter((field) => field !== null)
			.sort((a, b) =>
				a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
			);
		first?.scrollIntoView({ block: "center" });
		first?.focus({ preventScroll: true });
	}

	return (
		<div ref={containerRef} tabIndex={-1} className="space-y-2 outline-none">
			{hasFailed ? (
				<div className="space-y-3 rounded-[18px] border border-rose-200 bg-rose-50 p-4">
					<p className="text-sm text-rose-700">
						{failed.length === 1
							? "Falta 1 archivo por subir. Resuélvelo en su campo para poder guardar."
							: `Faltan ${failed.length} archivos por subir. Resuélvelos en su campo para poder guardar.`}
					</p>
					<div className="flex flex-wrap gap-3">
						{retryable.length > 0 ? (
							<button
								type="button"
								onClick={retryAll}
								className="ui-primary-action"
							>
								Reintentar subida
							</button>
						) : null}
						<button
							type="button"
							onClick={showFirst}
							className="ui-secondary-action"
						>
							Ir al archivo
						</button>
					</div>
				</div>
			) : null}
			<button
				type="submit"
				disabled={isPending || isUploading || hasFailed}
				className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center rounded-full bg-[var(--brand-action)] px-5 py-3.5 text-sm font-medium text-white transition duration-200 ease-out hover:bg-[var(--brand-strong)] disabled:cursor-not-allowed disabled:opacity-70"
			>
				{isPending
					? "Guardando..."
					: isUploading
						? "Subiendo archivos..."
						: "Guardar"}
			</button>
			<p role="status" className="text-sm text-[var(--muted)]">
				{isUploading
					? `${pending === 1 ? "Falta 1 archivo" : `Faltan ${pending} archivos`} por subir. Podrás guardar cuando termine.`
					: ""}
			</p>
		</div>
	);
}
