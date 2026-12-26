import { getApiUser } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { sendPush } from "@/lib/pushNotifications";

export const runtime = "nodejs";

/** Sends a test alert to the caller's own device only. */
export async function POST(request: Request) {
  const user = await getApiUser(request);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const device =
    typeof body?.endpoint === "string"
      ? await prisma.pushSubscription.findFirst({
          where: { endpoint: body.endpoint, userId: user.id },
          select: { id: true, endpoint: true, p256dh: true, auth: true },
        })
      : null;
  if (!device) {
    return Response.json({ error: "Bu cihazda bildirimler açık değil." }, { status: 404 });
  }

  const sent = await sendPush([device], {
    title: "Aloyz bildirimleri açık",
    body: "Yeni Instagram mesajlarını buradan göreceksiniz.",
    url: "/dashboard?view=messaging/instagram/list",
    tag: "aloyz-test",
  });
  return sent
    ? Response.json({ ok: true })
    : Response.json({ error: "Test bildirimi gönderilemedi." }, { status: 502 });
}
