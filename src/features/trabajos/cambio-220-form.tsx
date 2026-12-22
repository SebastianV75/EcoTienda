"use client";

import { useActionState } from "react";

import { submitPreservingValues } from "@/lib/form-submit";

import { ImageUpload } from "./components/image-upload";
import {
	UploadTrackerProvider,
	useUploadTracker,
} from "./components/upload-tracker";
import { VisitSubmitButton } from "./components/visit-submit-button";
import { VisitField } from "./components/visit-field";
import { useVisitDraftAction } from "./components/visit-draft";

import {
	saveCambio220Action,
	type Cambio220ActionState,
} from "./cambio-220-actions";

type Cambio220FormProps = {
	trabajoId: string;
};

const initialState: Cambio220ActionState = {
	error: null,
	success: null,
};

function SectionHeader({ children }: { children: React.ReactNode }) {
	return (
		<h2 className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--brand-strong)]">
			{children}
		</h2>
	);
}

function sectionFieldClass() {
	return "w-full min-w-0 rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-3 text-[var(--foreground)] outline-none transition duration-200 ease-out focus:border-emerald-300";
}

export function Cambio220Form({ trabajoId }: Cambio220FormProps) {
	const [state, formAction, isPending] = useActionState(
		useVisitDraftAction(saveCambio220Action),
		initialState,
	);
	const { pendingUploads, registerUpload } = useUploadTracker();

	return (
		<form
			action={formAction}
			onSubmit={submitPreservingValues(formAction)}
			className="space-y-5"
		>
			<input type="hidden" name="trabajo_id" value={trabajoId} />

			<UploadTrackerProvider value={registerUpload}>
				<div className="space-y-5">
					<SectionHeader>Datos Generales</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Nombre del cliente" htmlFor="contact_name">
							<input
								id="contact_name"
								type="text"
								name="contact_name"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Dirección" htmlFor="address">
							<input
								id="address"
								type="text"
								name="address"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>
					</div>
				</div>

				<div className="space-y-5">
					<SectionHeader>Evidencia Fotográfica</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Foto del medidor">
							<ImageUpload name="meter_photo" trabajoId={trabajoId} fieldName="meter_photo" />
						</VisitField>

						<VisitField label="Foto de la quinta terminal puesta">
							<ImageUpload name="terminal_photo" trabajoId={trabajoId} fieldName="terminal_photo" />
						</VisitField>
					</div>
				</div>
			</UploadTrackerProvider>

			{state.error ? (
				<p role="alert" className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
					{state.error}
				</p>
			) : null}

			{state.success ? (
				<p className="rounded-[18px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
					{state.success}
				</p>
			) : null}

			<VisitSubmitButton
				isPending={isPending}
				pendingUploads={pendingUploads}
			/>
		</form>
	);
}
