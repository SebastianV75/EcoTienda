import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

import { getSupabaseEnv, hasSupabaseEnv } from "@/lib/env";

export async function updateSession(request: NextRequest) {
	if (!hasSupabaseEnv()) {
		return NextResponse.next({ request });
	}

	const { url, publishableKey } = getSupabaseEnv();
	let response = NextResponse.next({
		request: {
			headers: request.headers,
		},
	});

	const supabase = createServerClient(url, publishableKey, {
		cookies: {
			getAll() {
				return request.cookies.getAll();
			},
			setAll(cookiesToSet) {
				cookiesToSet.forEach(({ name, value }) =>
					request.cookies.set(name, value),
				);
				response = NextResponse.next({ request });
				cookiesToSet.forEach(({ name, value, options }) => {
					response.cookies.set(name, value, options);
				});
			},
		},
	});

	// Only refreshes expired tokens and persists the cookies. No authorization is
	// decided here: every page and action validates the user against Supabase Auth
	// through getCurrentUser(), so calling getUser() too would duplicate that request.
	await supabase.auth.getSession();

	return response;
}
