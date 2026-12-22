/**
 * Trazo mínimo, en píxeles del lienzo, para considerar que hay una firma y no
 * un toque accidental.
 */
const MIN_SIGNATURE_STROKE = 40;

type Point = { x: number; y: number };

export function strokeLength(from: Point, to: Point) {
	return Math.hypot(to.x - from.x, to.y - from.y);
}

export function hasSignatureInk(drawnLength: number) {
	return drawnLength >= MIN_SIGNATURE_STROKE;
}
