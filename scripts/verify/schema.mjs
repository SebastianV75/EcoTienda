// Prints the SQL that builds the app's schema in an empty database, for psql. New files in
// supabase/migrations are picked up alone; those in docs/sql are added here by hand. The ones that
// are missing here repair old data or are already part of the base files.
import { readdirSync, readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = (path) => `\\echo ${path}\n${readFileSync(new URL(path, root), "utf8")}\n`;
const docs = (name) => read(`docs/sql/${name}.sql`);

const migrations = readdirSync(new URL("supabase/migrations", root))
	// create-trabajos-tables.sql already has the column that this one renames.
	.filter((name) => name.endsWith(".sql") && !name.includes("link_sales_to_canonical"))
	.sort();

// Only the company and supplier tables: the rest of that file is an older version of the quotations.
const company = readFileSync(new URL("docs/quotations-schema.sql", root), "utf8")
	.replace(/--.*$/gm, "")
	.split(";")
	.filter((statement) => /(?:TABLE|INTO|ON)\s+(?:company_settings|suppliers)\b/.test(statement));
if (company.length !== 10) throw new Error("docs/quotations-schema.sql changed: review scripts/verify/schema.mjs");

process.stdout.write(
	[
		"\\set ON_ERROR_STOP on\n",
		...["create-workers-table", "create-clients-table", "create-agenda-items-table"].map(docs),
		// trabajos and quotations reference each other: the first pass creates trabajos and
		// stops where it needs quotations. The second one, below, must work.
		"\\set ON_ERROR_STOP off\n",
		docs("create-trabajos-tables"),
		"rollback;\n\\set ON_ERROR_STOP on\n",
		...[
			"create-quotations-table",
			"create-trabajos-tables",
			"create-projects-table",
			"create-storage-bucket",
			"add-administrative-role-to-workers",
			"update-administrative-role-policies",
			"allow-technician-read-own-worker",
			"add-work-type-to-trabajos",
			"add-assignee-worker-fields-to-agenda",
			"add-split-name-fields-to-trabajo-agenda",
			"add-no-realizada-agenda-state",
			"add-rfc-rpu-to-trabajo-quotation-stage",
		].map(docs),
		`${company.join(";")};\n`,
		...migrations.map((name) => read(`supabase/migrations/${name}`)),
	].join(""),
);
