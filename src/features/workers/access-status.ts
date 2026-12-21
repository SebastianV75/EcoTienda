import type { WorkerAccessStatus } from "@/types/worker";

const USERS_PER_PAGE = 1000;

type ListUsers = (params: { page: number; perPage: number }) => Promise<{
	data: { users: Array<{ id: string; confirmed_at?: string | null }> };
	error: unknown;
}>;

/**
 * Resolves the access status of several auth users by listing them in pages,
 * instead of one Auth Admin request per worker. IDs missing from the result
 * could not be verified.
 */
export async function getAccessStatuses(
	authUserIds: string[],
	listUsers: ListUsers,
): Promise<Map<string, WorkerAccessStatus>> {
	const pending = new Set(authUserIds);
	const statuses = new Map<string, WorkerAccessStatus>();

	try {
		for (let page = 1; pending.size > 0; page += 1) {
			const { data, error } = await listUsers({
				page,
				perPage: USERS_PER_PAGE,
			});

			if (error) {
				break;
			}

			for (const user of data.users) {
				if (pending.delete(user.id)) {
					statuses.set(user.id, user.confirmed_at ? "linked" : "pending");
				}
			}

			if (data.users.length < USERS_PER_PAGE) {
				break;
			}
		}
	} catch {
		// The list still renders; unresolved workers are shown as "unknown".
	}

	return statuses;
}
