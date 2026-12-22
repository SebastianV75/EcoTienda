import assert from "node:assert/strict";
import test from "node:test";

import { getPageCount, getPageHref, parsePage } from "../src/lib/pagination.ts";

test("only positive whole numbers are valid pages", () => {
	assert.deepEqual(
		["3", ["2", "5"], undefined, "", "0", "-1", "1.5", "abc", "9999999"].map(parsePage),
		[3, 2, 1, 1, 1, 1, 1, 1, 1],
	);
});

test("page links keep the filters and drop the parameter on the first page", () => {
	const params = { q: "casa", stage: ["visita"], page: "4", from: undefined };
	assert.equal(getPageHref("/lista", params, 5), "/lista?q=casa&stage=visita&page=5");
	assert.equal(getPageHref("/lista", params, 1), "/lista?q=casa&stage=visita");
});

test("an empty list still has one page", () => {
	assert.deepEqual([0, 24, 25].map(getPageCount), [1, 1, 2]);
});
