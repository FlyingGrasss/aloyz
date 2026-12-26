import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { notifyBusiness } from "@/lib/pushNotifications";

export const runtime = "nodejs";
export const maxDuration = 30;

function isBot(request: Request) {
  const secret = process.env.PUSH_NOTIFY_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(request.headers.get("authorization") || "");
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

/** Called by the Instagram bot when a customer writes. */
export async function POST(request: Request) {
  if (!isBot(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const { businessId, customerJid, text } = body || {};
  if (
    typeof businessId !== "string" ||
    typeof customerJid !== "string" ||
    !/^ig_\d{1,40}$/.test(customerJid) ||
    typeof text !== "string" ||
    !text.trim()
  ) {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  try {
    const chat = await prisma.conversation.findUnique({
      where: {
        businessId_customerJid_channel: { businessId, customerJid, channel: "instagram" },
      },
      select: { id: true, customerName: true, instagramUsername: true },
    });
    const name =
      chat?.customerName ||
      (chat?.instagramUsername && `@${chat.instagramUsername}`) ||
      (typeof body.name === "string" && body.name.trim()) ||
      "Yeni Instagram mesajı";
    const message = text.trim().replace(/\s+/g, " ");
    const params = new URLSearchParams({ view: "messaging/instagram/list" });
    if (chat) params.set("chat", chat.id);

    const result = await notifyBusiness(businessId, customerJid, {
      title: name.slice(0, 80),
      body: message.length > 160 ? `${message.slice(0, 159)}…` : message,
      url: `/dashboard?${params.toString()}`,
      tag: customerJid,
    });
    return Response.json({ result });
  } catch (error) {
    console.error("Instagram push failed:", error instanceof Error ? error.name : "unknown");
    return Response.json({ error: "Push failed" }, { status: 500 });
  }
}
