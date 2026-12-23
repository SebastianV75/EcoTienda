import { createBrowserClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

function readConfig() {
	const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const publishableKey =
		process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
		process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

	if (!url || !publishableKey) {
		throw new Error("Missing Supabase environment variables");
	}

	return { url, publishableKey };
}

export function createSupabaseBrowserClient() {
	const { url, publishableKey } = readConfig();
	return createBrowserClient(url, publishableKey);
}

/** Actúa como la persona conectada, y `signal` detiene de verdad sus peticiones. */
export async function createSupabaseUploadClient(signal: AbortSignal) {
	const { url, publishableKey } = readConfig();
	const { data } = await createSupabaseBrowserClient().auth.getSession();
	const token = data.session?.access_token;
	// Sin sesión se subiría como desconocido y Storage diría que no hay permiso.
	if (!token) throw new Error("No se pudo renovar la sesión.");
	return createClient(url, publishableKey, {
		accessToken: async () => token,
		global: { fetch: (input, init) => fetch(input, { ...init, signal }) },
	});
}
