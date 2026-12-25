const REFRESH_URL = "https://graph.instagram.com/refresh_access_token";

export type ConnectedInstagram = { id: string; slug: string; token: string };

type Store = {
  list: () => Promise<ConnectedInstagram[]>;
  /** Must only write when the stored token is still `previous`. Returns whether it did. */
  replace: (id: string, previous: string, next: string) => Promise<boolean>;
};

const BATCH_SIZE = 10;

type Refresh = { token: string } | { problem: string };

async function requestRefresh(token: string): Promise<Refresh> {
  try {
    const res = await fetch(
      `${REFRESH_URL}?${new URLSearchParams({
        grant_type: "ig_refresh_token",
        access_token: token,
      }).toString()}`,
      { cache: "no-store", signal: AbortSignal.timeout(10_000) },
    );
    const data = await res.json().catch(() => null);
    if (res.ok && typeof data?.access_token === "string" && data.access_token) {
      return { token: data.access_token };
    }
    return { problem: `Meta status ${res.status}, code ${Number(data?.error?.code) || "unknown"}` };
  } catch {
    return { problem: "Meta request failed" };
  }
}

/**
 * Instagram tokens last 60 days and can be renewed once they are 24 hours old.
 * Runs daily, so a failed renewal is retried long before the token expires.
 * Accounts connected in the last 24 hours fail here once, which is expected.
 * Raw errors are never logged: provider and database messages can contain tokens.
 */
export async function refreshInstagramTokens(store: Store) {
  const result = { refreshed: 0, skipped: 0, failed: 0 };

  async function refreshOne(account: ConnectedInstagram) {
    const refresh = await requestRefresh(account.token);
    let problem = "problem" in refresh ? refresh.problem : null;
    if ("token" in refresh) {
      try {
        // The owner may have reconnected or disconnected while Meta was answering.
        if (await store.replace(account.id, account.token, refresh.token)) result.refreshed += 1;
        else result.skipped += 1;
      } catch {
        problem = "saving failed";
      }
    }
    if (problem) {
      result.failed += 1;
      console.error(`Instagram token refresh failed for ${account.slug}: ${problem}`);
    }
  }

  const accounts = await store.list();
  for (let start = 0; start < accounts.length; start += BATCH_SIZE) {
    await Promise.all(accounts.slice(start, start + BATCH_SIZE).map(refreshOne));
  }

  return result;
}
