import { StatusPage } from "@/components/status-page";

export default function SigningLinkNotFound() {
	return (
		<StatusPage
			eyebrow="Firma electrónica"
			title="Este enlace de firma ya no está disponible"
			description="Puede que haya vencido, que el contrato ya esté firmado, que su monto haya cambiado o que el enlace esté incompleto. Pide un enlace nuevo a la persona de EcoTienda que te lo envió."
		/>
	);
}
