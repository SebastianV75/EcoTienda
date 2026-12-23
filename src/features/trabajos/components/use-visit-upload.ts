"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";

import { tryUpload } from "../visit-upload";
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
	const [status, setStatus] = useState<"idle" | "uploading" | "failed">("idle");
	const [unreadable, setUnreadable] = useState(false);
	const preparedRef = useRef<PreparedFile | null>(null);
	const attemptRef = useRef<AbortController | null>(null);

	useEffect(() => () => attemptRef.current?.abort(), []);

	async function upload(prepared: PreparedFile, attempt: AbortController) {
		const bucket = createSupabaseBrowserClient().storage.from(BUCKET_NAME);
		const uploaded = await tryUpload(
			() =>
				bucket.upload(prepared.path, prepared.body, {
					cacheControl: "3600",
					upsert: false,
					contentType: prepared.body.type,
				}),
			{ signal: attempt.signal, timeoutMs },
		);
		// Otro intento, o quitar el archivo, manda sobre este.
		if (attemptRef.current !== attempt) return;
		if (uploaded) {
			preparedRef.current = null;
			setUrl(bucket.getPublicUrl(prepared.path).data.publicUrl);
		}
		setStatus(uploaded ? "idle" : "failed");
	}

	function startAttempt() {
		const attempt = new AbortController();
		attemptRef.current = attempt;
		setUnreadable(false);
		setStatus("uploading");
		return attempt;
	}

	async function start(event: React.ChangeEvent<HTMLInputElement>) {
		const input = event.target;
		const file = input.files?.[0];
		if (!file) return;

		const attempt = startAttempt();
		try {
			const { body, extension } = await prepare(file);
			preparedRef.current = {
				path: `${trabajoId}/${fieldName}-${crypto.randomUUID()}.${extension}`,
				body,
			};
		} catch {
			if (attemptRef.current !== attempt) return;
			setUnreadable(true);
			setStatus("idle");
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

	function retry() {
		if (!preparedRef.current || status !== "failed") return;
		void upload(preparedRef.current, startAttempt());
	}

	function remove() {
		attemptRef.current = null;
		preparedRef.current = null;
		setUrl("");
		setStatus("idle");
	}

	useReportUpload(status, {
		retry,
		show: () => {
			fieldRef.current?.scrollIntoView({ block: "center" });
			focusField();
		},
	});

	return {
		url,
		uploading: status === "uploading",
		failed: status === "failed",
		error: unreadable ? unreadableMessage : null,
		start,
		cancel: () => {
			attemptRef.current?.abort();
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
