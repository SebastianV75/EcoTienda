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
import { VideoUpload } from "./components/video-upload";
import { GoogleMapsPicker } from "./components/google-maps-picker";
import { DateTimePicker } from "./components/date-time-picker";

import {
	saveVisitaAmpliarAction,
	type VisitaAmpliarActionState,
} from "./visita-ampliar-actions";

type VisitaAmpliarFormProps = {
	trabajoId: string;
	googleMapsApiKey?: string | null;
};

const initialState: VisitaAmpliarActionState = {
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

export function VisitaAmpliarForm({
	trabajoId,
	googleMapsApiKey = null,
}: VisitaAmpliarFormProps) {
	const [state, formAction, isPending] = useActionState(
		useVisitDraftAction(saveVisitaAmpliarAction),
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
						<VisitField label="Fecha" htmlFor="execution_date" required>
							<DateTimePicker name="execution_date" />
						</VisitField>

						<VisitField label="Nombre" htmlFor="contact_name">
							<input
								id="contact_name"
								type="text"
								name="contact_name"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Foto de la casa">
							<ImageUpload
								name="house_photo"
								trabajoId={trabajoId}
								fieldName="house_photo"
							/>
						</VisitField>
					</div>
				</div>

				<div className="space-y-5">
					<SectionHeader>Evidencia del Medidor y Contacto</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Medidor (foto)">
							<ImageUpload
								name="meter_photo"
								trabajoId={trabajoId}
								fieldName="meter_photo"
							/>
						</VisitField>

						<VisitField label="Medidor (video)">
							<VideoUpload
								name="meter_video"
								trabajoId={trabajoId}
								fieldName="meter_video"
							/>
						</VisitField>

						<VisitField label="Teléfono" htmlFor="contact_phone">
							<input
								id="contact_phone"
								type="tel"
								name="contact_phone"
								autoComplete="off"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Correo" htmlFor="email">
							<input
								id="email"
								type="email"
								name="email"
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

						<VisitField label="Recibo de luz">
							<ImageUpload
								name="utility_bill"
								trabajoId={trabajoId}
								fieldName="utility_bill"
							/>
						</VisitField>
					</div>
				</div>

				<div className="space-y-5">
					<SectionHeader>
						Sistema Existente (Inversor y Paneles Actuales)
					</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Capacidad del inversor" htmlFor="inverter_capacity">
							<input
								id="inverter_capacity"
								type="text"
								name="inverter_capacity"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Foto del inversor">
							<ImageUpload
								name="inverter_photo"
								trabajoId={trabajoId}
								fieldName="inverter_photo"
							/>
						</VisitField>

						<VisitField label="Etiqueta del inversor">
							<ImageUpload
								name="inverter_label"
								trabajoId={trabajoId}
								fieldName="inverter_label"
							/>
						</VisitField>

						<VisitField label="Paneles previos" htmlFor="previous_panels">
							<input
								id="previous_panels"
								type="text"
								name="previous_panels"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Foto paneles">
							<ImageUpload
								name="panels_photo"
								trabajoId={trabajoId}
								fieldName="panels_photo"
							/>
						</VisitField>

						<VisitField label="Etiqueta de los paneles">
							<ImageUpload
								name="panels_label"
								trabajoId={trabajoId}
								fieldName="panels_label"
							/>
						</VisitField>

						<VisitField label="Estado de los paneles" htmlFor="panels_condition" className="md:col-span-2">
							<input
								id="panels_condition"
								type="text"
								name="panels_condition"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>
					</div>
				</div>

				<div className="space-y-5">
					<SectionHeader>Detalles de la Ampliación</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Paneles por instalar" htmlFor="panels_to_install">
							<input
								id="panels_to_install"
								type="text"
								inputMode="numeric"
								name="panels_to_install"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Fotos del área">
							<ImageUpload
								name="area_photos"
								trabajoId={trabajoId}
								fieldName="area_photos"
							/>
						</VisitField>

						<VisitField label="Video del área">
							<VideoUpload
								name="area_video"
								trabajoId={trabajoId}
								fieldName="area_video"
							/>
						</VisitField>

						<VisitField label="Medidas">
							<ImageUpload
								name="measurements"
								trabajoId={trabajoId}
								fieldName="measurements"
							/>
						</VisitField>

						<VisitField label="Tipo de aislante" htmlFor="insulation_type">
							<input
								id="insulation_type"
								type="text"
								name="insulation_type"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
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
