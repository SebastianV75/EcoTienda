import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AgendaCalendar } from "../src/features/agenda/agenda-calendar.tsx";

test("el calendario móvil no recorta semanas en pantallas bajas ni tabletas", () => {
	const html = renderToStaticMarkup(
		createElement(AgendaCalendar, {
			year: 2026,
			month: 12,
			items: [],
			selectedItemId: null,
			selectedDate: null,
			onSelectItem() {},
			onSelectDate() {},
		}),
	);
	// La cuadrícula móvil es el contenedor directo del primer día.
	const [, gridClass] = html.match(/<div class="([^"]*)"><button/);
	assert.match(gridClass, /grid-cols-7/);
	assert.doesNotMatch(gridClass, /max-h-|overflow-hidden|(^|\s)h-/);
	assert.equal(html.match(/<button/g).length % 7, 0);
});
