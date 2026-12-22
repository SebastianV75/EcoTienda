import Link from "next/link";

import { Alert } from "@/components/ui/feedback";

export function ArchivedWorkNotice({
	trabajoId,
	children,
}: {
	trabajoId: string;
	children: string;
}) {
	return (
		<Alert variant="warning">
			<p className="font-semibold">El trabajo está archivado</p>
			<p className="mt-1">{children}</p>
			<Link
				href={`/admin/trabajos/archivados/${trabajoId}`}
				className="ui-secondary-action mt-3"
			>
				Ver trabajo archivado
			</Link>
		</Alert>
	);
}
