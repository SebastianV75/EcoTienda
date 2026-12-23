"use client";

import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

type FailedUpload = { retry: () => void; show: () => void };
/** `null` mientras se sube; con acciones si no se pudo subir. */
type TrackedUpload = FailedUpload | null;
type RegisterUpload = (upload: TrackedUpload) => () => void;

export type FormUploads = { pending: number; failed: FailedUpload[] };

const UploadTrackerContext = createContext<RegisterUpload | null>(null);

export const UploadTrackerProvider = UploadTrackerContext.Provider;

/** Lleva la cuenta de los archivos de un formulario que faltan por subir. */
export function useUploadTracker() {
	const [tracked, setTracked] = useState<ReadonlyMap<symbol, TrackedUpload>>(
		new Map(),
	);
	const registerUpload = useCallback<RegisterUpload>((upload) => {
		const id = Symbol();
		setTracked((current) => new Map(current).set(id, upload));
		return () =>
			setTracked((current) => {
				const next = new Map(current);
				next.delete(id);
				return next;
			});
	}, []);
	const uploads = useMemo<FormUploads>(() => {
		const failed = [...tracked.values()].filter((upload) => upload !== null);
		return { pending: tracked.size - failed.length, failed };
	}, [tracked]);

	return { uploads, registerUpload };
}

/** Avisa al formulario mientras el campo tenga un archivo sin subir. */
export function useReportUpload(
	status: "idle" | "uploading" | "failed",
	actions: FailedUpload,
) {
	const registerUpload = useContext(UploadTrackerContext);
	const actionsRef = useRef(actions);
	useEffect(() => {
		actionsRef.current = actions;
	});

	useEffect(() => {
		if (status === "idle") return;
		return registerUpload?.(
			status === "uploading"
				? null
				: {
						retry: () => actionsRef.current.retry(),
						show: () => actionsRef.current.show(),
					},
		);
	}, [status, registerUpload]);
}
