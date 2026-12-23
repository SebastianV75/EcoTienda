import type { useVisitUpload } from "./use-visit-upload";

type UploadStatusProps = {
	upload: Pick<
		ReturnType<typeof useVisitUpload>,
		"uploading" | "failure" | "canRetry" | "error" | "cancel" | "retry" | "remove"
	>;
	uploadingText: string;
	failedText: Record<NonNullable<ReturnType<typeof useVisitUpload>["failure"]>, string>;
};

/** Avance de la subida de un campo, y qué hacer si no se pudo. */
export function UploadStatus({
	upload,
	uploadingText,
	failedText,
}: UploadStatusProps) {
	return (
		<>
			{upload.uploading ? (
				<div className="flex items-center justify-between gap-3">
					<p role="status" className="text-sm text-[var(--muted)]">
						{uploadingText}
					</p>
					<button
						type="button"
						onClick={upload.cancel}
						className="ui-secondary-action shrink-0"
					>
						Cancelar
					</button>
				</div>
			) : null}

			{upload.failure ? (
				<div className="space-y-3 rounded-[18px] border border-rose-200 bg-rose-50 p-3">
					<p role="alert" className="text-sm text-rose-700">
						{failedText[upload.failure]}
					</p>
					<div className="flex flex-wrap gap-3">
						{upload.canRetry ? (
							<button
								type="button"
								onClick={upload.retry}
								className="ui-primary-action"
							>
								Reintentar
							</button>
						) : null}
						<button
							type="button"
							onClick={upload.remove}
							className="ui-secondary-action"
						>
							{upload.canRetry ? "Quitar" : "Elegir otro archivo"}
						</button>
					</div>
				</div>
			) : null}

			{upload.error ? (
				<p
					role="alert"
					className="rounded-[18px] border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"
				>
					{upload.error}
				</p>
			) : null}
		</>
	);
}
