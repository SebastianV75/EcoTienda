"use client";

import { useRef } from "react";

import { UploadStatus } from "./upload-status";
import { useVisitUpload } from "./use-visit-upload";

type VideoUploadProps = {
	name: string;
	trabajoId: string;
	fieldName: string;
	defaultValue?: string;
};

export function VideoUpload({
	name,
	trabajoId,
	fieldName,
	defaultValue = "",
}: VideoUploadProps) {
	const fieldRef = useRef<HTMLDivElement>(null);
	const cameraInputRef = useRef<HTMLInputElement>(null);
	const galleryInputRef = useRef<HTMLInputElement>(null);
	// Sin límite de tiempo: un video puede tardar varios minutos. Se puede cancelar.
	const upload = useVisitUpload({
		name,
		trabajoId,
		fieldName,
		defaultValue,
		fieldRef,
		prepare: async (file) => ({
			body: file,
			extension: file.name.split(".").pop() || "mp4",
		}),
		unreadableMessage: "No se pudo leer ese video. Elige otro.",
	});

	return (
		<div
			ref={fieldRef}
			tabIndex={-1}
			className="scroll-mt-4 space-y-2 outline-none"
		>
			{upload.url ? (
				<div className="space-y-2">
					<video
						src={upload.url}
						controls
						className="w-full rounded-[18px] border border-[var(--border-soft)]"
					/>
					<button
						type="button"
						onClick={upload.remove}
						disabled={upload.uploading}
						className="min-h-11 rounded-full border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-2 text-sm text-[var(--brand-deep)] transition duration-200 hover:bg-[rgba(239,246,239,0.96)] disabled:opacity-50"
					>
						Cambiar video
					</button>
				</div>
			) : upload.uploading || upload.failed ? null : (
				<div className="grid grid-cols-2 gap-2">
					<button
						type="button"
						onClick={() => cameraInputRef.current?.click()}
						disabled={upload.uploading}
						className="min-h-11 rounded-[18px] border border-[var(--border-soft)] bg-white px-3 py-3 text-sm text-[var(--brand-deep)] transition duration-200 hover:border-[var(--brand)] hover:bg-[var(--surface)] disabled:opacity-50"
					>
						🎬 Grabar
					</button>
					<button
						type="button"
						onClick={() => galleryInputRef.current?.click()}
						disabled={upload.uploading}
						className="min-h-11 rounded-[18px] border border-[var(--border-soft)] bg-white px-3 py-3 text-sm text-[var(--brand-deep)] transition duration-200 hover:border-[var(--brand)] hover:bg-[var(--surface)] disabled:opacity-50"
					>
						🖼️ Galería
					</button>
				</div>
			)}

			<UploadStatus
				upload={upload}
				uploadingText="Subiendo video…"
				failedText="El video no se subió. Lo conservamos aquí: revisa tu señal y reintenta."
			/>

			<input
				ref={cameraInputRef}
				type="file"
				accept="video/*"
				capture="environment"
				onChange={upload.start}
				className="hidden"
				disabled={upload.uploading}
			/>
			<input
				ref={galleryInputRef}
				type="file"
				accept="video/*"
				onChange={upload.start}
				className="hidden"
				disabled={upload.uploading}
			/>
			<input type="hidden" name={name} value={upload.url} />
		</div>
	);
}
