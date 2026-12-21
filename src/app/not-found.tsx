import Link from "next/link";

import { StatusPage } from "@/components/status-page";

export default function NotFound() {
	return (
		<StatusPage
			eyebrow="Página no encontrada"
			title="No encontramos lo que buscas"
			description="El enlace puede estar incompleto, o el registro fue eliminado o archivado."
		>
			<Link href="/" className="ui-primary-action">
				Ir al inicio
			</Link>
		</StatusPage>
	);
}
