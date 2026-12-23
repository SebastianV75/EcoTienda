import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { deflateSync } from "node:zlib";

import { getContractNameProblem } from "../src/features/documents/contract-client-name.ts";
import { saveContractClientNameAction } from "../src/features/documents/contract-client-name-actions.ts";
import { generateContractPdf } from "../src/features/documents/contract-pdf.ts";
import { hashSigningToken } from "../src/features/documents/contract-signing.ts";
import { GET as downloadContract } from "../src/app/api/trabajos/[id]/contrato/route.ts";
import { GET as readSigning, POST as createLink } from "../src/app/api/trabajos/[id]/firma/route.ts";
import { GET as openContract, POST as signContract } from "../src/app/api/firma/[token]/route.ts";
import FirmaPage from "../src/app/firma/[token]/page.tsx";
import { __resetTrabajoFixtures } from "./stubs/trabajos-data.mjs";

const BAD = "Clara 🌞 Muñoz";
const GOOD = "Clara Muñoz Ibáñez";
const SIGNED_PDF = "%PDF-1.7 firmado";

test("solo bloquea lo que se imprimiría como «?»", () => {
	for (const name of [
		GOOD,
		"José Ángel Núñez Güereca",
		"Mun\u0303oz", // «ñ» en dos caracteres
		"Zoë D’Angelo – “Ñandú”",
		"Ana ≥ Luz → Ω", // se convierten en texto
		"Ana\u200B Luz", // invisible, se quita
		"¿Quién? Pérez?", // un «?» escrito de verdad
	])
		assert.equal(getContractNameProblem(name), null, name);

	assert.match(getContractNameProblem(BAD), /tiene «🌞», que no se puede imprimir/);
	assert.match(getContractNameProblem("Ana 👨‍👩‍👧 Łucja 👨‍👩‍👧"), /tiene «👨‍👩‍👧», «Ł», que/);
	assert.match(getContractNameProblem("Ana\u0007"), /un carácter invisible/);
});

test("el PDF del contrato no se genera con un nombre que pierde un carácter", async () => {
	const data = { agreedAmount: 45000, confirmedOn: "2026-08-05" };
	await assert.rejects(generateContractPdf({ ...data, clientName: BAD }), /«🌞»/);
	assert.ok((await generateContractPdf({ ...data, clientName: GOOD })).length > 0);
});

/** Base simulada con una venta confirmada y los enlaces de firma que se indiquen. */
function useDatabase({ name = BAD, links = [] } = {}) {
	const calls = { inserted: [], updated: [], uploads: 0, claims: 0, overrides: null };
	const rows = {
		trabajos: () => ({ status: "active", venta_completed_at: "2026-08-05", current_stage: "venta" }),
		trabajo_sale_stage: () => ({ agreed_amount: 45000, completed_at: "2026-08-05" }),
		quotations: () => ({ subtotal: 45000, items: [{ amount: 45000 }] }),
		contract_signing_requests: (filters) =>
			links.find((link) => Object.entries(filters).every(([key, value]) => key === "trabajo_id" || link[key] === value)) ?? null,
	};
	const client = {
		from(table) {
			const filters = {};
			const query = {
				select: () => query,
				order: () => query,
				limit: () => query,
				eq(key, value) {
					filters[key] = value;
					return query;
				},
				maybeSingle: async () => ({ data: rows[table](filters), error: null }),
				insert: async (row) => (calls.inserted.push(row), { error: null }),
				upsert: async (values) => ((calls.overrides = values), { error: null }),
				update(values) {
					calls.updated.push(values);
					return query;
				},
				then: (resolve) => resolve({ data: null, error: null }),
			};
			return query;
		},
		storage: {
			from: () => ({
				download: async () => ({ data: new Blob([SIGNED_PDF]), error: null }),
				upload: async () => (calls.uploads++, { error: null }),
			}),
		},
		rpc: async () => (calls.claims++, { error: null }),
	};
	globalThis.__ecotiendaSupabase = client;
	globalThis.__ecotiendaSupabaseAdmin = client;
	__resetTrabajoFixtures();
	globalThis.__ecotiendaTrabajosData.trabajosById.set("t1", {
		id: "t1",
		intake_name: name,
		agenda: null,
		visita: null,
		cotizacion: null,
		venta: { agreed_amount: 45000, confirmed_on: "2026-08-05" },
		document_overrides: [],
	});
	return calls;
}

const link = (clientName, status = "pending") => ({
	id: `link-${status}`,
	token_hash: hashSigningToken("token"),
	trabajo_id: "t1",
	status,
	expires_at: "2999-01-01T00:00:00Z",
	contract_snapshot: { clientName, agreedAmount: 45000, confirmedOn: "2026-08-05" },
	signer_name: status === "signed" ? clientName : null,
	signed_at: status === "signed" ? "2026-08-06T12:00:00Z" : null,
	signed_pdf_path: status === "signed" ? "t1/signed.pdf" : null,
});

const work = { params: Promise.resolve({ id: "t1" }) };
const guest = { params: Promise.resolve({ token: "token" }) };
const request = (path = "") => new Request(`https://example.test/api/trabajos/t1/firma${path}`);

function signaturePng() {
	const chunk = (type, data) => {
		const out = Buffer.alloc(12 + data.length);
		out.writeUInt32BE(data.length, 0);
		out.write(type, 4);
		data.copy(out, 8);
		return out;
	};
	const header = Buffer.from([0, 0, 0, 3, 0, 0, 0, 3, 8, 6, 0, 0, 0]);
	const row = Buffer.from([0, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
	const png = Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(Buffer.concat([row, row, row]))),
		chunk("IEND", Buffer.alloc(0)),
	]);
	return `data:image/png;base64,${png.toString("base64")}`;
}
const sign = (signerName) =>
	signContract(
		new Request("https://example.test/api/firma/token", {
			method: "POST",
			body: JSON.stringify({ signerName, consent: true, signature: signaturePng() }),
		}),
		guest,
	);

/** El texto de una página, sin montarla. */
function textOf(node) {
	if (Array.isArray(node)) return node.map(textOf).join(" ");
	if (node === null || typeof node !== "object") return String(node ?? "");
	return Object.values(node.props ?? {}).map(textOf).join(" ");
}

beforeEach(() => useDatabase());

test("la descarga regresa a la oficina al trabajo, que dice qué corregir", async () => {
	const blocked = await downloadContract(request(), work);
	assert.equal(blocked.status, 303);
	assert.equal(blocked.headers.get("Location"), "/admin/trabajos/t1?contrato=nombre#contrato");

	useDatabase({ name: GOOD });
	const allowed = await downloadContract(request(), work);
	assert.equal(allowed.status, 200);
	assert.equal(allowed.headers.get("Content-Type"), "application/pdf");
});

test("no se crea un enlace de firma con ese nombre, ni se toca el que había", async () => {
	const calls = useDatabase({ links: [link(BAD)] });
	const response = await createLink(request(), work);
	assert.equal(response.status, 422);
	assert.match((await response.json()).error, /nombre del cliente tiene «🌞»/);
	assert.deepEqual([calls.inserted, calls.updated], [[], []]);
});

test("con el nombre corregido, un enlace nuevo reemplaza al que lo tenía mal", async () => {
	const calls = useDatabase({ name: GOOD, links: [link(BAD)] });
	assert.equal((await (await readSigning(request(), work)).json()).request.status, "unprintable");
	const response = await createLink(request(), work);
	assert.equal(response.status, 200);
	assert.equal(calls.updated[0].status, "revoked");
	assert.equal(calls.inserted[0].contract_snapshot.clientName, GOOD);

	const active = useDatabase({ name: GOOD, links: [link(GOOD)] });
	assert.equal((await createLink(request(), work)).status, 409, "uno que sirve se conserva");
	assert.deepEqual(active.updated, []);
});

test("con un enlace ya creado el cliente no ve ni firma el contrato, y sabe a quién acudir", async () => {
	const calls = useDatabase({ links: [link(BAD)] });
	const opened = await openContract(request(), guest);
	assert.equal(opened.status, 303);
	assert.equal(opened.headers.get("Location"), "/firma/token");

	const page = textOf(await FirmaPage(guest));
	assert.match(page, /Comunícate con la persona de EcoTienda/);
	assert.doesNotMatch(page, /🌞|carácter|imprimir/);

	const signed = await sign(BAD);
	assert.equal(signed.status, 409);
	const { error } = await signed.json();
	assert.match(error, /Comunícate con la persona de EcoTienda/);
	assert.doesNotMatch(error, /🌞|carácter|imprimir/);
	assert.deepEqual([calls.uploads, calls.claims], [0, 0]);
});

test("un nombre con acentos y ñ se firma", async () => {
	const calls = useDatabase({ name: GOOD, links: [link(GOOD)] });
	assert.equal((await openContract(request(), guest)).status, 200);
	assert.equal((await sign(GOOD)).status, 200);
	assert.deepEqual([calls.uploads, calls.claims], [1, 1]);
});

test("un contrato ya firmado con ese nombre se abre y se descarga igual", async () => {
	useDatabase({ links: [link(BAD, "signed")] });
	for (const response of [await openContract(request(), guest), await readSigning(request("?download=1"), work)]) {
		assert.equal(response.status, 200);
		assert.equal(await response.text(), SIGNED_PDF);
	}
	const { signed } = await (await readSigning(request(), work)).json();
	assert.equal(signed.signerName, BAD);
	assert.equal(signed.outdated, false);
	assert.equal((await FirmaPage(guest)).props.children[1].props.signed, true);
	assert.match((await (await createLink(request(), work)).json()).error, /ya está firmado/);
});

test("corregir el nombre no pide los demás datos y no acepta otro que se pierda", async () => {
	const save = (full_name) => {
		const form = new FormData();
		form.set("trabajo_id", "t1");
		form.set("full_name", full_name);
		return saveContractClientNameAction({ error: null }, form);
	};
	const calls = useDatabase();
	assert.match((await save("Clara 🌵 Muñoz")).error, /«🌵»/);
	assert.match((await save("  ")).error, /nombre completo/);
	assert.equal(calls.overrides, null);

	assert.equal((await save(` ${GOOD} `)).error, null);
	assert.ok(calls.overrides.some((row) => row.template_key === "carta-poder"));
	for (const row of calls.overrides) assert.deepEqual([row.field_key, row.field_value], ["full_name", GOOD]);
});
