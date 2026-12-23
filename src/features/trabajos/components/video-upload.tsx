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
			extension: /\.([a-z0-9]{2,5})$/i.exec(file.name)?.[1] ?? "mp4",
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
			) : upload.uploading || upload.failure ? null : (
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
				failedText={{
					signal:
						"El video no se subió. Lo conservamos aquí: revisa tu señal y reintenta.",
					cancelled: "Cancelaste la subida. El video sigue aquí.",
					"too-large":
						"El video es demasiado grande para subirlo. Quítalo para grabar uno más corto o guardar sin él.",
					denied:
						"No tienes permiso para subir videos a esta visita. Avisa a la oficina, o quítalo para guardar sin él.",
					rejected:
						"El servidor no aceptó el video. Reintenta, o quítalo para elegir otro.",
					lost: "Este video no alcanzó a subirse antes de cerrar la página. Quita el aviso para grabarlo de nuevo o guardar sin él.",
				}}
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
			<input type="hidden" {...upload.missingField} />
		</div>
	);
}
