---
name: verify-ecotienda
description: Check that a change in EcoTienda works in the real app, not only in the tests. Use it before opening a PR that touches a screen, a flow, a permission or the SQL, to reproduce a bug report and to confirm a fix, as the technician on a phone and as the office.
---

# Verify EcoTienda

`scripts/verify.sh` starts EcoTienda with its own local Supabase and invented people, and walks it in a real browser. Run it from the root of a worktree without `.env` files: next to one it refuses to build or start, because the app could reach the real Supabase. The browser of the walkthroughs reaches only this machine; requests made from the test itself (`page.request`) are not filtered.

## Steps

```bash
scripts/verify.sh doctor   # what is missing, and the command that fixes it
scripts/verify.sh check    # lint, types and build
scripts/verify.sh test     # all the tests, with a temporary PostgreSQL; or some: test tests/visit-draft.test.mjs
scripts/verify.sh up       # build and start; prints the URL and the accounts
scripts/verify.sh walk     # the main flow, with captures
scripts/verify.sh down     # always, also when something failed
```

1. **Look up the flow you touched** in [flows.md](flows.md): who does it, where, and what must be seen.
2. **Walk it.** If `walk` does not go through your change, write your own walkthrough (below).
3. **Open the captures and look at them.** A walkthrough that passes says that the texts were there, not that the screen looks right. Look for cut or covered text, wrong amounts and leftovers of the previous state.
4. **`down`**, and report what you walked, what you saw and what you did not check.

`up` and `walk` take less than a minute each, but every heavy command may first wait up to 30 for the turn of another project: run them in the background or with a long timeout. The first `up` also downloads the images (about 350 MB).

If the code changes after `up`, `walk` refuses to run: `up` again rebuilds and starts with an empty database.

## Reproduce a report or check a fix

Write the steps as `scripts/verify/scratch-<name>.spec.ts` (git ignores them) and run `scripts/verify.sh walk scratch-<name>`:

```ts
import { capture, expect, test } from "./base";

test("the technician sees no visits", async ({ signIn }) => {
	const page = await signIn("technician", { phone: true }); // or "admin", "office", "otherTechnician"; null: no session
	await page.goto("/technician");
	// The page has a phone and a desktop version of many texts: take the one that shows.
	await expect(page.getByText("Hola, Tomás").filter({ visible: true }).first()).toBeVisible();
	await capture(page, "technician-empty"); // { fullPage: true } for the whole page
});
```

See it fail before the fix, apply the fix, `up`, and see it pass. Then leave a permanent test in `tests/`, or a step in `walk.spec.ts` if it is part of the main flow. The database starts with people and one supplier but no jobs: create them in the app, as `walk.spec.ts` does, or with the `psql` command that `up` prints.

On the phone the header shows only the title; its description is on the desktop.

The test also fails on a browser error, a 5xx answer or a request to another site. A WebSocket to another site is blocked, but does not fail the test.

## Evidence

`~/.cache/agent-scratch/ecotienda-verify-<task>/`, where the task is the branch or `ECOTIENDA_VERIFY_TASK`: `captures/`, `logs/` and `failures/` with the Playwright trace. `walk` without arguments empties `captures/` first. Everything is invented, so captures can go in the PR. `clean` deletes the folder of this task.

## What it does not check

Say so if your change depends on any of these:

- **Google Maps**: there is no key, so the address is typed by hand and there are no suggestions or map.
- **Email**: invitations and password recovery send nothing. The accounts are created confirmed.
- **Realtime**: the local Supabase does not have it. Screens that update by themselves need a reload.
- **Cloudflare**: the app runs with `next start`, not on Workers.
- **Production**: the database comes from the SQL of the repo (`scripts/verify/schema.mjs`). What was changed by hand in the real project is not there; the rules of the `quotations` bucket, for example, are not in the repo.
- A real phone: camera, keyboard and Safari. The phone here is Chromium with the size and touch of one.

## Keep it working

- **A flow changes** (text, step, route): in the same PR, update `flows.md` and its step in `scripts/verify/walk.spec.ts`.
- **The walkthrough and the app disagree**: decide which one is wrong. If the app changed on purpose, fix the walkthrough; if not, it is a regression. Never loosen a check to make it pass.
- **New SQL**: `supabase/migrations/` is picked up alone. A file in `docs/sql/` that a new database needs is added to `scripts/verify/schema.mjs`.
- **A new variable or service**: add it to `app_env` in `scripts/verify.sh`, empty if it could reach the real one.
- **The same mistake happens twice**: make it impossible to repeat with a test, a check in `verify.sh` or a step in `walk.spec.ts`. Only if none fits, write a line here.
- Heavy jobs take turns through `~/.cache/agent-scratch/heavy-build.lock`. "waiting" is normal. `verify.sh` already takes its turn: do not wrap it in another `flock`, and do not delete the lock.
