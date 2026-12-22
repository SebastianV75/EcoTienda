"use client";

import type { ReactNode } from "react";

import { signOutAction } from "@/features/auth/actions";
import { withDraftsClearedOnExit } from "@/features/trabajos/visit-draft-sign-out";

type SignOutFormProps = {
	className?: string;
	children: ReactNode;
};

/** Cierra la sesión y quita de este navegador los borradores de visita. */
export function SignOutForm({ className, children }: SignOutFormProps) {
	return (
		<form action={signOut} className={className}>
			{children}
		</form>
	);
}

const signOut = withDraftsClearedOnExit(signOutAction);
