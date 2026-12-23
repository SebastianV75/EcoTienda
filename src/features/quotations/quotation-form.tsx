"use client";

import {
	useState,
	useEffect,
	useRef,
	useTransition,
	type FormEvent,
} from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";

import {
	createQuotationAction,
	updateQuotationAction,
	saveDraftAction,
	type QuotationActionState,
} from "@/features/quotations/actions";
import { hasPositiveTotal } from "@/features/quotations/quotation-confirmation";
import { normalizeQuotationItems } from "@/features/quotations/quotation-items";
import { QuotationHeader } from "@/features/quotations/quotation-header";
import { QuotationTabs } from "@/features/quotations/quotation-tabs";
import { QuotationTable } from "@/features/quotations/quotation-table";
import { QuotationFooter } from "@/features/quotations/quotation-footer";
import { QuotationConflictNotice } from "@/features/quotations/quotation-conflict-notice";
import {
	createQuotationSaveQueue,
	type QuotationSaveTarget,
} from "@/features/quotations/quotation-save-queue";
import type { QuotationItem } from "@/types/quotation";

type EditQuotationFormProps = {
	initialData?: {
		quotation_number: string | null;
		quotation_id?: string | null;
		version?: string | null;
		trabajo_id: string | null;
		supplier_name: string;
		project: string | null;
		terms_and_conditions: string | null;
		status: string | null;
		order_deadline: string | null;
		expected_delivery: string | null;
		/** Total guardado. Puede no coincidir con los productos en registros viejos. */
		total?: number;
		items: QuotationItem[];
	};
};

type Conflict = { quotationId: string; version: string };

const initialState: QuotationActionState = {
	error: null,
};

function createEmptyItem(sortOrder: number): QuotationItem {
	return {
		product_name: "",
		quantity: 1,
		unit: "pz",
		unit_price: 0,
		amount: 0,
		sort_order: sortOrder,
	};
}

function isZeroTotal(items: QuotationItem[]) {
	return !hasPositiveTotal(items.reduce((sum, item) => sum + item.amount, 0));
}

export function EditQuotationForm({
	initialData = {
		quotation_number: null,
		quotation_id: null,
		trabajo_id: null,
		supplier_name: "",
		project: null,
		status: null,
		terms_and_conditions: null,
		order_deadline: null,
		expected_delivery: null,
		items: [],
	},
}: EditQuotationFormProps) {
	const isEditing = !!initialData.quotation_number;
	// El cliente solo se escribe si faltaba al abrir; guardar no debe bloquearlo.
	const [lockedProject] = useState(initialData.project);
	const [wasAcceptedAtZero] = useState(
		() =>
			initialData.status === "accepted" &&
			isZeroTotal(initialData.items) &&
			!hasPositiveTotal(initialData.total ?? 0),
	);

	const [enqueueSave] = useState(() =>
		createQuotationSaveQueue({
			quotationId: initialData.quotation_id ?? null,
			version: initialData.version ?? null,
		}),
	);
	const router = useRouter();
	const formRef = useRef<HTMLFormElement>(null);
	const [conflict, setConflict] = useState<Conflict | null>(null);
	const conflictRef = useRef<Conflict | null>(null);
	// Versión que la persona aceptó reemplazar; solo vale para un envío.
	const overwriteVersionRef = useRef<string | null>(null);

	function updateConflict(next: Conflict | null) {
		conflictRef.current = next;
		setConflict(next);
	}

	const [state, formAction, isPending] = useActionState(
		(previousState: QuotationActionState, data: FormData) =>
			enqueueSave(async ({ quotationId, version }) => {
				data.set("quotation_id", quotationId ?? "");
				data.set("version", overwriteVersionRef.current ?? version ?? "");
				overwriteVersionRef.current = null;
				const wasValid = canBeSaved();
				const result = await (isEditing
					? updateQuotationAction(previousState, data)
					: createQuotationAction(previousState, data));
				if (!result.success) hasChangesRef.current = true;
				serverRefusedRef.current =
					!result.success && !result.conflictVersion && wasValid;
				if (result.success) {
					// Al crearla siempre queda como borrador.
					canStayAtZeroRef.current =
						isEditing &&
						data.get("status") === "accepted" &&
						isZeroTotal(JSON.parse(String(data.get("items"))));
					updateConflict(null);
					setDraftError(null);
				} else if (result.conflictVersion && quotationId) {
					updateConflict({ quotationId, version: result.conflictVersion });
				}
				return result;
			}),
		initialState,
	);
	const [, startTransition] = useTransition();
	const [activeTab, setActiveTab] = useState<"products" | "other">(
		(initialData.supplier_name ?? "").trim() ? "products" : "other",
	);
	const [items, setItems] = useState<QuotationItem[]>(initialData.items);
	const [lastSaved, setLastSaved] = useState<Date | null>(null);
	const [draftError, setDraftError] = useState<string | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
	const hasChangesRef = useRef(false);
	const draftSavedRef = useRef(false);
	// El último guardado falló con datos válidos: es probable que el siguiente también.
	const serverRefusedRef = useRef(false);
	// El servidor no acepta una cotización en $0, salvo que ya estuviera así. Una
	// nueva se guarda primero como borrador.
	const canStayAtZeroRef = useRef(!initialData.quotation_id || wasAcceptedAtZero);
	const itemsRef = useRef(items);

	// Estado controlado para todos los campos del formulario
	const [formData, setFormData] = useState({
		supplier_name: initialData.supplier_name ?? "",
		project: initialData.project ?? "",
		status: initialData.status ?? "draft",
		terms_and_conditions: initialData.terms_and_conditions ?? "",
		order_deadline: initialData.order_deadline ?? "",
		expected_delivery: initialData.expected_delivery ?? "",
		trabajo_id: initialData.trabajo_id ?? "",
	});
	const formDataRef = useRef(formData);

	useEffect(() => {
		formDataRef.current = formData;
	}, [formData]);

	useEffect(() => {
		itemsRef.current = items;
	}, [items]);

	/** Revisa lo mismo que el servidor puede rechazar por los datos escritos. */
	function canBeSaved() {
		const { supplier_name, project, status } = formDataRef.current;
		const currentItems = itemsRef.current;
		return Boolean(
			supplier_name.trim() &&
				project.trim() &&
				!normalizeQuotationItems(currentItems).error &&
				(status !== "accepted" ||
					canStayAtZeroRef.current ||
					!isZeroTotal(currentItems)),
		);
	}

	function scheduleDraftSave() {
		// El error era del guardado anterior; este todavía puede funcionar.
		setDraftError(null);
		if (saveTimeoutRef.current) {
			clearTimeout(saveTimeoutRef.current);
		}

		saveTimeoutRef.current = setTimeout(() => {
			saveTimeoutRef.current = null;
			void enqueueSave(saveDraft);
		}, 2000);
	}

	async function saveDraft({ quotationId, version }: QuotationSaveTarget) {
		// Con un conflicto pendiente solo se guarda cuando la persona elige.
		if (!hasChangesRef.current || conflictRef.current) return;

		setIsSaving(true);
		try {
			const currentFormData = formDataRef.current;
			const currentItems = itemsRef.current;
			const wasValid = canBeSaved();
			const result = await saveDraftAction({
				quotationId: quotationId ?? undefined,
				version: version ?? undefined,
				trabajoId: currentFormData.trabajo_id || undefined,
				supplierName: currentFormData.supplier_name || undefined,
				project: currentFormData.project || undefined,
				status: currentFormData.status || "draft",
				termsAndConditions: currentFormData.terms_and_conditions || undefined,
				orderDeadline: currentFormData.order_deadline || undefined,
				expectedDelivery: currentFormData.expected_delivery || undefined,
				items: currentItems,
			});

			if (result.success) {
				if (
					formDataRef.current === currentFormData &&
					itemsRef.current === currentItems
				) {
					hasChangesRef.current = false;
				}
				setLastSaved(new Date());
				setDraftError(null);
				draftSavedRef.current = true;
				serverRefusedRef.current = false;
				canStayAtZeroRef.current =
					Boolean(quotationId) &&
					currentFormData.status === "accepted" &&
					isZeroTotal(currentItems);
			} else if (result.conflictVersion && quotationId) {
				updateConflict({ quotationId, version: result.conflictVersion });
				setDraftError(null);
			} else {
				serverRefusedRef.current = wasValid;
				setDraftError(result.error ?? "No se pudo guardar el borrador.");
			}
			return result;
		} catch {
			serverRefusedRef.current = true;
			setDraftError("No se pudo guardar el borrador. Intenta de nuevo.");
		} finally {
			setIsSaving(false);
		}
	}

	function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();

		if (saveTimeoutRef.current) {
			clearTimeout(saveTimeoutRef.current);
			saveTimeoutRef.current = null;
		}

		hasChangesRef.current = false;
		const data = new FormData(event.currentTarget);
		startTransition(() => {
			formAction(data);
		});
	}

	function overwriteWithMine() {
		if (!conflict || !formRef.current?.reportValidity()) return;
		overwriteVersionRef.current = conflict.version;
		formRef.current?.requestSubmit();
	}

	function discardMine() {
		if (!conflict || !window.confirm("¿Descartar tus cambios sin guardar?")) return;
		hasChangesRef.current = false;
		window.location.assign(`/admin/quotations/${conflict.quotationId}/edit`);
	}

	function updateField(field: string, value: string) {
		setFormData((prev) => ({ ...prev, [field]: value }));
		hasChangesRef.current = true;
		scheduleDraftSave();
	}

	useEffect(() => {
		const handleBeforeUnload = (e: BeforeUnloadEvent) => {
			if (hasChangesRef.current) {
				e.preventDefault();
				e.returnValue = "";
				void enqueueSave(saveDraft);
			}
		};

		window.addEventListener("beforeunload", handleBeforeUnload);
		return () => window.removeEventListener("beforeunload", handleBeforeUnload);
	}, [enqueueSave]);

	// `beforeunload` no cubre los enlaces internos. Al salir se guarda lo
	// pendiente; aquí solo se avisa si ese guardado no puede funcionar.
	useEffect(() => {
		const confirmLeave = (event: MouseEvent) => {
			const link = (event.target as Element).closest?.("a[href]");
			if (!link || link.getAttribute("target") === "_blank") return;
			if (event.ctrlKey || event.metaKey || event.shiftKey) return;
			const cannotSave =
				hasChangesRef.current && (serverRefusedRef.current || !canBeSaved());
			if (!conflict && !cannotSave) return;
			if (!window.confirm("Tus últimos cambios no se han guardado. ¿Salir de todos modos?")) {
				event.preventDefault();
				event.stopPropagation();
			} else {
				hasChangesRef.current = false;
			}
		};
		document.addEventListener("click", confirmLeave, true);
		return () => document.removeEventListener("click", confirmLeave, true);
	}, [conflict]);

	// Al salir se guarda lo que esperaba al autoguardado. Después se recarga para
	// que el navegador no reabra los datos previos; se hace al salir porque, si la
	// recarga falla, no se lleva lo que se está escribiendo.
	useEffect(() => {
		return () => {
			if (saveTimeoutRef.current) {
				clearTimeout(saveTimeoutRef.current);
				saveTimeoutRef.current = null;
			}
			void enqueueSave(saveDraft).then(() => {
				if (draftSavedRef.current) router.refresh();
			});
		};
	}, [enqueueSave, router]);

	function handleItemChange(index: number, item: QuotationItem) {
		const updated = [...items];
		updated[index] = item;
		setItems(updated);
		hasChangesRef.current = true;
		scheduleDraftSave();
	}

	function handleItemRemove(index: number) {
		setItems(items.filter((_, i) => i !== index));
		hasChangesRef.current = true;
		scheduleDraftSave();
	}

	function handleAddProduct() {
		setItems([...items, createEmptyItem(items.length)]);
		hasChangesRef.current = true;
		scheduleDraftSave();
	}

	function handleAddSection() {
		setItems([
			...items,
			{
				...createEmptyItem(items.length),
				type: "section",
				product_name: "",
				unit: "",
			},
		]);
		hasChangesRef.current = true;
		scheduleDraftSave();
	}

	function handleAddNote() {
		setItems([
			...items,
			{
				...createEmptyItem(items.length),
				type: "note",
				product_name: "",
				unit: "",
				quantity: 1,
				unit_price: 0,
				amount: 0,
			},
		]);
		hasChangesRef.current = true;
		scheduleDraftSave();
	}

	const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
	const total = subtotal;

	return (
		<>
			<form
				ref={formRef}
				onSubmit={handleSubmit}
				className={`space-y-6 ${conflict ? "pb-72" : ""}`}
			>
				<div className="flex items-center justify-between">
					<div>
						<p className="text-xs font-semibold uppercase tracking-[0.24em] text-[var(--brand-strong)]">
							Solicitud de cotización
						</p>
						<h2 className="mt-2 flex items-center gap-2 text-3xl font-semibold tracking-[-0.05em] text-[var(--brand-deep)] sm:text-4xl">
							<svg
								className="h-8 w-8 text-[var(--brand)]"
								fill="currentColor"
								viewBox="0 0 24 24"
							>
								<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
							</svg>
							{isEditing ? "Editar" : "Nueva cotización"}
						</h2>
						{isSaving || lastSaved || draftError ? (
							<div className="mt-2 space-y-1">
								{isSaving ? (
									<p className="text-xs text-[var(--muted)]">
										Guardando borrador…
									</p>
								) : lastSaved ? (
									<p className="text-xs text-emerald-700">
										Borrador guardado a las{" "}
										{lastSaved.toLocaleTimeString("es-MX")}
									</p>
								) : null}
								{draftError ? (
									<p role="alert" className="text-xs text-rose-700">
										{draftError}
									</p>
								) : null}
							</div>
						) : null}
					</div>
				</div>

				<QuotationHeader
					quotationNumber={initialData.quotation_number}
					status={formData.status}
					orderDeadline={formData.order_deadline}
					project={lockedProject}
					isEditing={isEditing}
					canAccept={hasPositiveTotal(total)}
					wasAcceptedAtZero={wasAcceptedAtZero}
					onFieldChange={updateField}
				/>

				<QuotationTabs activeTab={activeTab} onTabChange={setActiveTab} />

				{activeTab === "products" ? (
					<div
						id="tabpanel-products"
						role="tabpanel"
						aria-labelledby="tab-products"
						tabIndex={0}
					>
						<QuotationTable
							items={items}
							onItemChange={handleItemChange}
							onItemRemove={handleItemRemove}
							onAddProduct={handleAddProduct}
							onAddSection={handleAddSection}
							onAddNote={handleAddNote}
						/>
					</div>
				) : (
					<section
						id="tabpanel-other"
						role="tabpanel"
						aria-labelledby="tab-other"
						tabIndex={0}
						className="rounded-[28px] border border-[var(--border-soft)] bg-white p-6 shadow-sm sm:p-7"
					>
						<div className="space-y-5">
							<div className="space-y-1.5">
								<p className="text-xs font-semibold uppercase tracking-[0.24em] text-[var(--brand-strong)]">
									Proveedor
								</p>
								<h3 className="text-xl font-semibold tracking-[-0.04em] text-[var(--brand-deep)]">
									Datos de origen
								</h3>
								<p className="text-sm text-[var(--muted)]">
									Este dato acompaña la cotización y el PDF final.
								</p>
							</div>

							<div className="space-y-2.5 max-w-xl">
								<label
									htmlFor="supplier_name"
									className="text-sm font-medium text-[var(--brand-deep)]"
								>
									Nombre del proveedor
								</label>
								<input
									id="supplier_name"
									name="supplier_name"
									type="text"
									value={formData.supplier_name}
									onChange={(e) => updateField("supplier_name", e.target.value)}
									required
									placeholder="Nombre del proveedor"
									className="w-full rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-3 text-[var(--foreground)] outline-none transition duration-200 ease-out focus:border-emerald-300"
								/>
								<p className="text-xs text-[var(--muted)]">
									Se guarda junto con la cotización.
								</p>
							</div>
						</div>
					</section>
				)}

				<QuotationFooter
					subtotal={subtotal}
					total={total}
					termsAndConditions={formData.terms_and_conditions}
					onTermsChange={(v) => updateField("terms_and_conditions", v)}
				/>

				<input type="hidden" name="items" value={JSON.stringify(items)} />
				<input
					type="hidden"
					name="quotation_number"
					value={initialData.quotation_number ?? ""}
				/>
				<input type="hidden" name="trabajo_id" value={formData.trabajo_id} />
				<input
					type="hidden"
					name="supplier_name"
					value={formData.supplier_name}
				/>
				<input type="hidden" name="project" value={formData.project} />
				<input type="hidden" name="status" value={formData.status} />
				<input
					type="hidden"
					name="terms_and_conditions"
					value={formData.terms_and_conditions}
				/>
				<input
					type="hidden"
					name="order_deadline"
					value={formData.order_deadline}
				/>
				<input
					type="hidden"
					name="expected_delivery"
					value={formData.expected_delivery}
				/>

				{state.error && !state.conflictVersion ? (
					<p className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
						{state.error}
					</p>
				) : null}

				{state.success && !isPending && !conflict ? (
					<p
						role="status"
						className="rounded-[18px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
					>
						{isEditing
							? "Los cambios se guardaron correctamente."
							: "La cotización se creó correctamente."}
					</p>
				) : null}

				{conflict ? (
					<QuotationConflictNotice
						// Otro cambio posterior se anuncia de nuevo.
						key={conflict.version}
						quotationId={conflict.quotationId}
						disabled={isPending}
						onOverwrite={overwriteWithMine}
						onDiscard={discardMine}
					/>
				) : null}

				<div className="flex justify-end">
					<button
						type="submit"
						disabled={isPending}
						className="rounded-full bg-[var(--brand-action)] px-6 py-3.5 font-medium text-white shadow-[0_18px_35px_rgba(47,179,20,0.22)] transition duration-200 ease-out hover:bg-[var(--brand-strong)] disabled:cursor-not-allowed disabled:opacity-70"
					>
						{isPending
							? "Guardando..."
							: isEditing
								? "Guardar cambios"
								: "Crear cotización"}
					</button>
				</div>
			</form>
		</>
	);
}
