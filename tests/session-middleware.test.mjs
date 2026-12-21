import assert from "node:assert/strict";
import test from "node:test";

import { NextRequest } from "next/server.js";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";

const { updateSession } = await import("../src/lib/supabase/middleware.ts");

const now = () => Math.floor(Date.now() / 1000);

function jwt(expiresAt) {
	const encode = (value) =>
		Buffer.from(JSON.stringify(value)).toString("base64url");
	return `${encode({ alg: "HS256" })}.${encode({ sub: "u1", exp: expiresAt })}.c2ln`;
}

function session(expiresAt) {
	return {
		access_token: jwt(expiresAt),
		refresh_token: `refresh-${expiresAt}`,
		token_type: "bearer",
		expires_in: 3600,
		expires_at: expiresAt,
		user: { id: "u1", aud: "authenticated" },
	};
}

function requestWith(value) {
	const cookie = `base64-${Buffer.from(JSON.stringify(value)).toString("base64url")}`;
	return new NextRequest("https://app.test/admin", {
		headers: { cookie: `sb-demo-auth-token=${cookie}` },
	});
}

test("a valid session makes no Auth request", async (t) => {
	const fetchMock = t.mock.method(globalThis, "fetch", async () => {
		throw new Error("unexpected request");
	});
	const response = await updateSession(requestWith(session(now() + 3600)));
	assert.equal(fetchMock.mock.callCount(), 0);
	assert.equal(response.cookies.getAll().length, 0);
});

test("an expired session is refreshed and persisted for page and browser", async (t) => {
	const urls = [];
	t.mock.method(globalThis, "fetch", async (url) => {
		urls.push(String(url));
		return Response.json(session(now() + 3600));
	});
	const request = requestWith(session(now() - 60));
	const before = request.cookies.get("sb-demo-auth-token").value;
	const response = await updateSession(request);

	assert.equal(urls.length, 1);
	assert.match(urls[0], /\/auth\/v1\/token\?grant_type=refresh_token/);
	const refreshed = response.cookies.get("sb-demo-auth-token")?.value;
	assert.ok(refreshed && refreshed !== before);
	assert.equal(request.cookies.get("sb-demo-auth-token").value, refreshed);
});
