// Runs the real claim_contract_signing_request against a local PostgreSQL server. See
// technician-permissions.db.test.mjs for how to start one; without
// TEST_DATABASE_URL these tests are skipped.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import test, { after, before, describe } from "node:test";

const serverUrl = process.env.TEST_DATABASE_URL;
const root = new URL("../", import.meta.url).pathname;
const database = `ecotienda_contract_signing_test_${process.pid}`;

function psql(args, name = database) {
	const url = new URL(serverUrl);
	assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !url.search, "TEST_DATABASE_URL must be a local server");
	url.pathname = `/${name}`;
	return new Promise((resolve, reject) => {
		execFile("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-d", url.href, ...args], { cwd: root }, (error, stdout, stderr) =>
			error ? reject(Object.assign(error, { stderr })) : resolve(stdout.trim()),
		);
	});
}

const work = "00000000-0000-4000-8000-000000000001";
const claimSql = (path) => `select signed_pdf_path from public.claim_contract_signing_request('hash', 'Ana Prueba', now(), 'sha', '${path}')`;
const link = () => psql(["-c", "select status, signed_pdf_path from public.contract_signing_requests"]);
// The route takes this code as "the signature did not get in".
const rejected = (error) => /ERROR:\s+P0001: invalid_or_used_token/.test(error.stderr);

describe("claim_contract_signing_request", { skip: !serverUrl && "TEST_DATABASE_URL is not set" }, () => {
	before(async () => {
		await psql(["-c", `create database ${database}`], "postgres");
		await psql([
			"-f", "tests/stubs/supabase-base.sql",
			"-c", "create table public.trabajos(id uuid primary key)",
			"-c", `insert into public.trabajos values ('${work}')`,
			"-f", "supabase/migrations/20260824100000_add_contract_signing_requests.sql",
		]);
	});
	after(() => psql(["-c", `drop database if exists ${database} with (force)`], "postgres"));

	const createLink = (status, expires) =>
		psql(["-c", "truncate public.contract_signing_requests", "-c", `insert into public.contract_signing_requests(trabajo_id, token_hash, status, expires_at, contract_snapshot_sha256) values ('${work}', 'hash', '${status}', now() + interval '${expires}', 'x')`]);

	test("of two signatures at the same time only one gets in, with its own PDF", async () => {
		await createLink("pending", "1 day");
		// Each one keeps its transaction open for a moment, so that they overlap.
		const claim = (path) => psql(["-c", `begin; ${claimSql(path)}; select pg_sleep(0.3); commit;`]);
		const answers = await Promise.allSettled([claim("first.pdf"), claim("second.pdf")]);
		const winners = answers.flatMap(({ status }, i) => (status === "fulfilled" ? ["first.pdf", "second.pdf"][i] : []));
		assert.equal(winners.length, 1);
		assert.ok(rejected(answers.find(({ status }) => status === "rejected").reason));
		assert.equal(await link(), `signed|${winners[0]}`);
	});

	for (const [name, status, expires] of [["revoked", "revoked", "1 day"], ["expired", "pending", "-1 second"]]) {
		test(`a link that is ${name} is not signed`, async () => {
			await createLink(status, expires);
			await assert.rejects(psql(["-c", claimSql("late.pdf")]), rejected);
			assert.equal(await link(), `${status}|`);
		});
	}
});
