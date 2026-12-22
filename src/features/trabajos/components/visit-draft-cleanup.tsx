"use client";

import { useEffect } from "react";

import { purgeVisitDrafts } from "../visit-draft-storage";

/** Quita de este dispositivo los borradores de visita caducados. */
export function VisitDraftCleanup() {
	useEffect(() => {
		try {
			purgeVisitDrafts(window.localStorage);
		} catch {
			// Sin acceso al almacenamiento no hay borradores que quitar.
		}
	}, []);

	return null;
}
