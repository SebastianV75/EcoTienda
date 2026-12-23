import type { FormUploads } from "./upload-tracker";

type VisitSubmitButtonProps = {
	isPending: boolean;
	uploads: FormUploads;
};

export function VisitSubmitButton({
	isPending,
	uploads: { pending, failed },
}: VisitSubmitButtonProps) {
	const isUploading = pending > 0;
	// Guardar sin una foto que falló la perdería sin que nadie lo note.
	const hasFailed = !isUploading && failed.length > 0;

	return (
		<div className="space-y-2">
			{hasFailed ? (
				<div className="space-y-3 rounded-[18px] border border-rose-200 bg-rose-50 p-4">
					<p role="alert" className="text-sm text-rose-700">
						{failed.length === 1
							? "1 archivo no se subió. Reintenta, o quítalo de su campo para guardar sin él."
							: `${failed.length} archivos no se subieron. Reintenta, o quítalos de su campo para guardar sin ellos.`}
					</p>
					<div className="flex flex-wrap gap-3">
						<button
							type="button"
							onClick={() => failed.forEach((upload) => upload.retry())}
							className="ui-primary-action"
						>
							Reintentar subida
						</button>
						<button
							type="button"
							onClick={() => failed[0].show()}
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
