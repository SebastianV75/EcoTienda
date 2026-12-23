import { defineConfig, devices } from "@playwright/test";

import { APP, EVIDENCE } from "./base";

// Against the app that `scripts/verify.sh up` left running. One worker: the machine is shared.
export default defineConfig({
	testDir: ".",
	testMatch: "*.spec.ts",
	outputDir: `${EVIDENCE}/failures`,
	workers: 1,
	retries: 0,
	timeout: 120_000,
	expect: { timeout: 10_000 },
	reporter: [["list"]],
	use: {
		...devices["Desktop Chrome"],
		baseURL: APP,
		locale: "es-MX",
		timezoneId: "America/Chihuahua",
		actionTimeout: 10_000,
		navigationTimeout: 15_000,
		trace: "retain-on-failure",
		// The routes of base.ts do not see WebSockets or redirects: with this no other host exists.
		launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"] },
	},
});
