const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
	let value = index;
	for (let bit = 0; bit < 8; bit += 1) {
		value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
	}
	return value;
});

function crc32(bytes: Uint8Array): number {
	let crc = 0xffffffff;
	for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Si el PNG está completo y sin cambios, según la suma de control de cada bloque.
 * Hay que saberlo antes de dárselo a pdf-lib: con uno cortado puede no terminar nunca.
 */
export function isIntactPng(bytes: Uint8Array): boolean {
	if (PNG_SIGNATURE.some((byte, index) => bytes[index] !== byte)) return false;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let offset = PNG_SIGNATURE.length;
	// Cada bloque: largo (4), tipo (4), datos y suma de control (4).
	while (offset + 12 <= bytes.length) {
		const checksumAt = offset + 8 + view.getUint32(offset);
		if (checksumAt + 4 > bytes.length) return false;
		const typeAndData = bytes.subarray(offset + 4, checksumAt);
		if (crc32(typeAndData) !== view.getUint32(checksumAt)) return false;
		if (String.fromCharCode(...typeAndData.subarray(0, 4)) === "IEND") return true;
		offset = checksumAt + 4;
	}
	return false;
}
