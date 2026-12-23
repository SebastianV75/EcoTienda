// Creates the invented people in the local Supabase. Jobs are created by the walkthrough, in the app.
import { createClient } from "@supabase/supabase-js";

import { PASSWORD, people } from "./people.mjs";

const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("The seed only runs on a local Supabase");

const supabase = createClient(url.href, process.env.SUPABASE_SERVICE_ROLE_KEY, {
	auth: { autoRefreshToken: false, persistSession: false },
});
const check = ({ data, error }) => {
	if (error) throw error;
	return data;
};

for (const { email, name, role } of Object.values(people)) {
	const { user } = check(
		await supabase.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, app_metadata: { role } }),
	);
	check(await supabase.from("workers").insert({ full_name: name, email, role, active: true, auth_user_id: user.id }));
}
check(await supabase.from("suppliers").insert({ name: "Proveedor de Prueba" }));
console.log(`people: ${Object.keys(people).length}`);
