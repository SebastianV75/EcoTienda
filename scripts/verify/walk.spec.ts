import { capture, expect, people, sign, test } from "./base";

// The main flow of EcoTienda, by the people who do each part: agenda → visita → cotización →
// venta → documento. The screens are described in .claude/skills/verify-ecotienda/flows.md.

test("the main flow, from the agenda to the signed contract", async ({ signIn }) => {
	const client = { first: "Clara", paternal: "Prueba", phone: "6140000000", address: "Calle Inventada 123, Chihuahua" };
	const surname = `Local${Date.now().toString().slice(-5)}`;
	const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chihuahua" }).format(new Date());
	const office = await signIn("office");
	const technician = await signIn("technician", { phone: true });
	let work = "";

	await test.step("agenda: the office schedules the visit", async () => {
		await office.goto("/agenda/new");
		await office.getByLabel("Fecha", { exact: true }).fill(today);
		await office.getByLabel("Hora", { exact: true }).fill("10:30");
		await office.getByLabel("Tipo de trabajo", { exact: true }).selectOption({ index: 0 });
		await office.getByLabel("Trabajador asignado").selectOption({ label: `${people.technician.name} · Técnico` });
		await office.getByLabel("Nombre", { exact: true }).fill(client.first);
		await office.getByLabel("Apellido paterno").fill(client.paternal);
		await office.getByLabel("Apellido materno").fill(surname);
		await office.getByLabel("Teléfono", { exact: true }).fill(client.phone);
		await office.getByLabel("Dirección del trabajo").fill(client.address);
		await office.getByLabel("Latitud").fill("28.6353");
		await office.getByLabel("Longitud").fill("-106.0889");
		await office.getByLabel("Nota", { exact: true }).fill("Visita inventada para la verificación local.");
		await capture(office, "01-office-agenda-form", { fullPage: true });
		await office.getByRole("button", { name: "Crear trabajo en Agenda" }).click();
		await office.waitForURL(/\/agenda\/[0-9a-f-]{36}$/);
		work = office.url().split("/").pop()!;
		await expect(office.getByText(surname).filter({ visible: true }).first()).toBeVisible();
		await capture(office, "02-office-agenda-detail");
	});

	await test.step("visita: the technician finds it on the phone and saves it", async () => {
		await technician.goto("/technician");
		await expect(technician.getByText("Visitas de hoy")).toBeVisible();
		await expect(technician.getByText(surname).filter({ visible: true }).first()).toBeVisible();
		await capture(technician, "03-technician-home");
		await technician.goto(`/admin/visits/${work}`);
		await expect(technician.getByText("Minisplit", { exact: true })).toBeVisible();
		await expect(technician.getByText("Visita inventada para la verificación local.")).toBeVisible();
		await capture(technician, "04-technician-visit");
		await technician.getByRole("link", { name: "Abrir formulario Paneles solares: levantamiento completo" }).click();
		await technician.getByLabel("Fecha de realización").fill(today);
		await technician.getByLabel("Nombre de cliente").fill(`${client.first} ${client.paternal} ${surname}`);
		await technician.getByLabel("Teléfono", { exact: true }).fill(client.phone);
		await technician.getByRole("button", { name: "Mi ubicación" }).click();
		await expect(technician.getByText("Coordenadas: 28.6353,-106.0889")).toBeVisible();
		await technician.getByLabel("Dirección del domicilio").fill("Calle Corregida 456, interior B");
		await expect(technician.getByText("Coordenadas: 28.6353,-106.0889")).toBeVisible();
		await technician.getByLabel("Paquete de interés").fill("Paquete de 4 paneles");
		await technician.getByRole("button", { name: "De contado" }).click();
		await technician.getByRole("group", { name: "Voltaje" }).getByRole("button", { name: "220v" }).click();

		// A photo made here, not a real one.
		const photo = await technician.evaluate(() => {
			const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 480 });
			const context = canvas.getContext("2d")!;
			context.fillStyle = "#9fc5a8";
			context.fillRect(0, 0, 640, 480);
			context.fillStyle = "#0d4f2e";
			context.font = "48px sans-serif";
			context.fillText("Foto de prueba", 150, 250);
			return canvas.toDataURL("image/jpeg").split(",")[1];
		});
		const house = technician.getByRole("group", { name: "Imagen de casa" });
		await house.locator('input[type="file"]').last().setInputFiles({
			name: "casa.jpg",
			mimeType: "image/jpeg",
			buffer: Buffer.from(photo, "base64"),
		});
		await expect(house.locator("img")).toBeVisible();
		await house.scrollIntoViewIfNeeded();
		await capture(technician, "05-technician-photo");

		const signature = technician.getByRole("group", { name: "Cliente (firma)" });
		await signature.getByRole("button").first().click();
		await sign(technician, technician.getByRole("img", { name: /Recuadro para firmar/ }));
		await capture(technician, "06-technician-signature");
		await technician.getByRole("button", { name: "Guardar firma" }).click();
		await technician.getByRole("button", { name: "Guardar", exact: true }).click();
		await technician.waitForURL(`**/admin/visits/${work}`);
		await capture(technician, "07-technician-saved");
	});

	await test.step("permisos: each person sees only what is theirs", async () => {
		await technician.goto("/admin/quotations");
		await expect(technician).toHaveURL(/\/unauthorized/);
		const other = await signIn("otherTechnician", { phone: true });
		await other.goto(`/admin/visits/${work}`);
		await expect(other).toHaveURL(/\/unauthorized/);
		await capture(other, "08-other-technician-denied");
	});

	await test.step("cotización: the office sets the price and confirms it", async () => {
		await office.goto(`/admin/trabajos/${work}`);
		await capture(office, "09-office-work", { fullPage: true });
		await office.getByText("Visita Técnica", { exact: true }).last().click();
		await expect(office.getByText("Calle Corregida 456, interior B").first()).toBeVisible();
		await office.getByRole("link", { name: "Editar cotización" }).click();
		await office.waitForURL(/\/admin\/quotations\/.+\/edit/);
		await office.getByRole("tab", { name: "Proveedor" }).click();
		await office.getByLabel("Nombre del proveedor").fill("Proveedor de Prueba");
		await office.getByRole("tab", { name: "Productos" }).click();
		await office.getByText("Agregar un producto").filter({ visible: true }).click();
		const product = office.getByRole("row").filter({ has: office.getByPlaceholder("Nombre del producto") }).last();
		await product.getByPlaceholder("Nombre del producto").fill("Panel solar de prueba");
		// The table has no labels: the first number is the pieces and the second the price.
		await product.getByRole("spinbutton").nth(0).fill("4");
		await product.getByRole("spinbutton").nth(1).fill("11250");
		await expect(office.getByText(/45,?000\.00/).filter({ visible: true }).first()).toBeVisible();
		await capture(office, "10-office-quotation", { fullPage: true });
		await office.getByRole("button", { name: "Guardar cambios" }).click();
		await expect(office.getByText("Los cambios se guardaron correctamente.")).toBeVisible();
		// Leaving by a link before the autosave runs keeps the last change.
		const terms = office.getByLabel("Términos y condiciones");
		await terms.fill("Instalación en cinco días.");
		const saved = office.waitForResponse((response) => response.request().method() === "POST");
		await office.getByRole("link", { name: "Volver a cotizaciones" }).click();
		await office.waitForURL(/\/admin\/quotations$/);
		await saved;
		await office.goto(`/admin/trabajos/${work}`);
		await office.getByRole("link", { name: "Editar cotización" }).click();
		await expect(terms).toHaveValue("Instalación en cinco días.");
		await office.goto(`/admin/trabajos/${work}`);
		await office.getByRole("button", { name: "Confirmar cotización y pasar a Venta" }).click();
		await expect(office.getByLabel("Monto acordado")).toBeVisible();
	});

	await test.step("venta: the office closes the sale", async () => {
		// In its own tab: the job stays open as it was.
		const sales = await office.context().newPage();
		await sales.goto("/admin/sales");
		for (const [name, size] of [["desktop", { width: 1280, height: 800 }], ["360px", { width: 360, height: 800 }]] as const) {
			await sales.setViewportSize(size);
			for (const label of ["Venta realizada", "Venta no realizada"]) {
				const button = sales.getByRole("button", { name: label, exact: true }).first();
				const [box, icon] = [await button.boundingBox(), await button.locator("svg").boundingBox()];
				// The icon is beside the text, not above it: both are centered in the button.
				expect(Math.abs(box!.y + box!.height / 2 - (icon!.y + icon!.height / 2)), `${label}, ${name}`).toBeLessThan(3);
			}
			await capture(sales, `11-office-sales-${name}`, { fullPage: true });
		}
		await sales.close();
		await expect(office.getByText(/Total de la cotización: .*45,?000/)).toBeVisible();
		await office.getByLabel("Monto acordado").fill("45000");
		await capture(office, "11-office-sale", { fullPage: true });
		await office.getByLabel("Fecha de confirmación").fill(today);
		await office.getByRole("button", { name: "Confirmar venta" }).click();
		await expect(office.getByText("Listo para completar")).toBeVisible();
		await capture(office, "12-office-documents", { fullPage: true });
	});

	await test.step("documento: the PDFs download and the client signs the contract", async () => {
		const quotation = await office.getByRole("link", { name: "Descargar PDF" }).first().getAttribute("href");
		for (const url of [quotation!, `/api/trabajos/${work}/contrato`]) {
			const answer = await office.request.get(url);
			expect(answer.status(), url).toBe(200);
			expect((await answer.body()).subarray(0, 5).toString(), url).toBe("%PDF-");
		}
		const generated = office.waitForResponse((response) => response.url().endsWith("/firma") && response.request().method() === "POST");
		await office.getByRole("button", { name: "Generar enlace de firma" }).click();
		const { url } = await (await generated).json();
		const customer = await signIn(null, { phone: true });
		await customer.goto(url);
		await sign(customer, customer.getByRole("img", { name: /Recuadro para firmar/ }));
		await customer.getByRole("checkbox").check();
		await capture(customer, "13-client-signs");
		await customer.getByRole("button", { name: "Firmar contrato" }).click();
		await expect(customer.getByRole("heading", { name: "Contrato firmado" })).toBeVisible();
		await capture(customer, "14-client-signed");
		await office.reload();
		await office.getByRole("button", { name: /Venta Completado/ }).click();
		await expect(office.getByRole("link", { name: "Descargar contrato firmado" })).toBeVisible();
		await capture(office, "15-office-signed", { fullPage: true });
	});
});
