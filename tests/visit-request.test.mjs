import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { VisitRequestDetails } from "../src/features/trabajos/components/visit-request-details.tsx";
import { getVisitRequest } from "../src/features/trabajos/visit-request.ts";

const render = (work) =>
	renderToStaticMarkup(React.createElement(VisitRequestDetails, { request: getVisitRequest(work) }));

test("el técnico ve el trabajo solicitado y la nota de la oficina", () => {
	const html = render({
		work_type: "Minisplit",
		agenda: { work_type: "Paneles", note: " Llevar escalera larga.\nPerro suelto. " },
	});
	assert.match(html, /Minisplit/);
	assert.doesNotMatch(html, /Paneles/);
	assert.match(html, /Llevar escalera larga\.\nPerro suelto\.</);
});

test("sin tipo en el trabajo usa el de la agenda, y sin nota no deja un hueco", () => {
	assert.deepEqual(getVisitRequest({ work_type: " ", agenda: { work_type: "Cambio a 220", note: " " } }), {
		workType: "Cambio a 220",
		note: null,
	});
	const html = render({ agenda: null });
	assert.match(html, /Sin tipo de trabajo registrado/);
	assert.doesNotMatch(html, /Nota de la oficina/);
});
