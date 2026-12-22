// Runs the real SQL of the repo against a local PostgreSQL server:
//   docker run -d --rm -e POSTGRES_PASSWORD=x -p 127.0.0.1:54997:5432 postgres:16-alpine
//   TEST_DATABASE_URL=postgresql://postgres:x@127.0.0.1:54997/postgres pnpm test
// It creates its own database and drops it at the end. Without the variable the
// tests are skipped, and a server that is not local is refused.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import test, { after, before, describe } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const serverUrl = process.env.TEST_DATABASE_URL;
const root = new URL("../", import.meta.url).pathname;
const database = `ecotienda_test_${process.pid}`;
const MIGRATION = "20261222090000_restrict_technician_writes.sql";

const id = (n) => `00000000-0000-4000-8000-${n.padStart(12, "0")}`;
const users = {
	admin: { sub: id("1"), role: "admin" },
	administrative: { sub: id("2"), role: "administrative" },
	assigned: { sub: id("3"), role: "technician" },
	unassigned: { sub: id("4"), role: "technician" },
	inactive: { sub: id("5"), role: "technician" },
	// The account exists but its token does not carry the worker's role.
	roleMismatch: { sub: id("3"), role: "admin" },
};
const visit = id("e1"); // assigned, waiting for the visit
const done = id("e2"); // assigned, visit saved, no quotation yet
const archived = id("e3"); // assigned, archived
const legacy = id("e4"); // only the technician's name, no worker id
const quoted = id("e5"); // assigned, the office already saved its quotation
const sold = id("e6"); // assigned, already in sale, no quotation
const quotation = id("c1");
const item = id("d1");

function connectionTo(name) {
	const url = new URL(serverUrl);
	assert.ok(
		["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !url.search,
		"TEST_DATABASE_URL must be a local server",
	);
	url.pathname = `/${name}`;
	return url.href;
}

async function psql(args, name = database) {
	const { stdout } = await run(
		"psql",
		["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", connectionTo(name), ...args],
		{ cwd: root, maxBuffer: 1 << 24 },
	);
	return stdout.trim();
}

/** Runs one statement as that user and undoes it. Returns the affected rows or "denied". */
async function as(user, sql, { setup = "" } = {}) {
	const { sub, role } = users[user];
	const claims = JSON.stringify({ sub, role: "authenticated", app_metadata: { role } });
	const statement = /returning/i.test(sql) ? sql : `${sql} returning 1`;
	const script = `begin;
${setup};
select set_config('request.jwt.claims', '${claims}', true) \\g /dev/null
set local role authenticated;
with changed as (${statement}) select count(*) from changed;
rollback;`;
	try {
		const output = await new Promise((resolve, reject) => {
			const child = execFile(
				"psql",
				["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-d", connectionTo(database)],
				(error, stdout, stderr) =>
					error ? reject(Object.assign(error, { stderr })) : resolve(stdout.trim()),
			);
			child.stdin.end(script);
		});
		return Number(output);
	} catch (error) {
		// 42501 is what RLS and the functions raise. Anything else is a broken test.
		if (/ERROR:\s+42501/.test(error.stderr ?? "")) return "denied";
		throw error;
	}
}

/** RLS hides the row on update/delete (0 rows) and raises on insert. */
const blocked = (result) => result === 0 || result === "denied";

const newQuotation = (work, extra = {}) => {
	const row = {
		quotation_number: "'TEST-1'",
		trabajo_id: work ? `'${work}'` : "null",
		supplier_name: "''",
		status: "'draft'",
		...extra,
	};
	return `insert into public.quotations(${Object.keys(row)}) values (${Object.values(row)})`;
};
const file = (path, bucket = "visita-images") =>
	`insert into storage.objects(bucket_id, name) values ('${bucket}', '${path}')`;

describe("technician write permissions", { skip: !serverUrl && "TEST_DATABASE_URL is not set" }, () => {
	before(async () => {
		await psql(["-c", `create database ${database}`], "postgres");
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
			// create-trabajos-tables.sql already has the column that one renames.
			.filter((name) => name.endsWith(".sql") && name <= MIGRATION && !name.includes("link_sales_to_canonical"))
			.sort();
		assert.equal(migrations.at(-1), MIGRATION);
		// Twice at the end: it must be safe to run again.
		await psql([...migrations, MIGRATION].flatMap((name) => ["-f", `supabase/migrations/${name}`]));

		const works = [
			[visit, "agenda", "open", id("a3")],
			[done, "cotizacion", "open", id("a3")],
			[archived, "agenda", "archived", id("a3")],
			[legacy, "agenda", "open", null],
			[quoted, "cotizacion", "open", id("a3")],
			[sold, "venta", "open", id("a3")],
		];
		await psql([
			"-c",
			`insert into auth.users(id) values ('${id("1")}'), ('${id("2")}'), ('${id("3")}'), ('${id("4")}'), ('${id("5")}');
insert into public.workers(id, full_name, role, auth_user_id, active) values
 ('${id("a1")}', 'Admin', 'admin', '${id("1")}', true),
 ('${id("a2")}', 'Office', 'administrative', '${id("2")}', true),
 ('${id("a3")}', 'Assigned', 'technician', '${id("3")}', true),
 ('${id("a4")}', 'Unassigned', 'technician', '${id("4")}', true),
 ('${id("a5")}', 'Inactive', 'technician', '${id("5")}', false);
${works
	.map(
		([work, stage, status, worker]) => `
insert into public.trabajos(id, intake_name, intake_phone, intake_address_text, current_stage, status, work_type, visita_completed_at)
 values ('${work}', 'Client', '6140000000', 'Street 1', '${stage}', '${status}', 'paneles_solares', ${stage === "agenda" ? "null" : "now()"});
insert into public.trabajo_agenda_stage(trabajo_id, appointment_at, assignee_worker_id, assignee_name, contact_name, contact_phone, address_text, note, work_type, latitude, longitude)
 values ('${work}', now(), ${worker ? `'${worker}'` : "null"}, 'Assigned', 'Client', '6140000000', 'Street 1', 'Note', 'paneles_solares', 28.6, -106.1);
insert into public.trabajo_visita_stage(trabajo_id, execution_date, contact_name, contact_phone, confirmed_address, interest_package, quotation_type)
 values ('${work}', current_date, 'Client', '6140000000', 'Street 1', 'x', 'x');`,
	)
	.join("")}
insert into public.quotations(id, quotation_number, trabajo_id, supplier_name, status) values ('${quotation}', 'TEST-0', '${quoted}', 'Supplier', 'draft');
insert into public.quotation_items(id, quotation_id, product_name, quantity, unit) values ('${item}', '${quotation}', 'Panel', 1, 'pz');
insert into public.agenda_items(id, fecha, titulo, tipo) values ('${visit}', current_date, 'Visit', 'visita_tecnica');
insert into storage.objects(bucket_id, name) values ('visita-images', '${visit}/photo.jpg');`,
		]);
	});

	after(async () => {
		await psql(["-c", `drop database if exists ${database} with (force)`], "postgres");
	});

	const tables = [
		["trabajos", "id", "intake_name = intake_name"],
		["trabajo_agenda_stage", "trabajo_id", "note = note"],
		["trabajo_visita_stage", "trabajo_id", "notes = notes"],
		["agenda_items", "id", "id = id"],
	];
	const inserts = {
		trabajos: "(intake_name, intake_phone, intake_address_text) values ('a', 'b', 'c')",
		trabajo_quotation_stage: `(trabajo_id, scope_summary, amount, outcome, quotation_type) values ('${visit}', 'a', 1, 'b', 'c')`,
		trabajo_sale_stage: `(trabajo_id, quotation_id, confirmed_on, agreed_amount) values ('${quoted}', '${quotation}', current_date, 1)`,
		trabajo_media_assets: `(trabajo_id, stage, kind, storage_path, mime_type, size_bytes) values ('${visit}', 'visita', 'house', 'a', 'b', 1)`,
		trabajo_document_overrides: `(trabajo_id, template_key, export_instance_key, field_key, field_value) values ('${visit}', 'a', 'b', 'c', '1')`,
		agenda_items: "(fecha, titulo, tipo) values (current_date, 'a', 'cita')",
	};
	const technicians = ["assigned", "unassigned", "inactive", "roleMismatch"];

	test("office roles keep editing every work table", async () => {
		for (const user of ["admin", "administrative"]) {
			for (const [table, key, set] of tables) {
				assert.equal(await as(user, `update public.${table} set ${set} where ${key} = '${visit}'`), 1, `${user} ${table}`);
			}
			for (const [table, row] of Object.entries(inserts)) {
				assert.equal(await as(user, `insert into public.${table}${row}`), 1, `${user} ${table}`);
			}
			assert.equal(await as(user, newQuotation(visit, { supplier_name: "'Supplier'" })), 1);
			assert.equal(await as(user, newQuotation(null, { supplier_name: "'Supplier'", status: "'sent'" })), 1);
			assert.equal(await as(user, `update public.quotations set status = 'accepted' where id = '${quotation}'`), 1);
			assert.equal(await as(user, `update public.quotation_items set quantity = 2 where id = '${item}'`), 1);
			assert.equal(await as(user, `insert into public.quotation_items(quotation_id, product_name, unit) values ('${quotation}', 'b', 'pz')`), 1);
			assert.equal(await as(user, `delete from public.quotation_items where id = '${item}'`), 1);
			assert.equal(await as(user, `delete from public.quotations where id = '${quotation}'`), 1);
			assert.equal(await as(user, file(`${archived}/a.jpg`)), 1);
			assert.equal(await as(user, "delete from storage.objects where bucket_id = 'visita-images'"), 1);
		}
	});

	test("no technician writes the work tables directly, not even on their own work", async () => {
		for (const user of technicians) {
			for (const [table, key, set] of tables) {
				for (const work of [visit, done]) {
					assert.ok(blocked(await as(user, `update public.${table} set ${set} where ${key} = '${work}'`)), `${user} update ${table}`);
				}
				assert.ok(blocked(await as(user, `delete from public.${table} where ${key} = '${visit}'`)), `${user} delete ${table}`);
			}
			for (const [table, row] of Object.entries(inserts)) {
				assert.equal(await as(user, `insert into public.${table}${row}`), "denied", `${user} insert ${table}`);
			}
		}
	});

	test("every work table has the three office-only restrictive policies", async () => {
		const rows = await psql([
			"-c",
			`select tablename || ':' || count(*) from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE' group by tablename order by tablename`,
		]);
		assert.deepEqual(rows.split("\n").sort(), [
			"agenda_items:3",
			"quotation_items:3",
			"quotations:3",
			"trabajo_agenda_stage:3",
			"trabajo_document_overrides:3",
			"trabajo_media_assets:3",
			"trabajo_quotation_stage:3",
			"trabajo_sale_stage:3",
			"trabajo_visita_stage:3",
			"trabajos:3",
		]);
	});

	test("a technician cannot take over a work by assigning it to themself", async () => {
		const take = (work) => `update public.trabajo_agenda_stage set assignee_worker_id = '${id("a4")}' where trabajo_id = '${work}'`;
		assert.equal(await as("unassigned", take(visit)), 0);
		assert.equal(await as("unassigned", take(legacy)), 0);
		assert.equal(await as("admin", take(visit)), 1);
	});

	test("only the assigned technician completes the visit through the function", async () => {
		const complete = (work) => `select public.complete_technical_visit('${work}', '{"execution_date":"2026-01-01","contact_name":"a","contact_phone":"b","confirmed_address":"c","interest_package":"d","quotation_type":"e"}') as returning_value`;
		assert.equal(await as("assigned", complete(visit)), 1);
		assert.equal(await as("admin", complete(visit)), 1);
		for (const user of ["unassigned", "inactive"]) assert.equal(await as(user, complete(visit)), "denied", user);
		assert.equal(await as("assigned", complete(legacy)), "denied");
	});

	test("the assigned technician creates the draft of their finished visit", async () => {
		assert.equal(await as("assigned", newQuotation(done)), 1);
		for (const user of ["unassigned", "inactive", "roleMismatch"]) {
			assert.equal(await as(user, newQuotation(done)), "denied", user);
		}
		for (const [why, sql] of [
			["visit not saved", newQuotation(visit)],
			["archived", newQuotation(archived)],
			["not assigned by id", newQuotation(legacy)],
			["already sold", newQuotation(sold)],
			["no work", newQuotation(null)],
			["confirmed", newQuotation(done, { status: "'accepted'" })],
			["sent", newQuotation(done, { status: "'sent'" })],
			["with supplier", newQuotation(done, { supplier_name: "'X'" })],
			["with a file link", newQuotation(done, { pdf_url: "'https://example.test'" })],
		]) {
			assert.equal(await as("assigned", sql), "denied", why);
		}
	});

	test("the draft is filled once and then only the office edits it", async () => {
		const draft = id("c2");
		const setup = newQuotation(done, { id: `'${draft}'` });
		const items = `insert into public.quotation_items(quotation_id, product_name, unit) values ('${draft}', 'a', 'pz'), ('${draft}', 'b', 'pz')`;
		assert.equal(await as("assigned", items, { setup }), 2);
		assert.equal(await as("unassigned", items, { setup }), "denied");
		assert.equal(await as("assigned", items, { setup: `${setup}; ${items}` }), "denied");
		// Withdrawing it when its products could not be saved.
		const remove = `delete from public.quotations where id = '${draft}'`;
		assert.equal(await as("assigned", remove, { setup }), 1);
		assert.equal(await as("unassigned", remove, { setup }), 0);
		assert.equal(await as("assigned", remove, { setup: `${setup}; ${items}` }), 0);
		assert.equal(await as("assigned", `update public.quotations set status = 'accepted' where id = '${draft}'`, { setup }), 0);
	});

	test("withdrawing a draft does not delete it if the office is saving it", async () => {
		const draft = id("c3");
		const claims = (user) =>
			`select set_config('request.jwt.claims', '${JSON.stringify({ sub: users[user].sub, app_metadata: { role: users[user].role } })}', false) \\g /dev/null
set role authenticated;`;
		await psql(["-c", newQuotation(done, { id: `'${draft}'` })]);
		const session = (script) =>
			new Promise((resolve, reject) => {
				const child = execFile("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", connectionTo(database)], (error, stdout) =>
					error ? reject(error) : resolve(stdout.trim()),
				);
				child.stdin.end(script);
			});
		const office = session(`${claims("admin")}
begin;
select public.save_quotation_draft('${draft}', '${done}', null, 'Supplier', 'Client', 'accepted', null, null, null, '[{"product_name":"a","quantity":1,"unit_price":5}]') \\g /dev/null
select pg_sleep(1.5) \\g /dev/null
commit;`);
		// Wait until the office holds the row.
		for (let i = 0; i < 100; i++) {
			if ((await psql(["-c", "select count(*) from pg_stat_activity where datname = current_database() and query like '%pg_sleep(1.5)%' and pid <> pg_backend_pid()"])) !== "0") break;
		}
		const deleted = await session(`${claims("assigned")}
with changed as (delete from public.quotations where id = '${draft}' returning 1) select count(*) from changed;`);
		await office;
		assert.equal(deleted, "0");
		assert.equal(await psql(["-c", `select status from public.quotations where id = '${draft}'`]), "accepted");
		await psql(["-c", `delete from public.quotations where id = '${draft}'`]);
	});

	test("a technician cannot touch a quotation of the office", async () => {
		for (const user of technicians) {
			for (const sql of [
				`update public.quotations set total = 1 where id = '${quotation}'`,
				`delete from public.quotations where id = '${quotation}'`,
				`update public.quotation_items set unit_price = 1 where id = '${item}'`,
				`delete from public.quotation_items where id = '${item}'`,
				`insert into public.quotation_items(quotation_id, product_name, unit) values ('${quotation}', 'b', 'pz')`,
			]) {
				assert.ok(blocked(await as(user, sql)), `${user}: ${sql}`);
			}
		}
	});

	test("visit files: only the assigned technician uploads, only the office removes", async () => {
		assert.equal(await as("assigned", file(`${visit}/a.jpg`)), 1);
		for (const path of [`${done}/a.jpg`, `${archived}/a.jpg`, `${legacy}/a.jpg`, "a.jpg", `x/${visit}/a.jpg`, `../${visit}/a.jpg`]) {
			assert.equal(await as("assigned", file(path)), "denied", path);
		}
		for (const user of ["unassigned", "inactive", "roleMismatch"]) {
			assert.equal(await as(user, file(`${visit}/a.jpg`)), "denied", user);
		}
		for (const user of technicians) {
			assert.equal(await as(user, `delete from storage.objects where name = '${visit}/photo.jpg'`), 0, user);
		}
	});

	test("other storage buckets keep their own rules", async () => {
		const setup = "create policy other_bucket on storage.objects for all to authenticated using (bucket_id = 'other') with check (bucket_id = 'other')";
		assert.equal(await as("unassigned", file("a.jpg", "other"), { setup }), 1);
	});

	test("technicians still read what they could read", async () => {
		for (const table of ["trabajos", "trabajo_agenda_stage", "quotations", "quotation_items"]) {
			const total = Number(await psql(["-c", `select count(*) from public.${table}`]));
			assert.equal(await as("assigned", `select 1 as returning_value from public.${table}`), total, table);
		}
	});

	test("the rollback removes exactly what the migration added", async () => {
		const count = "select (select count(*) from pg_policies where permissive = 'RESTRICTIVE') + (select count(*) from pg_proc where proname like 'technician\\_can\\_%')";
		const policies = "select count(*) from pg_policies where permissive = 'PERMISSIVE'";
		const before = await psql(["-c", policies]);
		await psql(["-f", "docs/sql/rollback-technician-write-restrictions.sql"]);
		assert.equal(await psql(["-c", count]), "0");
		assert.equal(await psql(["-c", policies]), before);
		// This is the hole the migration closes.
		assert.equal(await as("unassigned", `update public.trabajos set intake_name = 'x' where id = '${visit}'`), 1);
		await psql(["-f", `supabase/migrations/${MIGRATION}`]);
		assert.equal(await as("unassigned", `update public.trabajos set intake_name = 'x' where id = '${visit}'`), 0);
	});
});
