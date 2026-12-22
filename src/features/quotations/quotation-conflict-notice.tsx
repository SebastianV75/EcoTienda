import { createPortal } from "react-dom";

type QuotationConflictNoticeProps = {
	quotationId: string;
	disabled: boolean;
	onOverwrite: () => void;
	onDiscard: () => void;
};

export function QuotationConflictNotice({
	quotationId,
	disabled,
	onOverwrite,
	onDiscard,
}: QuotationConflictNoticeProps) {
	// Fuera del formulario: sus contenedores recortan los elementos fijos, y el
	// aviso debe verse en cualquier punto de la página.
	return createPortal(
		<section
			role="alert"
			className="fixed inset-x-4 bottom-24 z-40 max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-[22px] border border-amber-300 bg-amber-50 px-4 py-4 text-sm text-amber-900 shadow-lg lg:bottom-6 lg:left-auto lg:right-6 lg:max-w-lg"
		>
			<p className="font-semibold">Esta cotización cambió desde que la abriste</p>
			<p className="mt-1">
				Tus últimos cambios siguen en esta pantalla, pero no se han guardado para
				no borrar lo que ya está en ella. Compara con la versión actual y elige cuál
				conservar.
			</p>
			<div className="mt-3 flex flex-wrap gap-2">
				<a
					href={`/admin/quotations/${quotationId}`}
					target="_blank"
					rel="noreferrer"
					className="ui-secondary-action"
				>
					Ver versión actual
					<span className="sr-only"> (se abre en otra pestaña)</span>
				</a>
				<button
					type="button"
					disabled={disabled}
					onClick={onOverwrite}
					className="ui-secondary-action disabled:cursor-not-allowed disabled:opacity-70"
				>
					Reemplazar con la mía
				</button>
				<button
					type="button"
					disabled={disabled}
					onClick={onDiscard}
					className="ui-secondary-action disabled:cursor-not-allowed disabled:opacity-70"
				>
					Descartar la mía
				</button>
			</div>
		</section>,
		document.body,
	);
}
