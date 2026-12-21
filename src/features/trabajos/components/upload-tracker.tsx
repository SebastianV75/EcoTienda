"use client";

import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useState,
} from "react";

type RegisterUpload = () => () => void;

const UploadTrackerContext = createContext<RegisterUpload | null>(null);

export const UploadTrackerProvider = UploadTrackerContext.Provider;

/** Cuenta los archivos que se están subiendo dentro de un formulario. */
export function useUploadTracker() {
	const [pendingUploads, setPendingUploads] = useState(0);
	const registerUpload = useCallback<RegisterUpload>(() => {
		setPendingUploads((count) => count + 1);
		return () => setPendingUploads((count) => count - 1);
	}, []);

	return { pendingUploads, registerUpload };
}

/** Avisa al formulario mientras el campo tenga una subida en curso. */
export function useReportUpload(uploading: boolean) {
	const registerUpload = useContext(UploadTrackerContext);

	useEffect(() => {
		if (uploading) return registerUpload?.();
	}, [uploading, registerUpload]);
}
