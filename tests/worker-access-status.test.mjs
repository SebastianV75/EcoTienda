import assert from "node:assert/strict";
import test from "node:test";

import { getAccessStatuses } from "../src/features/workers/access-status.ts";

const page = (users) => ({ data: { users }, error: null });

test("resolves every worker with a single Auth Admin request", async () => {
	let calls = 0;
	const statuses = await getAccessStatuses(["a", "b", "gone"], async () => {
		calls += 1;
		return page([
			{ id: "a", confirmed_at: "2026-01-01T00:00:00Z" },
			{ id: "b" },
			{ id: "unrelated", confirmed_at: "2026-01-01T00:00:00Z" },
		]);
	});

	assert.equal(calls, 1);
	assert.deepEqual(Object.fromEntries(statuses), { a: "linked", b: "pending" });
});

test("does not call Auth when no worker has access", async () => {
	const statuses = await getAccessStatuses([], async () => {
		throw new Error("unexpected call");
	});
	assert.equal(statuses.size, 0);
});

test("reads further pages only while there are unresolved workers", async () => {
	const fullPage = Array.from({ length: 1000 }, (_, i) => ({ id: `u${i}` }));
	const pages = [];
	const statuses = await getAccessStatuses(["u1", "last"], async (params) => {
		pages.push(params.page);
		return page(params.page === 1 ? fullPage : [{ id: "last" }]);
	});
	assert.deepEqual(pages, [1, 2]);
	assert.equal(statuses.get("last"), "pending");
});

test("Auth failures leave the workers unresolved without throwing", async () => {
	const failed = await getAccessStatuses(["a"], async () => ({
		data: { users: [] },
		error: new Error("down"),
	}));
	const rejected = await getAccessStatuses(["a"], async () => {
		throw new Error("network");
	});
	assert.equal(failed.size + rejected.size, 0);
});
