import path from "node:path";

import { type Browser, type Locator, type Page, devices, expect, test as suite } from "@playwright/test";

import { PASSWORD, people } from "./people.mjs";

export { expect, people };

const { ECOTIENDA_VERIFY_DIR, ECOTIENDA_VERIFY_PORT, ECOTIENDA_VERIFY_API_PORT } = process.env;
if (!ECOTIENDA_VERIFY_DIR || !ECOTIENDA_VERIFY_PORT || !ECOTIENDA_VERIFY_API_PORT) {
	throw new Error("Run it with `scripts/verify.sh walk`: it sets the ports and the evidence folder.");
}

/** Folder of this verification, outside the repo. */
export const EVIDENCE = ECOTIENDA_VERIFY_DIR;
export const APP = `http://localhost:${ECOTIENDA_VERIFY_PORT}`;
const API = `http://localhost:${ECOTIENDA_VERIFY_API_PORT}`;

type Person = keyof typeof people;
type SignIn = (person: Person | null, options?: { phone?: boolean }) => Promise<Page>;

const phone = { ...devices["Pixel 7"], geolocation: { latitude: 28.6353, longitude: -106.0889 }, permissions: ["geolocation"] };

async function openPage(browser: Browser, onPhone: boolean, problems: string[]) {
	const context = await browser.newContext(onPhone ? phone : {});
	// Only this machine: nothing may reach Google Maps, Supabase or any other site.
	await context.route(
		(url) => ![APP, API].includes(url.origin) && !["data:", "blob:"].includes(url.protocol),
		(route) => {
			problems.push(`request to another site: ${route.request().url()}`);
			return route.abort();
		},
	);
	const page = await context.newPage();
	page.on("pageerror", (error) => problems.push(`error in ${page.url()}: ${error.message}`));
	page.on("response", (response) => {
		// Realtime is not part of the local Supabase.
		if (response.status() >= 500 && !response.url().includes("/realtime/")) problems.push(`${response.status()} ${response.url()}`);
	});
	page.on("requestfailed", (request) => {
		// Leaving a page cancels what it was loading: that is not a failure.
		const reason = request.failure()?.errorText;
		if (reason !== "net::ERR_ABORTED" && !request.url().includes("/realtime/")) problems.push(`${reason} ${request.url()}`);
	});
	return page;
}

export const test = suite.extend<{ signIn: SignIn }>({
	/** Opens a page of its own for that person, or without a session for `null`. */
	signIn: async ({ browser }, provide) => {
		const problems: string[] = [];
		const pages: Page[] = [];
		await provide(async (person, { phone: onPhone = false } = {}) => {
			const page = await openPage(browser, onPhone, problems);
			pages.push(page);
			if (person) {
				await page.goto("/auth/sign-in");
				await page.locator('input[name="email"]').fill(people[person].email);
				await page.locator('input[name="password"]').fill(PASSWORD);
				await page.locator('button[type="submit"]').click();
				await page.waitForURL((url) => !url.pathname.startsWith("/auth/"));
			}
			return page;
		});
		for (const page of pages) await page.context().close();
		expect(problems, "nothing failed in the background").toEqual([]);
	},
});

/** Saves `captures/<name>.png`: what the screen shows, or the whole document with `fullPage`. */
export async function capture(page: Page, name: string, { fullPage = false } = {}) {
	await page.waitForLoadState("networkidle");
	await page.evaluate(() => document.fonts.ready);
	// The entrance animations take less than this.
	await page.waitForTimeout(600);
	await page.screenshot({ path: path.join(EVIDENCE, "captures", `${name}.png`), fullPage });
}

/** Draws a stroke, like a finger or a mouse, on a signature box. */
export async function sign(page: Page, canvas: Locator) {
	await canvas.scrollIntoViewIfNeeded();
	const box = await canvas.boundingBox();
	if (!box) throw new Error("the signature box is not visible");
	const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;
	await page.mouse.move(...at(0.2, 0.6));
	await page.mouse.down();
	for (const [x, y] of [[0.35, 0.25], [0.45, 0.75], [0.6, 0.3], [0.8, 0.65]]) await page.mouse.move(...at(x, y), { steps: 8 });
	await page.mouse.up();
}
