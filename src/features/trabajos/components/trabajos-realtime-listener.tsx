"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
	createThrottledCallback,
	REALTIME_REFRESH_INTERVAL_MS,
} from "@/lib/throttle";

export function TrabajosRealtimeListener() {
	const router = useRouter();

	useEffect(() => {
		const supabase = createSupabaseBrowserClient();
		const refresh = createThrottledCallback(
			() => router.refresh(),
			REALTIME_REFRESH_INTERVAL_MS,
		);

		const channel = supabase
			.channel("trabajos-changes")
			.on(
				"postgres_changes",
				{
					event: "*",
					schema: "public",
					table: "trabajos",
				},
				() => {
					// Invalida la cache del App Router para refrescar la lista actual
					refresh.schedule();
				},
			)
			.subscribe();

		return () => {
			refresh.cancel();
			supabase.removeChannel(channel);
		};
	}, [router]);

	return null;
}
