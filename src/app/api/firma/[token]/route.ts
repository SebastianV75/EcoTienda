import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { generateContractPdf, getContractFilename, type ContractPdfData } from "@/features/documents/contract-pdf";
import { isContractOutdated, loadContractAmount } from "@/features/documents/contract-amount";
import { CONTRACT_ON_HOLD_FOR_CLIENT, getContractNameProblem } from "@/features/documents/contract-client-name";
import { hashSigningToken, isSigningRequestOpen, SIGNING_BUCKET, validateSignatureDataUrl, validateSignerName } from "@/features/documents/contract-signing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Snapshot = ContractPdfData & { clientName: string };
async function getRequest(token: string) {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("contract_signing_requests").select("*").eq("token_hash", hashSigningToken(token)).maybeSingle();
  return { admin, data, error };
}
type SigningRequest = { status: string; signed_pdf_path: string | null; signature_sha256: string | null };
/** `raise exception` de `claim_contract_signing_request`: el enlace ya no estaba abierto. */
const CLAIM_REJECTED = "P0001";
const UNCONFIRMED = { error: "No se pudo confirmar la firma. Revisa tu conexión e intenta de nuevo." };

/** Lo que se responde cuando el contrato ya está firmado: a quien reintenta con su misma firma, que quedó. */
function answerSigned(request: SigningRequest, signatureHash: string) {
  if (request.signature_sha256 === signatureHash) return NextResponse.json({ ok: true });
  return NextResponse.json({ error: "Este contrato ya fue firmado." }, { status: 409 });
}
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params; const { admin, data, error: readError } = await getRequest(token);
  if (readError) return NextResponse.json(UNCONFIRMED, { status: 503 });
  const signed = data?.status === "signed";
  if (!data || (!signed && !isSigningRequestOpen(data))) return NextResponse.json({ error: "El enlace no es válido o expiró." }, { status: 410 });
  const body = await request.json().catch(() => null) as { signerName?: unknown; consent?: unknown; signature?: unknown } | null;
  if (!body?.consent) return NextResponse.json({ error: "Debes aceptar el contrato." }, { status: 400 });
  const snapshot = data.contract_snapshot as Snapshot; let signature: Buffer; let signerName: string;
  try { signature = validateSignatureDataUrl(body.signature); signerName = validateSignerName(body.signerName, snapshot.clientName); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Datos inválidos." }, { status: 400 }); }
  const signatureHash = createHash("sha256").update(signature).digest("hex");
  if (signed) return answerSigned(data, signatureHash);
  if (getContractNameProblem(snapshot.clientName)) return NextResponse.json({ error: CONTRACT_ON_HOLD_FOR_CLIENT }, { status: 409 });
  const current = await loadContractAmount(admin, data.trabajo_id);
  if (current.status === "unknown") return NextResponse.json({ error: "No se pudo comprobar el contrato. Intenta de nuevo." }, { status: 503 });
  if (current.status === "inactive") return NextResponse.json({ error: "Este contrato ya no está disponible. Comunícate con la persona de EcoTienda que te envió el enlace." }, { status: 410 });
  if (isContractOutdated(snapshot.agreedAmount, current)) return NextResponse.json({ error: "El monto de este contrato cambió. Pide un enlace nuevo a la persona de EcoTienda que te lo envió." }, { status: 410 });
  const signedAt = new Date().toISOString();
  const pdf = await generateContractPdf({ ...snapshot, signaturePng: signature, signedAt });
  // Cada intento guarda su propio archivo: no choca con el que dejó un intento cortado ni pisa el de otra firma.
  const path = `${data.trabajo_id}/${data.id}-${randomUUID()}.pdf`;
  const upload = await admin.storage.from(SIGNING_BUCKET).upload(path, pdf, { contentType: "application/pdf", upsert: false });
  if (upload.error) return NextResponse.json({ error: "No se pudo guardar el contrato. Intenta de nuevo." }, { status: 500 });
  const claim = await admin.rpc("claim_contract_signing_request", { p_token_hash: hashSigningToken(token), p_signer_name: signerName, p_consented_at: signedAt, p_signature_sha256: signatureHash, p_signed_pdf_path: path });
  if (claim.error) {
    // Un error no dice que la firma no se guardó: pudo perderse solo la respuesta.
    const { data: latest, error } = await getRequest(token);
    if (error || !latest) return NextResponse.json(UNCONFIRMED, { status: 503 });
    if (latest.signed_pdf_path === path) return NextResponse.json({ ok: true });
    // Si sigue pendiente sin que la base la rechazara, la firma todavía puede entrar: el archivo se queda.
    const rejected = latest.status !== "pending" || claim.error.code === CLAIM_REJECTED;
    if (!rejected) return NextResponse.json(UNCONFIRMED, { status: 503 });
    await admin.storage.from(SIGNING_BUCKET).remove([path]);
    if (latest.status === "signed") return answerSigned(latest, signatureHash);
    return NextResponse.json({ error: "El enlace no es válido o expiró." }, { status: 410 });
  }
  return NextResponse.json({ ok: true });
}
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params; const { admin, data, error } = await getRequest(token);
  if (error) return NextResponse.json({ error: "No se pudo consultar el contrato. Intenta de nuevo." }, { status: 503 });
  if (!data || (data.status !== "pending" && data.status !== "signed") || (data.status === "pending" && new Date(data.expires_at).getTime() <= Date.now())) return NextResponse.json({ error: "El enlace no es válido o expiró." }, { status: 404 });
  const snapshot = data.contract_snapshot as Snapshot;
  let bytes: Uint8Array;
  let disposition = "inline";
  if (data.status === "signed" && data.signed_pdf_path) {
    const file = await admin.storage.from(SIGNING_BUCKET).download(data.signed_pdf_path);
    if (file.error || !file.data) return NextResponse.json({ error: "No se pudo descargar el contrato." }, { status: 404 });
    bytes = new Uint8Array(await file.data.arrayBuffer());
    disposition = "attachment";
  } else {
    if (isContractOutdated(snapshot.agreedAmount, await loadContractAmount(admin, data.trabajo_id))) return NextResponse.json({ error: "El enlace no es válido o expiró." }, { status: 404 });
    // Se abre como página: la del enlace muestra el aviso.
    if (getContractNameProblem(snapshot.clientName)) return new NextResponse(null, { status: 303, headers: { Location: `/firma/${token}`, "Cache-Control": "private, no-store" } });
    bytes = await generateContractPdf(snapshot);
  }
  return new NextResponse(bytes as BodyInit, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${disposition}; filename="${getContractFilename(snapshot.clientName)}"`, "Cache-Control": "private, no-store" } });
}
