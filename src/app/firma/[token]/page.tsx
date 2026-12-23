import { notFound } from "next/navigation";
import { StatusPage } from "@/components/status-page";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isContractOutdated, loadContractAmount } from "@/features/documents/contract-amount";
import { CONTRACT_ON_HOLD_FOR_CLIENT, getContractNameProblem } from "@/features/documents/contract-client-name";
import { hashSigningToken, isSigningRequestOpen } from "@/features/documents/contract-signing";
import { SignatureForm } from "@/features/documents/signature-form";

export const dynamic = "force-dynamic";
export default async function FirmaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("contract_signing_requests").select("trabajo_id,status,expires_at,contract_snapshot,signer_name").eq("token_hash", hashSigningToken(token)).maybeSingle();
  const snapshot = data?.contract_snapshot as { clientName?: string; agreedAmount?: number } | null;
  // Sin conexión no se sabe cómo está el enlace: que no diga que ya no sirve.
  if (error) throw new Error("No se pudo consultar el enlace de firma.");
  // Quien firmó y perdió la respuesta vuelve aquí para saber si quedó.
  const signed = data?.status === "signed";
  if (!data || (!signed && !isSigningRequestOpen(data)) || !snapshot?.clientName) notFound();
  if (!signed && isContractOutdated(snapshot.agreedAmount, await loadContractAmount(admin, data.trabajo_id))) notFound();
  if (!signed && getContractNameProblem(snapshot.clientName)) return <StatusPage eyebrow="Firma electrónica" title="Este contrato todavía no se puede firmar" description={CONTRACT_ON_HOLD_FOR_CLIENT} />;
  return <main className="mx-auto max-w-2xl space-y-6 p-6"><div><p className="text-sm text-[var(--muted)]">Ecotienda · Firma electrónica</p><h1 className="mt-2 text-2xl font-semibold">Firma de contrato</h1><p className="mt-2">Contrato para {snapshot.clientName}. Monto acordado: ${Number(snapshot.agreedAmount ?? 0).toLocaleString("es-MX", { minimumFractionDigits: 2 })}.</p><a className="ui-secondary-action mt-4 inline-flex" href={`/api/firma/${token}`} target="_blank" rel="noreferrer">Ver contrato completo</a></div><SignatureForm token={token} clientName={snapshot.clientName} signed={signed} /></main>;
}
