type VisitSubmitButtonProps = {
	isPending: boolean;
	pendingUploads: number;
};

export function VisitSubmitButton({
	isPending,
	pendingUploads,
}: VisitSubmitButtonProps) {
	const isUploading = pendingUploads > 0;

	return (
		<div className="space-y-2">
			<button
				type="submit"
				disabled={isPending || isUploading}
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
					? `${pendingUploads === 1 ? "Falta 1 archivo" : `Faltan ${pendingUploads} archivos`} por subir. Podrás guardar cuando termine.`
					: ""}
			</p>
		</div>
	);
}
