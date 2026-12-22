import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";

// PostCSS llega con el complemento de Tailwind que usa el proyecto.
const require = createRequire(import.meta.resolve("@tailwindcss/postcss"));
const postcss = require("postcss");

const css = postcss.parse(await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8"));

function luminance(hex) {
	const [r, g, b] = [1, 3, 5].map((start) => {
		const value = parseInt(hex.slice(start, start + 2), 16) / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastWithWhite(token) {
	let value;
	css.walkDecls(token, (declaration) => { value = declaration.value; });
	return 1.05 / (luminance(value) + 0.05);
}

test("la regla general de enlaces no anula el color de los botones", () => {
	// Sin capa, una regla gana a cualquier utilidad de Tailwind, como `text-white`.
	const unlayered = [];
	css.walkRules((rule) => {
		const targetsLinks = rule.selectors.some((selector) => /(^|[\s>+~])a(?![\w-])[^\s>+~]*$/.test(selector));
		let parent = rule.parent;
		while (parent && !(parent.type === "atrule" && parent.name === "layer")) parent = parent.parent;
		if (targetsLinks && !parent) rule.walkDecls(/^(color|text-decoration)/, () => unlayered.push(rule.selector));
	});
	assert.deepEqual(unlayered, []);
});

test("los verdes de botones y foco cumplen WCAG AA sobre blanco", () => {
	assert.ok(contrastWithWhite("--brand-action") >= 4.5);
	assert.ok(contrastWithWhite("--brand-strong") >= 4.5);
	let outline = "";
	css.walkRules(/^:where\(a, button.*focus-visible$/, (rule) => rule.walkDecls("outline", (d) => { outline = d.value; }));
	assert.ok(contrastWithWhite(outline.match(/var\((--[\w-]+)\)/)[1]) >= 3);
});
