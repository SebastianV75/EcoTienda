"use client";

import { useActionState, useState } from "react";

import { submitPreservingValues } from "@/lib/form-submit";

import { SignaturePad } from "./components/signature-pad";
import { ImageUpload } from "./components/image-upload";
import {
	UploadTrackerProvider,
	useUploadTracker,
} from "./components/upload-tracker";
import { VisitSubmitButton } from "./components/visit-submit-button";
import { VisitField } from "./components/visit-field";
import { useVisitDraftAction, useVisitDraftValue } from "./components/visit-draft";
import { GoogleMapsPicker } from "./components/google-maps-picker";
import { ToggleGroup } from "./components/toggle-group";
import { SurveySelect } from "./components/survey-select";
import { DropdownSelect } from "./components/dropdown-select";
import { DateTimePicker } from "./components/date-time-picker";

import {
	saveVisitaPanelesAction,
	type VisitaPanelesActionState,
} from "./visita-paneles-actions";

type VisitaPanelesFormProps = {
	trabajoId: string;
	googleMapsApiKey?: string | null;
};

const initialState: VisitaPanelesActionState = {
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

export function VisitaPanelesForm({
	trabajoId,
	googleMapsApiKey = null,
}: VisitaPanelesFormProps) {
	const [state, formAction, isPending] = useActionState(
		useVisitDraftAction(saveVisitaPanelesAction),
		initialState,
	);
	const { pendingUploads, registerUpload } = useUploadTracker();
	const [hasMinisplit, setHasMinisplit] = useState(
		useVisitDraftValue("has_minisplit"),
	);

	return (
		<form
			action={formAction}
			onSubmit={submitPreservingValues(formAction)}
			className="space-y-5"
		>
			<input type="hidden" name="trabajo_id" value={trabajoId} />

			<UploadTrackerProvider value={registerUpload}>
				<div className="space-y-5">
					<SectionHeader>Datos Generales del Cliente</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Fecha de realización" htmlFor="execution_date" required>
							<DateTimePicker name="execution_date" />
						</VisitField>

						<VisitField label="Nombre de cliente" htmlFor="contact_name">
							<input
								id="contact_name"
								type="text"
								name="contact_name"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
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
					<SectionHeader>Información del Proyecto / Cotización</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Recibo de luz">
							<ImageUpload
								name="utility_bill"
								trabajoId={trabajoId}
								fieldName="utility_bill"
							/>
						</VisitField>

						<VisitField label="Paquete de interés" htmlFor="interest_package">
							<input
								id="interest_package"
								type="text"
								name="interest_package"
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Tipo de cotización" className="md:col-span-2">
							<SurveySelect
								name="quotation_type"
								options={["De contado", "Precio de lista", "Plan 50/50"]}
							/>
						</VisitField>
					</div>
				</div>

				<div className="space-y-5">
					<SectionHeader>Lógica Condicional (Minisplits)</SectionHeader>
					<div className="space-y-4">
						<VisitField label="¿Con minisplits?">
							<SurveySelect
								name="has_minisplit"
								options={["Si", "No"]}
								onChange={setHasMinisplit}
							/>
						</VisitField>

						{hasMinisplit === "Si" && (
							<div className="grid gap-4 md:grid-cols-2">
								<VisitField label="Especificaciones de minisplit" htmlFor="minisplit_specs">
									<input
										id="minisplit_specs"
										type="text"
										name="minisplit_specs"
										placeholder="Escribe aquí"
										className={sectionFieldClass()}
									/>
								</VisitField>

								<VisitField label="Foto de donde va el minisplit">
									<ImageUpload
										name="minisplit_photo"
										trabajoId={trabajoId}
										fieldName="minisplit_photo"
									/>
								</VisitField>
							</div>
						)}
					</div>
				</div>

				<div className="space-y-5">
					<SectionHeader>
						Evidencia Fotográfica y Detalles Técnicos (Casa y Medidor)
					</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Hojas de visita">
							<ImageUpload
								name="hojas_visita"
								trabajoId={trabajoId}
								fieldName="hojas_visita"
							/>
						</VisitField>

						<VisitField label="Imagen de casa">
							<ImageUpload
								name="house_image"
								trabajoId={trabajoId}
								fieldName="house_image"
							/>
						</VisitField>

						<VisitField label="Orientación">
							<DropdownSelect
								name="orientation"
								options={[
									"Norte",
									"Sur",
									"Este",
									"Oeste",
									"Noreste",
									"Noroeste",
									"Sureste",
									"Suroeste",
								]}
								description="viendo la casa de la puerta hacia la calle"
							/>
						</VisitField>

						<VisitField label="Pisos">
							<ToggleGroup name="floors" options={["1", "2"]} />
						</VisitField>

						<VisitField label="Imagen del medidor de lejos">
							<ImageUpload
								name="meter_far"
								trabajoId={trabajoId}
								fieldName="meter_far"
							/>
						</VisitField>

						<VisitField label="Imagen de medidor de cerca">
							<ImageUpload
								name="meter_close"
								trabajoId={trabajoId}
								fieldName="meter_close"
							/>
						</VisitField>

						<VisitField label="Voltaje">
							<ToggleGroup name="voltage" options={["110v", "220v"]} />
							<p className="text-xs text-[var(--muted)]">
								En el medidor dice 1F o 2F
							</p>
						</VisitField>

						<VisitField label="Medidor">
							<ToggleGroup
								name="meter_position"
								options={["Da a la calle", "Adentro del barandal"]}
							/>
						</VisitField>

						<VisitField label="Tiene mufa">
							<ToggleGroup name="has_mufa" options={["Si", "No"]} />
						</VisitField>

						<VisitField label="Imagen de centro de carga">
							<ImageUpload
								name="load_center"
								trabajoId={trabajoId}
								fieldName="load_center"
							/>
						</VisitField>

						<VisitField label="Imagen de subida eléctrica">
							<ImageUpload
								name="electrical_rise"
								trabajoId={trabajoId}
								fieldName="electrical_rise"
							/>
						</VisitField>
					</div>
				</div>

				<div className="space-y-5">
					<SectionHeader>Inspección del Techo y Estructura</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Tiene escalera marina">
							<ToggleGroup name="has_marine_ladder" options={["Si", "No"]} />
						</VisitField>

						<VisitField label="Imagen del techo">
							<ImageUpload
								name="roof_image"
								trabajoId={trabajoId}
								fieldName="roof_image"
							/>
						</VisitField>

						<VisitField label="Material del techo">
							<SurveySelect
								name="roof_material"
								options={["Losa", "Lámina", "Madera"]}
							/>
						</VisitField>

						<VisitField label="Tipo de aislamiento">
							<DropdownSelect
								name="insulation_type"
								options={["Ninguno", "Básico", "Térmico", "Impermeable"]}
							/>
						</VisitField>

						<VisitField label="Imagen de sombreado 1">
							<ImageUpload
								name="shading_1"
								trabajoId={trabajoId}
								fieldName="shading_1"
							/>
						</VisitField>

						<VisitField label="Imagen de sombreado 2">
							<ImageUpload
								name="shading_2"
								trabajoId={trabajoId}
								fieldName="shading_2"
							/>
						</VisitField>

						<VisitField label="Medidas del techo">
							<ImageUpload
								name="roof_measurements"
								trabajoId={trabajoId}
								fieldName="roof_measurements"
							/>
						</VisitField>

						<VisitField label="Tipo de estructura">
							<SurveySelect
								name="structure_type"
								options={["1 nivel", "2 niveles", "Ambos"]}
							/>
						</VisitField>
					</div>
				</div>

				<div className="space-y-5">
					<SectionHeader>Cierre del Formulario</SectionHeader>
					<div className="grid gap-4 md:grid-cols-2">
						<VisitField label="Notas adicionales" htmlFor="notes" className="md:col-span-2">
							<textarea
								id="notes"
								name="notes"
								rows={3}
								placeholder="Escribe aquí"
								className={sectionFieldClass()}
							/>
						</VisitField>

						<VisitField label="Cliente (firma)" className="md:col-span-2">
							<SignaturePad name="signature" />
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
