/**
 * Groups bursts of calls: the first one schedules `callback` after `waitMs` and
 * the rest are absorbed until it runs. The last event is never lost, and
 * `callback` runs at most once per interval.
 */
export function createThrottledCallback(callback: () => void, waitMs: number) {
	let timer: ReturnType<typeof setTimeout> | null = null;

	return {
		schedule() {
			if (timer !== null) {
				return;
			}

			timer = setTimeout(() => {
				timer = null;
				callback();
			}, waitMs);
		},
		cancel() {
			if (timer !== null) {
				clearTimeout(timer);
				timer = null;
			}
		},
	};
}

export const REALTIME_REFRESH_INTERVAL_MS = 1500;
