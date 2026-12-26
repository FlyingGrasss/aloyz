import { getApiUser } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { sendPush } from "@/lib/pushNotifications";

export const runtime = "nodejs";
export const maxDuration = 60;

/** A device that has only just registered can be rejected for a few seconds. */
const RETRY_DELAYS_MS = [0, 2000, 4000, 6000];

/** Sends a test alert to the caller's own device only. */
export async function POST(request: Request) {
  const user = await getApiUser(request);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const device =
    typeof body?.endpoint === "string"
      ? await prisma.pushSubscription.findFirst({
          where: { endpoint: body.endpoint, userId: user.id },
          select: { id: true, endpoint: true, p256dh: true, auth: true, createdAt: true },
        })
      : null;
  if (!device) {
    return Response.json({ error: "Bu cihazda bildirimler açık değil." }, { status: 404 });
  }

  const alert = {
    title: "Aloyz bildirimleri açık",
    body: "Yeni Instagram mesajlarını buradan göreceksiniz.",
    url: "/dashboard?view=messaging/instagram/list",
    tag: "aloyz-test",
  };
  for (const delay of RETRY_DELAYS_MS) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (await sendPush([device], alert)) return Response.json({ ok: true });
  }
  return Response.json({ error: "Test bildirimi gönderilemedi. Biraz sonra tekrar deneyin." }, { status: 502 });
}
