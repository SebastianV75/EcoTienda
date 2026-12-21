import assert from "node:assert/strict";
import test from "node:test";

import { createThrottledCallback } from "../src/lib/throttle.ts";

test("a burst runs once and later events are not lost", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	let calls = 0;
	const throttled = createThrottledCallback(() => {
		calls += 1;
	}, 1000);

	for (let i = 0; i < 20; i += 1) throttled.schedule();
	assert.equal(calls, 0);
	t.mock.timers.tick(1000);
	assert.equal(calls, 1);

	throttled.schedule();
	t.mock.timers.tick(1000);
	assert.equal(calls, 2);
});

test("continuous events still run once per interval", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	let calls = 0;
	const throttled = createThrottledCallback(() => {
		calls += 1;
	}, 1000);

	for (let i = 0; i < 30; i += 1) {
		throttled.schedule();
		t.mock.timers.tick(100);
	}
	assert.equal(calls, 3);
});

test("cancel discards the scheduled run", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	let calls = 0;
	const throttled = createThrottledCallback(() => {
		calls += 1;
	}, 1000);

	throttled.schedule();
	throttled.cancel();
	t.mock.timers.tick(5000);
	assert.equal(calls, 0);
});
