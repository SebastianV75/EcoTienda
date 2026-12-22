// Runs the real SQL of the repo against a local PostgreSQL server. See
// technician-permissions.db.test.mjs for how to start one; without
// TEST_DATABASE_URL these tests are skipped.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import test, { after, before, describe } from "node:test";

const serverUrl = process.env.TEST_DATABASE_URL;
const root = new URL("../", import.meta.url).pathname;
const database = `ecotienda_company_test_${process.pid}`;
const MIGRATION = "supabase/migrations/20261222100000_restrict_company_data_writes.sql";
const ROLLBACK = "docs/sql/rollback-company-data-write-restrictions.sql";

const id = (n) => `00000000-0000-4000-8000-${n.padStart(12, "0")}`;
const users = {
	admin: { sub: id("1"), role: "admin" },
	administrative: { sub: id("2"), role: "administrative" },
	technician: { sub: id("3"), role: "technician" },
	inactiveAdmin: { sub: id("4"), role: "admin" },
	// The token claims a role the worker does not have.
	roleMismatch: { sub: id("2"), role: "admin" },
	noWorker: { sub: id("9"), role: "admin" },
};
const others = Object.keys(users).filter((user) => user !== "admin");
const supplier = id("b1");

function psql(args, { name = database, input = "" } = {}) {
	const url = new URL(serverUrl);
	assert.ok(
		["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !url.search,
		"TEST_DATABASE_URL must be a local server",
	);
	url.pathname = `/${name}`;
	return new Promise((resolve, reject) => {
		const child = execFile(
			"psql",
			["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-d", url.href, ...args],
			{ cwd: root },
			(error, stdout, stderr) => (error ? reject(Object.assign(error, { stderr })) : resolve(stdout.trim())),
		);
		child.stdin.end(input);
	});
}

/** Runs one statement as that user and undoes it. Returns the affected rows or "denied". */
async function as(user, sql) {
	const { sub, role } = users[user];
	const claims = JSON.stringify({ sub, role: "authenticated", app_metadata: { role } });
	const input = `begin;
select set_config('request.jwt.claims', '${claims}', true) \\g /dev/null
set local role authenticated;
with changed as (${sql} returning 1) select count(*) from changed;
rollback;`;
	try {
		return Number(await psql([], { input }));
	} catch (error) {
		// 42501 is what RLS raises. Anything else is a broken test.
		if (/ERROR:\s+42501/.test(error.stderr ?? "")) return "denied";
		throw error;
	}
}

async function read(user, table) {
	const { sub, role } = users[user];
	const claims = JSON.stringify({ sub, role: "authenticated", app_metadata: { role } });
	return psql([], {
		input: `select set_config('request.jwt.claims', '${claims}', false) \\g /dev/null
set role authenticated;
select * from public.${table} order by id;`,
	});
}

const updateCompany = "update public.company_settings set company_name = 'x'";
const updateSupplier = `update public.suppliers set name = 'x' where id = '${supplier}'`;
const insertSupplier = "insert into public.suppliers(name) values ('x')";
const insertCompany = "insert into public.company_settings(company_name) values ('x')";
const tables = ["company_settings", "suppliers"];

describe("company data and supplier permissions", { skip: !serverUrl && "TEST_DATABASE_URL is not set" }, () => {
	const readBefore = {};

	before(async () => {
		await psql(["-c", `create database ${database}`], { name: "postgres" });
		await psql(["tests/stubs/supabase-base.sql", "docs/sql/create-workers-table.sql", "docs/sql/add-administrative-role-to-workers.sql"].flatMap((file) => ["-f", file]));
		// Only the statements about these two tables: the rest of the file is an older
		// version of the quotation tables.
		const schema = (await readFile(new URL("../docs/quotations-schema.sql", import.meta.url), "utf8"))
			.replace(/--.*$/gm, "")
			.split(";")
			.filter((statement) => /(?:TABLE|INTO|ON)\s+(?:company_settings|suppliers)\b/.test(statement));
		assert.equal(schema.length, 10);
		await psql([], {
			input: `${schema.join(";")};
insert into public.suppliers(id, name) values ('${supplier}', 'Supplier');
insert into auth.users(id) values ('${id("1")}'), ('${id("2")}'), ('${id("3")}'), ('${id("4")}'), ('${id("9")}');
insert into public.workers(full_name, role, auth_user_id, active) values
 ('Admin', 'admin', '${id("1")}', true),
 ('Office', 'administrative', '${id("2")}', true),
 ('Technician', 'technician', '${id("3")}', true),
 ('Inactive', 'admin', '${id("4")}', false);`,
		});
		for (const user of Object.keys(users)) {
			for (const table of tables) readBefore[`${user} ${table}`] = await read(user, table);
		}
		// This is the hole the migration closes.
		assert.equal(await as("technician", updateCompany), 1);
		assert.equal(await as("administrative", insertSupplier), 1);
		// Twice: it must be safe to run again.
		await psql(["-f", MIGRATION, "-f", MIGRATION]);
	});

	after(async () => {
		await psql(["-c", `drop database if exists ${database} with (force)`], { name: "postgres" });
	});

	test("admin edits the company data and the suppliers", async () => {
		assert.equal(await as("admin", updateCompany), 1);
		assert.equal(await as("admin", updateSupplier), 1);
		assert.equal(await as("admin", insertSupplier), 1);
	});

	test("nobody else edits them", async () => {
		for (const user of others) {
			assert.equal(await as(user, updateCompany), 0, user);
			assert.equal(await as(user, updateSupplier), 0, user);
			assert.equal(await as(user, insertSupplier), "denied", user);
			assert.equal(await as(user, insertCompany), "denied", user);
			for (const table of tables) assert.equal(await as(user, `delete from public.${table}`), 0, `${user} ${table}`);
		}
	});

	test("a broader permissive policy added later does not reopen them", async () => {
		await psql([], { input: tables.map((table) => `create policy test_open on public.${table} for all to authenticated using (true) with check (true);`).join("\n") });
		for (const user of others) {
			for (const table of tables) assert.equal(await as(user, `delete from public.${table}`), 0, `${user} ${table}`);
			assert.equal(await as(user, insertCompany), "denied", user);
		}
		assert.equal(await as("admin", `delete from public.suppliers where id = '${supplier}'`), 1);
		await psql([], { input: tables.map((table) => `drop policy test_open on public.${table};`).join("\n") });
	});

	test("every role reads exactly what it read before", async () => {
		assert.match(readBefore["technician company_settings"], /EcoTienda/);
		assert.match(readBefore["administrative suppliers"], /Supplier/);
		for (const user of Object.keys(users)) {
			for (const table of tables) assert.equal(await read(user, table), readBefore[`${user} ${table}`], `${user} ${table}`);
		}
	});

	test("the rollback removes exactly what the migration added", async () => {
		const count = (kind) => psql(["-c", `select count(*) from pg_policies where permissive = '${kind}'`]);
		const permissive = await count("PERMISSIVE");
		assert.equal(await count("RESTRICTIVE"), "6");
		await psql(["-f", ROLLBACK]);
		assert.equal(await count("RESTRICTIVE"), "0");
		assert.equal(await count("PERMISSIVE"), permissive);
		assert.equal(await as("technician", updateCompany), 1);
		await psql(["-f", MIGRATION]);
		assert.equal(await as("technician", updateCompany), 0);
	});
});
