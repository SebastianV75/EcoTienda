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
import { GoogleMapsPicker } from "./components/google-maps-picker";
import { ToggleGroup } from "./components/toggle-group";
import { SurveySelect } from "./components/survey-select";

import {
	saveVisitaMinisplitAction,
	type VisitaMinisplitActionState,
} from "./visita-minisplit-actions";

type VisitaMinisplitFormProps = {
	trabajoId: string;
	googleMapsApiKey?: string | null;
};

const initialState: VisitaMinisplitActionState = {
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

export function VisitaMinisplitForm({
	trabajoId,
	googleMapsApiKey = null,
}: VisitaMinisplitFormProps) {
	const [state, formAction, isPending] = useActionState(
		useVisitDraftAction(saveVisitaMinisplitAction),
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
						<VisitField label="Nombre de cliente" htmlFor="contact_name">
							<input
								id="contact_name"
								type="text"
								name="contact_name"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Correo electrónico" htmlFor="email">
							<input
								id="email"
								type="email"
								name="email"
								autoComplete="off"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Número de teléfono" htmlFor="contact_phone">
							<input
								id="contact_phone"
								type="tel"
								name="contact_phone"
								autoComplete="off"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Ubicación" className="md:col-span-2">
							<GoogleMapsPicker
								name="location"
								addressName="location_address"
								keepPinnedCoordinates
								googleMapsApiKey={googleMapsApiKey}
							/>
						</VisitField>
					</div>
				</div>

				<div className="space-y-5">
					<SectionHeader>Datos Técnicos y Evidencia</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Voltaje">
							<ToggleGroup name="voltage" options={["110v", "220v"]} />
							<p className="text-xs text-[var(--muted)]">
								Se puede observar en el medidor: F1 o F2
							</p>
						</VisitField>

						<VisitField label="Foto del medidor">
							<ImageUpload
								name="meter_photo"
								trabajoId={trabajoId}
								fieldName="meter_photo"
							/>
						</VisitField>

						<VisitField label="Foto de casa">
							<ImageUpload
								name="house_photo"
								trabajoId={trabajoId}
								fieldName="house_photo"
							/>
						</VisitField>

						<VisitField label="Foto del lugar donde va el evaporador">
							<ImageUpload
								name="evaporator_photo"
								trabajoId={trabajoId}
								fieldName="evaporator_photo"
							/>
						</VisitField>

						<VisitField label="Foto de donde va el compresor">
							<ImageUpload
								name="compressor_photo"
								trabajoId={trabajoId}
								fieldName="compressor_photo"
							/>
						</VisitField>
					</div>
				</div>

				<div className="space-y-5">
					<SectionHeader>Cierre de Inspección</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Extra">
							<SurveySelect
								name="extra"
								options={["Base", "Extensión de línea", "Centro de carga", "N/A"]}
							/>
						</VisitField>

						<VisitField label="Nota" htmlFor="notes" className="md:col-span-2">
							<textarea
								id="notes"
								name="notes"
								rows={3}
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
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
