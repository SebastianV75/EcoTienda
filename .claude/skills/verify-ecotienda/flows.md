# Flows

Who does what, where, and what must be seen. ✓ means that `walk` goes through it.

## Main flow

| Stage | Who | Where | What must be seen |
| --- | --- | --- | --- |
| Agenda ✓ | office | `/agenda/new` → `/agenda/<id>` | "Crear trabajo en Agenda" opens the detail with the client and the technician |
| Visita ✓ | technician, phone | `/technician` → `/admin/visits/<id>` → `visita-paneles` | The visit is under "Visitas de hoy" and shows the requested work and the note of the office. "Dirección del domicilio" keeps the point of "Mi ubicación" when the address is typed. The photo uploads, the client signs, and "Guardar" returns to the visit |
| Cotización ✓ | office | `/admin/trabajos/<id>` → `/admin/quotations/<id>/edit` | Saving the visit created the quotation, at $0. It cannot be confirmed until it has a price |
| Venta ✓ | office | `/admin/trabajos/<id>` | "Confirmar cotización y pasar a Venta" opens the sale, with the total of the quotation under "Monto acordado", which is typed. "Confirmar venta" closes it. A sale that someone else already closed or marked as lost is not changed from an outdated tab: the screen says how it is. A lost sale is taken up again from here |
| Descargables ✓ | office | `/admin/trabajos/<id>` | The PDFs of the quotation and the contract download |
| Firma ✓ | the client, phone, no session | `/firma/<token>` | "Generar enlace de firma" creates the link. After signing, "Contrato firmado", also when the page is opened again, and the office can download it. A link stops working if the amount changes, the sale is marked as lost or the job is archived before signing. If the amount changes after signing, a new link can be created and the signed PDF is kept. If the name of the client has a symbol that the PDF cannot write (an emoji), there is no contract, no link and no signature: the office corrects the name right there, under Venta, and the client reads that they must contact EcoTienda. A contract that is already signed still opens |

The client signs twice: in the visit, and later the contract.

## Around it

| Flow | Where | Good to know |
| --- | --- | --- |
| Other visit forms | `/admin/visits/<id>/` `paneles-solares`, `visita-ampliar`, `visita-minisplit`, `cambio-220` | Same parts as `visita-paneles`: photos, signature, draft kept on the phone |
| Ventas ✓ | `/admin/sales` | One card per job in the sale stage. "Venta realizada" closes it with the amount shown; "Venta no realizada" marks it as lost |
| Archive and restore | `/admin/trabajos/archivados` | |
| Documents for CFE | `/admin/documents/` `carta-poder`, `diagrama-unifilar`, `ubicacion-cliente` | They need the RFC and RPU of the job |
| Workers | `/admin/workers` | Only admin. Invitations need email, which is not here |
| Company data and diagrams | `/admin/settings/` | Only admin |

## Permissions

- ✓ A technician does not open the quotations nor the visit of another technician: both end in `/unauthorized`.
- Where each role lands after signing in: admin `/admin`, office `/agenda`, technician `/technician`.
