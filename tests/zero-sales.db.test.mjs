// Runs the real SQL of the repo against a local PostgreSQL server. See
// technician-permissions.db.test.mjs for how to start one; without
// TEST_DATABASE_URL these tests are skipped.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import test, { after, before, describe } from "node:test";

const serverUrl = process.env.TEST_DATABASE_URL;
const root = new URL("../", import.meta.url).pathname;
const database = `ecotienda_zero_sales_test_${process.pid}`;
const MIGRATION = "20261222110000_block_zero_sales.sql";
const ROLLBACK = "docs/sql/rollback-block-zero-sales.sql";

const id = (n) => `00000000-0000-4000-8000-${n.padStart(12, "0")}`;
const users = {
	admin: { sub: id("1"), role: "admin" },
	administrative: { sub: id("2"), role: "administrative" },
	technician: { sub: id("3"), role: "technician" },
};
const office = ["admin", "administrative"];

// [stage, quotation subtotal, item amounts, agreed amount or null, closed]
const works = {
	ready: ["venta", 500, [500], 500, false],
	noSale: ["venta", 500, [500], null, false],
	zeroAmount: ["venta", 500, [500], 0, false],
	zeroQuotation: ["venta", 0, [0], 500, false],
	// The items win over the subtotal, as in the app.
	staleSubtotal: ["venta", 500, [0], 500, false],
	noItems: ["venta", 500, [], 500, false],
	noQuotation: ["venta", null, [], null, false],
	closed: ["descargables", 500, [500], 500, true],
	closedAtZero: ["descargables", 0, [], 0, true],
	draft: ["cotizacion", 0, [], null, false],
};
const names = Object.keys(works);
const work = (name) => id(`e${names.indexOf(name)}`);
const quotation = (name) => id(`c${names.indexOf(name)}`);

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

const session = (user) => {
	const { sub, role } = users[user];
	const claims = JSON.stringify({ sub, role: "authenticated", app_metadata: { role } });
	return `select set_config('request.jwt.claims', '${claims}', true) \\g /dev/null
set local role authenticated;`;
};

/**
 * Runs statements as that user, each one as its own request, and undoes them. Returns
 * the rows changed by the last one, or the code it was rejected with.
 */
async function as(user, statements, { end = "rollback" } = {}) {
	const list = [statements].flat();
	const input = `begin;
${session(user)}
${list.map((sql, i) => (i < list.length - 1 ? `${sql};` : `with changed as (${sql} returning 1) select count(*) from changed;`)).join("\n")}
${end};`;
	try {
		return Number(await psql([], { input }));
	} catch (error) {
		const code = /ERROR:\s+(ZS00\d|42501)/.exec(error.stderr ?? "")?.[1];
		// Any other error is a broken test.
		if (!code) throw error;
		return code;
	}
}

const now = "timestamptz '2026-12-22T12:00:00Z'";
const completeSale = (name) => `update public.trabajo_sale_stage set completed_at = ${now} where trabajo_id = '${work(name)}'`;
const setAmount = (name, amount) => `update public.trabajo_sale_stage set agreed_amount = ${amount} where trabajo_id = '${work(name)}'`;
const closeWork = (name) => `update public.trabajos set current_stage = 'descargables', venta_completed_at = ${now} where id = '${work(name)}'`;
const insertSale = (name, amount, completed = now) =>
	`insert into public.trabajo_sale_stage(trabajo_id, quotation_id, confirmed_on, agreed_amount, completed_at) values ('${work(name)}', '${quotation(name)}', current_date, ${amount}, ${completed})`;
const upsertSale = (name, amount) =>
	`${insertSale(name, amount)} on conflict (trabajo_id) do update set agreed_amount = excluded.agreed_amount, completed_at = excluded.completed_at`;
const newClosedWork = (columns, values) =>
	`insert into public.trabajos(intake_name, intake_phone, intake_address_text, ${columns}) values ('a', 'b', 'c', ${values})`;

/** Every way of ending up with a sale closed at $0, and the code that rejects it. */
const zeroCloses = {
	"complete a sale of $0": [completeSale("zeroAmount"), "ZS001"],
	"insert a completed sale of $0": [insertSale("noSale", 0), "ZS001"],
	"insert less than one cent": [insertSale("noSale", 0.004), "ZS001"],
	"insert an amount that is not a number": [insertSale("noSale", "'NaN'"), "ZS001"],
	"upsert a completed sale of $0": [upsertSale("ready", 0), "ZS001"],
	"complete a sale of a $0 quotation": [completeSale("zeroQuotation"), "ZS002"],
	"complete a sale whose items add up to $0": [completeSale("staleSubtotal"), "ZS002"],
	"close the work with a sale of $0": [closeWork("zeroAmount"), "ZS001"],
	"close the work with a $0 quotation": [closeWork("zeroQuotation"), "ZS002"],
	"close the work without a sale": [closeWork("noSale"), "ZS001"],
	"close the work without a quotation": [closeWork("noQuotation"), "ZS001"],
	"only move the work to the next stage": [`update public.trabajos set current_stage = 'descargables' where id = '${work("zeroAmount")}'`, "ZS001"],
	"only date the sale of the work": [`update public.trabajos set venta_completed_at = now() where id = '${work("zeroAmount")}'`, "ZS001"],
	"insert a work in the next stage": [newClosedWork("current_stage", "'descargables'"), "ZS001"],
	"insert a work with its sale dated": [newClosedWork("venta_completed_at", "now()"), "ZS001"],
	"lower a closed sale to $0": [setAmount("closed", 0), "ZS001"],
	"close first and lower it later": [[completeSale("ready"), closeWork("ready"), setAmount("ready", 0)], "ZS001"],
	"replace the sale of a closed work": [
		[`delete from public.trabajo_sale_stage where trabajo_id = '${work("closed")}'`, insertSale("closed", 0, "null")],
		"ZS001",
	],
	"reopen a sale closed at $0 and close it again": [
		[
			`update public.trabajos set current_stage = 'venta', venta_completed_at = null where id = '${work("closedAtZero")}'`,
			`update public.trabajo_sale_stage set completed_at = null where trabajo_id = '${work("closedAtZero")}'`,
			completeSale("closedAtZero"),
		],
		"ZS001",
	],
};

const rows = () =>
	psql(["-c", "select t.*, s.*, q.* from public.trabajos t left join public.trabajo_sale_stage s on s.trabajo_id = t.id left join public.quotations q on q.trabajo_id = t.id order by t.id"]);

describe("sales of $0", { skip: !serverUrl && "TEST_DATABASE_URL is not set" }, () => {
	const holes = {};
	let rowsBefore;

	before(async () => {
		await psql(["-c", `create database ${database}`], { name: "postgres" });
		const docs = (name) => ["-f", `docs/sql/${name}.sql`];
		await psql(["-f", "tests/stubs/supabase-base.sql", ...docs("create-workers-table"), ...docs("create-clients-table"), ...docs("create-agenda-items-table")]);
		// trabajos and quotations reference each other: the first pass creates
		// trabajos and stops where it needs quotations.
		await psql(docs("create-trabajos-tables")).catch(() => {});
		await psql(
			[
				"create-quotations-table",
				"create-trabajos-tables",
				"create-projects-table",
				"create-storage-bucket",
				"add-administrative-role-to-workers",
				"update-administrative-role-policies",
				"add-work-type-to-trabajos",
				"add-assignee-worker-fields-to-agenda",
				"add-split-name-fields-to-trabajo-agenda",
				"add-no-realizada-agenda-state",
				"add-rfc-rpu-to-trabajo-quotation-stage",
			].flatMap(docs),
		);
		const migrations = (await readdir(new URL("../supabase/migrations", import.meta.url)))
			// create-trabajos-tables.sql already has the column that one renames. The
			// company data one needs tables this test does not create.
			.filter((name) => name.endsWith(".sql") && name < MIGRATION && !/link_sales_to_canonical|restrict_company_data/.test(name))
			.sort();
		await psql(migrations.flatMap((name) => ["-f", `supabase/migrations/${name}`]));
		await psql([], {
			input: `insert into auth.users(id) values ('${id("1")}'), ('${id("2")}'), ('${id("3")}');
insert into public.workers(full_name, role, auth_user_id, active) values
 ('Admin', 'admin', '${id("1")}', true), ('Office', 'administrative', '${id("2")}', true), ('Technician', 'technician', '${id("3")}', true);
${names
	.map((name) => {
		const [stage, subtotal, items, amount, closed] = works[name];
		const date = closed ? now : "null";
		return `insert into public.trabajos(id, intake_name, intake_phone, intake_address_text, current_stage, venta_completed_at) values ('${work(name)}', '${name}', '1', 'x', '${stage}', ${date});
${subtotal === null ? "" : `insert into public.quotations(id, quotation_number, trabajo_id, supplier_name, project, subtotal, total) values ('${quotation(name)}', '${name}', '${work(name)}', 'x', 'x', ${subtotal}, ${subtotal});`}
${items.map((item) => `insert into public.quotation_items(quotation_id, product_name, unit, amount) values ('${quotation(name)}', 'Panel', 'pz', ${item});`).join("\n")}
${amount === null ? "" : `${insertSale(name, amount, date)};`}`;
	})
	.join("\n")}`,
		});
		for (const [name, [sql]] of Object.entries(zeroCloses)) holes[name] = await as("administrative", sql);
		rowsBefore = await rows();
		// Twice: it must be safe to run again.
		await psql(["-f", `supabase/migrations/${MIGRATION}`, "-f", `supabase/migrations/${MIGRATION}`]);
	});

	after(async () => {
		await psql(["-c", `drop database if exists ${database} with (force)`], { name: "postgres" });
	});

	test("the migration applies over sales closed at $0 and changes no row", async () => {
		assert.equal(await rows(), rowsBefore);
	});

	for (const [name, [sql, code]] of Object.entries(zeroCloses)) {
		test(`the office cannot ${name}`, async () => {
			assert.equal(holes[name], 1, "without the migration it was possible");
			for (const user of office) assert.equal(await as(user, sql), code, user);
		});
	}

	test("a normal sale closes, in the order the app writes", async () => {
		for (const user of office) {
			assert.equal(await as(user, [completeSale("ready"), closeWork("ready")]), 1);
			assert.equal(await as(user, [insertSale("noSale", 0.01), closeWork("noSale")]), 1);
			assert.equal(await as(user, [upsertSale("zeroAmount", 450), closeWork("zeroAmount")]), 1);
			// Without items the subtotal counts.
			assert.equal(await as(user, [completeSale("noItems"), closeWork("noItems")]), 1);
		}
	});

	test("the app can undo a close", async () => {
		const reopen = `update public.trabajos set current_stage = 'venta', venta_completed_at = null where id = '${work("ready")}'`;
		const close = [completeSale("ready"), closeWork("ready"), reopen];
		assert.equal(await as("administrative", [...close, `update public.trabajo_sale_stage set completed_at = null, agreed_amount = 0 where trabajo_id = '${work("ready")}'`]), 1);
		assert.equal(await as("administrative", [...close, `delete from public.trabajo_sale_stage where trabajo_id = '${work("ready")}'`]), 1);
	});

	test("a sale closed at $0 can still be read and edited", async () => {
		const sale = `where trabajo_id = '${work("closedAtZero")}'`;
		for (const user of office) {
			assert.equal(await psql([], { input: `begin;\n${session(user)}\nselect agreed_amount from public.trabajo_sale_stage ${sale};\nrollback;` }), "0.00");
			for (const sql of [
				`update public.trabajo_sale_stage set notes = 'x', agreed_amount = 0 ${sale}`,
				upsertSale("closedAtZero", 0),
				setAmount("closedAtZero", 300),
				`update public.trabajos set descargables_completed_at = now(), current_stage = 'descargables' where id = '${work("closedAtZero")}'`,
				`update public.trabajos set status = 'archived' where id = '${work("closedAtZero")}'`,
				`update public.quotations set project = 'y' where trabajo_id = '${work("closedAtZero")}'`,
				setAmount("closed", 300),
			]) {
				assert.equal(await as(user, sql), 1, sql);
			}
		}
	});

	test("drafts and open sales at $0 are still saved", async () => {
		const draft = "'draft', null, null, null, '[]'::jsonb";
		for (const user of office) {
			for (const sql of [
				insertSale("noSale", 0, "null"),
				setAmount("ready", 0),
				`update public.quotations set subtotal = 0, total = 0 where trabajo_id = '${work("ready")}'`,
				`insert into public.quotations(quotation_number, supplier_name) values ('NEW', 'x')`,
				`update public.trabajos set current_stage = 'venta', cotizacion_completed_at = now() where id = '${work("draft")}'`,
				[`do $$ begin perform public.save_quotation_draft('${quotation("draft")}', '${work("draft")}', 'draft', 'x', 'x', ${draft}); end $$`, `update public.quotations set project = 'y' where id = '${quotation("draft")}'`],
			]) {
				assert.equal(await as(user, sql), 1, String(sql));
			}
		}
		// The draft created automatically from a visit.
		assert.equal(await as("administrative", `insert into public.quotations(quotation_number, trabajo_id, supplier_name) values ('AUTO', '${work("noQuotation")}', '')`), 1);
	});

	test("technicians are still stopped by their permissions, not by this rule", async () => {
		assert.equal(await as("technician", insertSale("noSale", 0)), "42501");
		for (const sql of [completeSale("zeroAmount"), closeWork("zeroAmount")]) assert.equal(await as("technician", sql), 0);
	});

	test("nobody can call the functions directly", async () => {
		assert.equal(
			await psql(["-c", "select count(*) from pg_proc p, unnest(array['anon', 'authenticated']) r where p.pronamespace = 'app_private'::regnamespace and p.proname ~ 'positive|check_closed' and has_function_privilege(r, p.oid, 'execute')"]),
			"0",
		);
	});

	/** `first` stays uncommitted until `second` is waiting for it. */
	async function race(first, second) {
		const waiting = "exists (select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock')";
		const holder = psql([], {
			input: `begin;
${first};
select pg_advisory_lock(1) \\g /dev/null
do $$ begin
  for i in 1..200 loop
    perform pg_stat_clear_snapshot();
    if ${waiting} then return; end if;
    perform pg_sleep(0.05);
  end loop;
  raise exception 'nobody waited';
end $$;
commit;`,
		});
		const held = "select count(*) from pg_locks where locktype = 'advisory' and granted";
		while ((await psql(["-c", held])) === "0") await new Promise((resolve) => setTimeout(resolve, 20));
		const [result] = await Promise.all([as("administrative", second), holder]);
		return result;
	}
	const reset = () =>
		psql([], {
			input: `update public.trabajos set current_stage = 'venta', venta_completed_at = null where id = '${work("ready")}';
update public.trabajo_sale_stage set completed_at = null, agreed_amount = 500 where trabajo_id = '${work("ready")}';
update public.quotation_items set amount = 500 where quotation_id = '${quotation("ready")}';`,
		});

	test("a change to $0 at the same time as the close does not get through", async () => {
		// The app saves a quotation by locking its row first.
		const saveAtZero = `select 1 from public.quotations where id = '${quotation("ready")}' for update \\g /dev/null
update public.quotation_items set amount = 0 where quotation_id = '${quotation("ready")}'`;
		assert.equal(await race(saveAtZero, completeSale("ready")), "ZS002");
		await reset();
		// The API can also change an item without locking its quotation.
		const itemAtZero = `update public.quotation_items set amount = 0 where quotation_id = '${quotation("ready")}'`;
		assert.equal(await race(itemAtZero, completeSale("ready")), "ZS002");
		await reset();
		assert.equal(await race(setAmount("ready", 0), closeWork("ready")), "ZS001");
		await reset();
		assert.equal(await race(closeWork("ready"), setAmount("ready", 0)), "ZS001");
		await reset();
	});

	test("the rollback removes exactly what the migration added", async () => {
		const objects = () =>
			psql(["-c", "select 'f', proname from pg_proc where pronamespace = 'app_private'::regnamespace union all select 't', tgname from pg_trigger where not tgisinternal order by 1, 2"]);
		const withRule = await objects();
		await psql(["-f", ROLLBACK]);
		const without = (await objects()).split("\n");
		assert.deepEqual(
			withRule.split("\n").filter((name) => !without.includes(name)),
			["f|check_closed_sale_stage", "f|check_closed_trabajo_sale", "f|is_positive_amount", "f|require_positive_sale_quotation", "t|trg_trabajo_sale_stage_block_zero", "t|trg_trabajos_block_zero_sale"],
		);
		assert.equal(await as("administrative", completeSale("zeroAmount")), 1);
		await psql(["-f", `supabase/migrations/${MIGRATION}`]);
		assert.equal(await as("administrative", completeSale("zeroAmount")), "ZS001");
		assert.equal(await objects(), withRule);
	});
});
