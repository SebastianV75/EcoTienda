import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { requireRole } from "@/features/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getTrabajoDocumentById } from "@/features/trabajos/data";
import { getContractClientName, getContractNameProblem } from "@/features/documents/contract-client-name";
import { getCompanySettings } from "@/features/settings/data";
import { getContractFilename } from "@/features/documents/contract-pdf";
import { isContractOutdated, loadContractAmount, needsNewSignature } from "@/features/documents/contract-amount";
import { createSigningToken, signingExpiry } from "@/features/documents/contract-signing";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIVE_LINK_ERROR = "Ya existe un enlace de firma activo.";

/** Un enlace creado antes de corregir el nombre tampoco se puede firmar. */
const hasUnprintableName = (row: { contract_snapshot: unknown }) => Boolean(getContractNameProblem((row.contract_snapshot as { clientName?: string } | null)?.clientName ?? ""));
const snapshotAmount = (row: { contract_snapshot: unknown }) => (row.contract_snapshot as { agreedAmount?: number }).agreedAmount;

/** El último contrato firmado. Puede haber después un enlace nuevo, si cambió el monto. */
function getSignedContract(admin: ReturnType<typeof createSupabaseAdminClient>, trabajoId: string) {
  return admin.from("contract_signing_requests").select("signer_name,signed_at,signed_pdf_path,contract_snapshot").eq("trabajo_id", trabajoId).eq("status", "signed").order("signed_at", { ascending: false }).limit(1).maybeSingle();
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireRole(["admin", "administrative"]);
  const { id } = await params;
  const admin = createSupabaseAdminClient();
  // El firmado se lee al final: si el cliente firma en medio, la segunda consulta lo ve.
  const { data, error } = await admin.from("contract_signing_requests").select("id,status,expires_at,contract_snapshot").eq("trabajo_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { data: signed, error: signedError } = await getSignedContract(admin, id);
  if (signedError) return NextResponse.json({ error: "No se pudo consultar el estado." }, { status: 500 });
  const download = new URL(request.url).searchParams.get("download") === "1";
  if (download) {
    if (!signed?.signed_pdf_path) return NextResponse.json({ error: "El contrato aún no está firmado." }, { status: 404 });
    const file = await admin.storage.from("signed-contracts").download(signed.signed_pdf_path);
    if (file.error || !file.data) return NextResponse.json({ error: "No se pudo descargar el contrato." }, { status: 404 });
    const bytes = await file.data.arrayBuffer();
    const clientName = (signed.contract_snapshot as { clientName?: string } | null)?.clientName ?? "cliente";
    return new NextResponse(bytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${getContractFilename(clientName)}"`, "Cache-Control": "private, no-store" } });
  }
  if (error) return NextResponse.json({ error: "No se pudo consultar el estado." }, { status: 500 });
  if (!data) return NextResponse.json({ request: null, signed: null });
  const current = await loadContractAmount(admin, id);
  const expired = data.status === "pending" && new Date(data.expires_at).getTime() <= Date.now();
  if (expired) await admin.from("contract_signing_requests").update({ status: "expired" }).eq("id", data.id).eq("status", "pending");
  const outdated = data.status === "pending" && !expired && isContractOutdated(snapshotAmount(data), current);
  const unprintable = data.status === "pending" && !expired && !outdated && hasUnprintableName(data);
  return NextResponse.json({
    request: { id: data.id, status: expired ? "expired" : outdated ? "outdated" : unprintable ? "unprintable" : data.status, expiresAt: data.expires_at },
    signed: signed?.signed_pdf_path ? { signerName: signed.signer_name, signedAt: signed.signed_at, amount: snapshotAmount(signed), outdated: needsNewSignature(snapshotAmount(signed), current) } : null,
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole(["admin", "administrative"]);
  const { id } = await params;
  const admin = createSupabaseAdminClient();
  const trabajo = await getTrabajoDocumentById(id);
  if (!trabajo?.venta) return NextResponse.json({ error: "La venta no está confirmada." }, { status: 422 });
  const current = await loadContractAmount(admin, id);
  if (current.status !== "ok") return NextResponse.json({ error: current.error }, { status: 409 });
  // El pendiente se lee primero: si el cliente firma en medio, la segunda consulta lo ve.
  const { data: existing } = await admin.from("contract_signing_requests").select("id,expires_at,contract_snapshot").eq("trabajo_id", id).eq("status", "pending").maybeSingle();
  const { data: signed, error: signedError } = await getSignedContract(admin, id);
  if (signedError) return NextResponse.json({ error: "No se pudo consultar el estado." }, { status: 500 });
  if (signed && !needsNewSignature(snapshotAmount(signed), current)) return NextResponse.json({ error: "El contrato ya está firmado.", conflict: true }, { status: 409 });
  const clientName = getContractClientName(trabajo);
  const nameProblem = getContractNameProblem(clientName);
  if (nameProblem) return NextResponse.json({ error: nameProblem, invalidName: true }, { status: 422 });
  if (existing) {
    const expired = new Date(existing.expires_at).getTime() <= Date.now();
    const outdated = isContractOutdated(snapshotAmount(existing), current) || hasUnprintableName(existing);
    if (!expired && !outdated) return NextResponse.json({ error: ACTIVE_LINK_ERROR, conflict: true }, { status: 409 });
    // Solo el que se leyó: otra persona pudo reemplazarlo ya por uno nuevo y haberlo enviado.
    await admin.from("contract_signing_requests").update(expired ? { status: "expired" } : { status: "revoked", revoked_at: new Date().toISOString() }).eq("id", existing.id).eq("status", "pending");
  }
  const agreedAmount = current.amount;
  if (!clientName || !Number.isFinite(agreedAmount) || agreedAmount < 0) return NextResponse.json({ error: "El contrato no tiene datos completos." }, { status: 422 });
  const { settings: company } = await getCompanySettings();
  const snapshot = { clientName, companyName: company?.company_name, representativeName: company?.contact_name, companyCity: company?.city, agreedAmount, confirmedOn: trabajo.venta.confirmed_on };
  const snapshotHash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  const { token, tokenHash } = createSigningToken();
  const { error } = await admin.from("contract_signing_requests").insert({ trabajo_id: id, token_hash: tokenHash, expires_at: signingExpiry(), contract_snapshot_sha256: snapshotHash, contract_snapshot: snapshot, created_by: user.id });
  if (error?.code === "23505") return NextResponse.json({ error: ACTIVE_LINK_ERROR, conflict: true }, { status: 409 });
  if (error) return NextResponse.json({ error: "No se pudo generar el enlace." }, { status: 500 });
  const origin = new URL(request.url).origin;
  return NextResponse.json({ url: `${origin}/firma/${token}` });
}

/** Revoca el enlace que la persona tiene a la vista (`?request=`), no el que haya ahora. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireRole(["admin", "administrative"]);
  const { id } = await params;
  const requestId = new URL(request.url).searchParams.get("request");
  if (!requestId) return NextResponse.json({ error: "Recarga la página para revocar el enlace." }, { status: 400 });
  const admin = createSupabaseAdminClient();
  const { data: revoked, error } = await admin.from("contract_signing_requests").update({ status: "revoked", revoked_at: new Date().toISOString() }).eq("id", requestId).eq("trabajo_id", id).eq("status", "pending").select("id").maybeSingle();
  if (error) return NextResponse.json({ error: "No se pudo revocar el enlace." }, { status: 500 });
  if (revoked) return NextResponse.json({ ok: true });
  const { data: current } = await admin.from("contract_signing_requests").select("status").eq("id", requestId).eq("trabajo_id", id).maybeSingle();
  return NextResponse.json({ error: current?.status === "signed" ? "El cliente ya firmó con este enlace, así que no se revocó." : "Ese enlace ya no estaba activo. Este es el estado actual." }, { status: 409 });
}
