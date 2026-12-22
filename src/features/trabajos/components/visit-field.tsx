import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

const labelClassName =
	"flex items-center gap-1 text-sm font-medium text-[var(--brand-deep)]";

type VisitFieldProps = {
	label: string;
	/** `id` del campo nativo. Sin él, la etiqueta nombra al grupo de botones. */
	htmlFor?: string;
	required?: boolean;
	className?: string;
	children: ReactNode;
};

/** Campo de visita con su etiqueta. `min-w-0` evita que se salga de la tarjeta. */
export function VisitField({
	label,
	htmlFor,
	required,
	className,
	children,
}: VisitFieldProps) {
	const labelId = useId();
	const text = (
		<>
			{label}
			{required ? (
				<span aria-hidden="true" className="text-rose-600">
					•
				</span>
			) : null}
		</>
	);

	if (htmlFor) {
		return (
			<div className={cn("min-w-0 space-y-2.5", className)}>
				<label htmlFor={htmlFor} className={labelClassName}>
					{text}
				</label>
				{children}
			</div>
		);
	}

	return (
		<div
			role="group"
			aria-labelledby={labelId}
			className={cn("min-w-0 space-y-2.5", className)}
		>
			<p id={labelId} className={labelClassName}>
				{text}
			</p>
			{children}
		</div>
	);
}
