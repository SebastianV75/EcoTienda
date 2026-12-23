"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

import {
	createSupabaseBrowserClient,
	createSupabaseUploadClient,
} from "@/lib/supabase/client";

import { tryUpload, type UploadFailure } from "../visit-upload";
import { useReportUpload } from "./upload-tracker";
import { useVisitDraftValue } from "./visit-draft";

const BUCKET_NAME = "visita-images";

type PreparedFile = { path: string; body: Blob };

type VisitUploadOptions = {
	name: string;
	trabajoId: string;
	fieldName: string;
	defaultValue: string;
	/** El campo completo: recibe el foco cuando sus botones cambian. */
	fieldRef: RefObject<HTMLElement | null>;
	/** Deja el archivo listo para subir. Si falla, hay que elegir otro. */
	prepare: (file: File) => Promise<{ body: Blob; extension: string }>;
	unreadableMessage: string;
	timeoutMs?: number;
};

type UploadStatus =
	| { is: "idle" | "uploading" }
	/** `lost`: la página se cerró antes de subirlo y el archivo ya no está. */
	| { is: "failed"; reason: UploadFailure | "lost" };

/**
 * Sube el archivo de un campo de visita. Si la señal falla, lo conserva para
 * reintentar: una foto tomada con la cámara puede no estar en la galería.
 */
export function useVisitUpload({
	name,
	trabajoId,
	fieldName,
	defaultValue,
	fieldRef,
	prepare,
	unreadableMessage,
	timeoutMs,
}: VisitUploadOptions) {
	const [url, setUrl] = useState(useVisitDraftValue(name, defaultValue));
	const missingName = `${name}_missing`;
	const wasMissing = useVisitDraftValue(missingName);
	const [status, setStatus] = useState<UploadStatus>(
		wasMissing ? { is: "failed", reason: "lost" } : { is: "idle" },
	);
	const [unreadable, setUnreadable] = useState(false);
	const preparedRef = useRef<PreparedFile | null>(null);
	const attemptRef = useRef<AbortController | null>(null);

	useEffect(() => () => attemptRef.current?.abort(), []);

	async function upload(prepared: PreparedFile, attempt: AbortController) {
		const failure = await tryUpload(
			async (signal) => {
				const client = await createSupabaseUploadClient(signal);
				return client.storage.from(BUCKET_NAME).upload(prepared.path, prepared.body, {
					cacheControl: "3600",
					upsert: false,
					contentType: prepared.body.type,
				});
			},
			{ signal: attempt.signal, timeoutMs },
		);
		// Otro intento, o quitar el archivo, manda sobre este.
		if (attemptRef.current !== attempt) return;
		if (failure) {
			setStatus({ is: "failed", reason: failure });
			return;
		}
		preparedRef.current = null;
		setUrl(
			createSupabaseBrowserClient().storage.from(BUCKET_NAME).getPublicUrl(prepared.path)
				.data.publicUrl,
		);
		setStatus({ is: "idle" });
	}

	function startAttempt() {
		const attempt = new AbortController();
		attemptRef.current = attempt;
		setUnreadable(false);
		setStatus({ is: "uploading" });
		return attempt;
	}

	async function start(event: React.ChangeEvent<HTMLInputElement>) {
		const input = event.target;
		const file = input.files?.[0];
		if (!file) return;

		const attempt = startAttempt();
		try {
			const { body, extension } = await prepare(file);
			// Se canceló mientras se preparaba.
			if (attemptRef.current !== attempt) return;
			preparedRef.current = {
				path: `${trabajoId}/${fieldName}-${crypto.randomUUID()}.${extension}`,
				body,
			};
		} catch {
			if (attemptRef.current !== attempt) return;
			setUnreadable(true);
			setStatus({ is: "idle" });
			return;
		} finally {
			// Permite elegir otra vez el mismo archivo.
			input.value = "";
		}
		await upload(preparedRef.current, attempt);
	}

	// Los botones cambian con el estado: el foco se queda en el campo.
	function focusField() {
		fieldRef.current?.focus({ preventScroll: true });
	}

	const canRetry =
		status.is === "failed" &&
		(status.reason === "signal" || status.reason === "cancelled");

	function retry() {
		if (!preparedRef.current || !canRetry) return;
		void upload(preparedRef.current, startAttempt());
	}

	function remove() {
		attemptRef.current = null;
		preparedRef.current = null;
		setUrl("");
		setStatus({ is: "idle" });
	}

	useReportUpload(status.is, {
		canRetry,
		retry,
		field: () => fieldRef.current,
	});

	return {
		url,
		uploading: status.is === "uploading",
		failure: status.is === "failed" ? status.reason : null,
		canRetry,
		error: unreadable ? unreadableMessage : null,
		/** Campo oculto: el borrador recuerda que faltó un archivo. */
		missingField: { name: missingName, value: status.is === "idle" ? "" : "1" },
		start,
		cancel: () => {
			if (preparedRef.current) attemptRef.current?.abort();
			else remove();
			focusField();
		},
		retry: () => {
			retry();
			focusField();
		},
		remove: () => {
			remove();
			focusField();
		},
	};
}
