"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
	clampToCanvas,
	hasSignatureInk,
	strokeLength,
} from "@/features/documents/signature-ink";
import { useVisitDraftValue } from "./visit-draft";

type SignaturePadProps = {
	name: string;
	defaultValue?: string;
};

type Point = { x: number; y: number };

export function SignaturePad({ name, defaultValue = "" }: SignaturePadProps) {
	const [isOpen, setIsOpen] = useState(false);
	const [signature, setSignature] = useState(
		useVisitDraftValue(name, defaultValue),
	);
	const openButtonRef = useRef<HTMLButtonElement>(null);

	function open() {
		// Safari no enfoca los botones al tocarlos, y el foco vuelve aquí al cerrar.
		openButtonRef.current?.focus();
		setIsOpen(true);
	}

	return (
		<div className="space-y-2">
			{signature ? (
				// eslint-disable-next-line @next/next/no-img-element -- imagen local en base64
				<img
					src={signature}
					alt="Firma del cliente"
					className="aspect-[2/1] w-full max-w-sm rounded-[18px] border border-[var(--border-soft)] bg-white"
				/>
			) : null}
			<div className="flex gap-2">
				<button
					ref={openButtonRef}
					type="button"
					onClick={open}
					className="min-h-11 w-full rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-3 text-sm text-[var(--muted)] transition duration-200 hover:border-[var(--brand)] hover:bg-[var(--surface)]"
				>
					{signature ? "Firmar de nuevo" : "✍️ Pulsa para firmar"}
				</button>
				{signature ? (
					<button
						type="button"
						onClick={() => {
							setSignature("");
							openButtonRef.current?.focus();
						}}
						className="min-h-11 rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-3 text-sm text-rose-700 transition duration-200 hover:bg-rose-50"
					>
						Quitar
					</button>
				) : null}
			</div>
			{isOpen
				? createPortal(
						<SignatureDialog
							onCancel={() => setIsOpen(false)}
							onSave={(value) => {
								setSignature(value);
								setIsOpen(false);
							}}
						/>,
						document.body,
					)
				: null}
			<input type="hidden" name={name} value={signature} />
		</div>
	);
}

function SignatureDialog({
	onCancel,
	onSave,
}: {
	onCancel: () => void;
	onSave: (signature: string) => void;
}) {
	const titleId = useId();
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const dialogRef = useRef<HTMLDialogElement>(null);
	// Solo dibuja el primer puntero; la palma o un segundo dedo se ignoran.
	const activePointerRef = useRef<number | null>(null);
	const lastPointRef = useRef<Point | null>(null);
	const drawnLengthRef = useRef(0);
	const [canSave, setCanSave] = useState(false);

	useLayoutEffect(() => {
		const dialog = dialogRef.current;
		const originalOverflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		// Modal nativo: retiene el foco y deja inactivo el formulario de atrás.
		dialog?.showModal();
		return () => {
			document.body.style.overflow = originalOverflow;
			// Al cerrarlo antes de quitarlo, el foco vuelve al botón que lo abrió.
			dialog?.close();
		};
	}, []);

	function getPoint(event: React.PointerEvent<HTMLCanvasElement>): Point {
		const canvas = event.currentTarget;
		const rect = canvas.getBoundingClientRect();
		return clampToCanvas(
			{
				x: ((event.clientX - rect.left) / rect.width) * canvas.width,
				y: ((event.clientY - rect.top) / rect.height) * canvas.height,
			},
			canvas,
		);
	}

	function startDrawing(event: React.PointerEvent<HTMLCanvasElement>) {
		if (activePointerRef.current !== null || event.button !== 0) return;
		activePointerRef.current = event.pointerId;
		event.currentTarget.setPointerCapture(event.pointerId);
		lastPointRef.current = getPoint(event);
	}

	function draw(event: React.PointerEvent<HTMLCanvasElement>) {
		if (event.pointerId !== activePointerRef.current) return;
		const from = lastPointRef.current;
		const context = event.currentTarget.getContext("2d");
		if (!from || !context) return;

		const to = getPoint(event);
		context.strokeStyle = "#000";
		context.lineWidth = 2;
		context.lineCap = "round";
		context.beginPath();
		context.moveTo(from.x, from.y);
		context.lineTo(to.x, to.y);
		context.stroke();
		lastPointRef.current = to;
		drawnLengthRef.current += strokeLength(from, to);
		setCanSave(hasSignatureInk(drawnLengthRef.current));
	}

	function stopDrawing(event: React.PointerEvent<HTMLCanvasElement>) {
		if (event.pointerId !== activePointerRef.current) return;
		activePointerRef.current = null;
		lastPointRef.current = null;
	}

	function clear() {
		const canvas = canvasRef.current;
		canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
		drawnLengthRef.current = 0;
		setCanSave(false);
	}

	function save() {
		if (canSave && canvasRef.current) {
			onSave(canvasRef.current.toDataURL("image/png"));
		}
	}

	return (
		<dialog
			ref={dialogRef}
			className="fixed inset-0 m-0 flex h-full max-h-none w-full max-w-none items-end bg-black/45 p-3 lg:items-center"
			aria-labelledby={titleId}
			onCancel={(event) => {
				event.preventDefault();
				onCancel();
			}}
		>
			<div className="relative mx-auto w-full max-w-[max(17.5rem,calc((100dvh-12rem)*2))] rounded-[24px] bg-white p-4 shadow-[0_-24px_60px_rgba(10,44,21,0.22)] lg:max-w-[min(42rem,calc((100dvh-12rem)*2))]">
				<p
					id={titleId}
					className="mb-2 text-sm font-medium text-[var(--brand-deep)]"
				>
					Dibuja la firma del cliente
				</p>
				<canvas
					ref={canvasRef}
					width={800}
					height={400}
					role="img"
					aria-label="Recuadro para firmar con el dedo, lápiz o mouse"
					onPointerDown={startDrawing}
					onPointerMove={draw}
					onPointerUp={stopDrawing}
					onPointerCancel={stopDrawing}
					className="aspect-[2/1] w-full touch-none rounded-[18px] border border-[var(--muted)] bg-white"
				/>
				<p className="mt-2 text-xs text-[var(--muted)]" aria-live="polite">
					{canSave
						? "Firma lista para guardar."
						: "Firma dentro del recuadro para poder guardar."}
				</p>
				<div className="mt-3 flex gap-2">
					<button
						type="button"
						onClick={onCancel}
						className="min-h-11 flex-1 rounded-full border border-[var(--border-soft)] px-4 py-2 text-sm text-[var(--brand-deep)] transition duration-200 hover:bg-[var(--surface-strong)]"
					>
						Cancelar
					</button>
					<button
						type="button"
						onClick={clear}
						className="min-h-11 flex-1 rounded-full border border-[var(--border-soft)] px-4 py-2 text-sm text-[var(--brand-deep)] transition duration-200 hover:bg-[var(--surface-strong)]"
					>
						Limpiar
					</button>
					<button
						type="button"
						onClick={save}
						disabled={!canSave}
						className="min-h-11 flex-1 rounded-full bg-[var(--brand-action)] px-4 py-2 text-sm text-white transition duration-200 hover:bg-[var(--brand-strong)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						Guardar firma
					</button>
				</div>
			</div>
		</dialog>
	);
}
