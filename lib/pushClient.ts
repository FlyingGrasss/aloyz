/** The browser's own push subscription, if it has one. */
export async function getPushSubscription() {
  if (!("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager?.getSubscription()) || null;
}

/** Called before signing out, so a shared browser stops showing customer messages. */
export async function removePushFromThisDevice() {
  try {
    const subscription = await getPushSubscription();
    if (!subscription) return;
    // Unsubscribing alone already stops delivery, so it must happen even if the API call fails.
    await Promise.allSettled([
      subscription.unsubscribe(),
      fetch("/api/push/subscription", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
        signal: AbortSignal.timeout(4000),
      }),
    ]);
  } catch {
    // Never block signing out.
  }
}
