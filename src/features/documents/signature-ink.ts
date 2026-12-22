/**
 * Trazo mínimo, en píxeles del lienzo, para considerar que hay una firma y no
 * un toque accidental.
 */
const MIN_SIGNATURE_STROKE = 40;

type Point = { x: number; y: number };

/**
 * El puntero sigue capturado fuera del recuadro: sin este límite, un trazo que
 * no se ve contaría como firma.
 */
export function clampToCanvas(
	point: Point,
	canvas: { width: number; height: number },
): Point {
	return {
		x: Math.min(Math.max(point.x, 0), canvas.width),
		y: Math.min(Math.max(point.y, 0), canvas.height),
	};
}

export function strokeLength(from: Point, to: Point) {
	return Math.hypot(to.x - from.x, to.y - from.y);
}

export function hasSignatureInk(drawnLength: number) {
	return drawnLength >= MIN_SIGNATURE_STROKE;
}
