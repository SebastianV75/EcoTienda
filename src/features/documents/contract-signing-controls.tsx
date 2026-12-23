"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { formatAmount } from "@/features/quotations/quotation-confirmation";
type SigningRequest = { id: string; status: "pending" | "signed" | "revoked" | "expired" | "outdated" | "unprintable"; expiresAt: string };
/** `outdated`: la venta tiene otro monto confirmado y falta firmarlo. */
type SignedContract = { signerName: string | null; signedAt: string | null; amount: number; outdated: boolean };
type SigningState = { request: SigningRequest | null; signed: SignedContract | null };
async function fetchSigningState(trabajoId: string): Promise<SigningState | undefined> { const response = await fetch(`/api/trabajos/${trabajoId}/firma`, { cache: "no-store" }); const body = await response.json().catch(() => ({})); return response.ok ? body : undefined; }
/** `nameNotice`: el nombre del cliente no se puede imprimir; ocupa el lugar de generar el enlace. */
export function ContractSigningControls({ trabajoId, nameNotice }: { trabajoId: string; nameNotice?: ReactNode }) {
  const router = useRouter();
  const [{ request, signed }, setState] = useState<SigningState>({ request: null, signed: null }); const [url, setUrl] = useState<string | null>(null); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false); const [loaded, setLoaded] = useState(false);
  async function refresh() { const next = await fetchSigningState(trabajoId); if (next) setState(next); setLoaded(true); }
  useEffect(() => {
    let cancelled = false;
    fetchSigningState(trabajoId)
      .then((next) => { if (cancelled) return; if (next) setState(next); setLoaded(true); })
      .catch(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [trabajoId]);
  async function generate() { setBusy(true); setMessage(""); const response = await fetch(`/api/trabajos/${trabajoId}/firma`, { method: "POST" }); const body = await response.json().catch(() => ({})); setBusy(false); if (!response.ok) { setMessage(body.error ?? "No se pudo generar."); if (body.invalidName) router.refresh(); await refresh(); return; } setUrl(body.url); setMessage("Enlace generado por 7 días."); await refresh(); }
  async function revoke() { if (!request) return; setBusy(true); setMessage(""); const response = await fetch(`/api/trabajos/${trabajoId}/firma?request=${request.id}`, { method: "DELETE" }); const body = await response.json().catch(() => ({})); setBusy(false); if (response.ok || response.status === 409) setUrl(null); setMessage(response.ok ? "Enlace revocado." : (body.error ?? "No se pudo revocar el enlace.")); await refresh(); }
  async function copy() { if (!url) return; await navigator.clipboard.writeText(url); setMessage("Enlace copiado."); }
  /* La API ya regresa "expired" si el enlace venció. */ const pending = request?.status === "pending"; const isSigned = Boolean(signed && !signed.outdated);
  if (!loaded) return <div className="text-xs text-[var(--muted)]">Consultando estado de firma…</div>;
  return <div className="flex flex-wrap items-center gap-2">
    {signed ? <><span className="text-sm font-medium">{signed.outdated ? `Contrato firmado por ${formatAmount(signed.amount)}` : "Contrato firmado"}</span><span className="text-xs text-[var(--muted)]">{signed.signerName} · {signed.signedAt ? new Date(signed.signedAt).toLocaleString("es-MX") : ""}</span><a className="ui-secondary-action" href={`/api/trabajos/${trabajoId}/firma?download=1`}>Descargar contrato firmado</a></> : null}
    {isSigned ? null : pending ? <><span className="text-sm font-medium">Enlace enviado</span><span className="text-xs text-[var(--muted)]">Expira: {new Date(request.expiresAt).toLocaleString("es-MX")}</span>{url ? <button type="button" className="ui-secondary-action" onClick={copy}>Copiar enlace</button> : null}<button type="button" className="ui-secondary-action text-red-700" onClick={revoke} disabled={busy}>Revocar</button></> : nameNotice ? null : <button type="button" className="ui-secondary-action" onClick={generate} disabled={busy}>Generar enlace de firma</button>}
    {signed?.outdated && !pending ? <span className="text-xs text-amber-800">El monto de la venta cambió. Genera un enlace para que el cliente firme el nuevo.</span> : null}
    {!isSigned && request?.status === "outdated" ? <span className="text-xs text-amber-800">El enlace anterior ya no sirve: cambió el monto o la venta no se realizó.</span> : null}
    {!isSigned && request?.status === "unprintable" ? <span className="text-xs text-amber-800">El enlace anterior ya no sirve: el nombre del cliente tenía un carácter que no se puede imprimir. {nameNotice ? "Después de corregirlo, genera uno nuevo." : "Genera uno nuevo y envíaselo."}</span> : null}
    {isSigned ? null : nameNotice}
    {message ? <span className="text-xs text-[var(--muted)]">{message}</span> : null}
  </div>;
}
