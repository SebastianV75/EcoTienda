"use client";

import { useRef } from "react";

import { PHOTO_UPLOAD_TIMEOUT_MS } from "../visit-upload";
import { UploadStatus } from "./upload-status";
import { useVisitUpload } from "./use-visit-upload";

type ImageUploadProps = {
	name: string;
	trabajoId: string;
	fieldName: string;
	defaultValue?: string;
};

async function compressImage(file: File): Promise<Blob> {
	return new Promise((resolve, reject) => {
		const canvas = document.createElement("canvas");
		const ctx = canvas.getContext("2d");
		if (!ctx)
			return reject(new Error("El navegador no permite procesar la imagen."));
		const img = new Image();
		const objectUrl = URL.createObjectURL(file);

		img.onload = () => {
			URL.revokeObjectURL(objectUrl);
			const maxSize = 1920;
			let { width, height } = img;
			if (width > maxSize || height > maxSize) {
				if (width > height) {
					height = (height / width) * maxSize;
					width = maxSize;
				} else {
					width = (width / height) * maxSize;
					height = maxSize;
				}
			}
			try {
				canvas.width = width;
				canvas.height = height;
				ctx.drawImage(img, 0, 0, width, height);
				canvas.toBlob(
					(blob) =>
						blob
							? resolve(blob)
							: reject(new Error("No se pudo comprimir la imagen.")),
					"image/jpeg",
					0.85,
				);
			} catch (error) {
				reject(error);
			}
		};
		img.onerror = () => {
			URL.revokeObjectURL(objectUrl);
			reject(new Error("La imagen no se pudo decodificar."));
		};
		img.src = objectUrl;
	});
}

export function ImageUpload({
	name,
	trabajoId,
	fieldName,
	defaultValue = "",
}: ImageUploadProps) {
	const fieldRef = useRef<HTMLDivElement>(null);
	const cameraInputRef = useRef<HTMLInputElement>(null);
	const galleryInputRef = useRef<HTMLInputElement>(null);
	const upload = useVisitUpload({
		name,
		trabajoId,
		fieldName,
		defaultValue,
		fieldRef,
		prepare: async (file) => ({
			body: await compressImage(file),
			extension: "jpg",
		}),
		unreadableMessage:
			"No se pudo leer esa imagen. Elige otra o toma la foto de nuevo.",
		timeoutMs: PHOTO_UPLOAD_TIMEOUT_MS,
	});

	return (
		<div
			ref={fieldRef}
			tabIndex={-1}
			className="scroll-mt-4 space-y-2 outline-none"
		>
			{upload.url ? (
				<div className="space-y-2">
					{/* eslint-disable-next-line @next/next/no-img-element -- preview local/storage image without Next optimization inside form workflow */}
					<img
						src={upload.url}
						alt="Imagen seleccionada"
						className="h-64 w-full rounded-[18px] border border-[var(--border-soft)] object-contain bg-[var(--surface)] sm:h-72"
					/>
					<button
						type="button"
						onClick={upload.remove}
						disabled={upload.uploading}
						className="min-h-11 rounded-full border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-2 text-sm text-[var(--brand-deep)] transition duration-200 hover:bg-[rgba(239,246,239,0.96)] disabled:opacity-50"
					>
						Cambiar imagen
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
						📷 Cámara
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
				uploadingText="Subiendo imagen…"
				failedText={{
					signal:
						"La foto no se subió. La conservamos aquí: revisa tu señal y reintenta.",
					cancelled: "Cancelaste la subida. La foto sigue aquí.",
					"too-large":
						"La foto es demasiado grande para subirla. Quítala para elegir otra o guardar sin ella.",
					denied:
						"No tienes permiso para subir fotos a esta visita. Avisa a la oficina, o quítala para guardar sin ella.",
					rejected:
						"El servidor no aceptó la foto. Reintenta, o quítala para elegir otra.",
					lost: "Esta foto no alcanzó a subirse antes de cerrar la página. Quita el aviso para tomarla de nuevo o guardar sin ella.",
				}}
			/>

			<input
				ref={cameraInputRef}
				type="file"
				accept="image/*"
				capture="environment"
				onChange={upload.start}
				className="hidden"
				disabled={upload.uploading}
			/>
			<input
				ref={galleryInputRef}
				type="file"
				accept="image/*"
				onChange={upload.start}
				className="hidden"
				disabled={upload.uploading}
			/>
			<input type="hidden" name={name} value={upload.url} />
			<input type="hidden" {...upload.missingField} />
		</div>
	);
}
