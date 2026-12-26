import { sendNotification } from "web-push";
import { prisma } from "@/lib/prisma";
import { getPushQuietMinutes } from "@/lib/pushQuietPeriod";

export type PushPayload = { title: string; body: string; url: string; tag: string };

/** Push services can briefly reject a device that has only just registered. */
const NEW_DEVICE_MS = 10 * 60 * 1000;

type Device = { id: string; endpoint: string; p256dh: string; auth: string; createdAt: Date };

/** The browser supplies this URL and the server posts to it, so only real push services are allowed. */
export function isAllowedPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const { protocol, hostname, port, username } = new URL(value);
    if (protocol !== "https:" || port || username) return false;
    return (
      ["fcm.googleapis.com", "jmt17.google.com", "updates.push.services.mozilla.com"].includes(hostname) ||
      hostname.endsWith(".push.apple.com") ||
      hostname.endsWith(".notify.windows.com")
    );
  } catch {
    return false;
  }
}

export function getPushPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || null;
}

/** Returns how many devices accepted the alert. Devices that unsubscribed are removed. */
export async function sendPush(devices: Device[], payload: PushPayload) {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) throw new Error("VAPID keys are not configured.");

  const body = JSON.stringify(payload);
  const accepted = await Promise.all(
    devices.map(async (device) => {
      try {
        await sendNotification(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          body,
          {
            vapidDetails: { subject: "https://www.aloyz.co", publicKey, privateKey },
            TTL: 12 * 60 * 60,
            urgency: "high",
            timeout: 10_000,
          },
        );
        return true;
      } catch (error) {
        const status = (error as { statusCode?: number })?.statusCode;
        // Status only: the raw error contains the device endpoint.
        console.error("Push send failed:", status ?? "network error");
        const isNew = Date.now() - device.createdAt.getTime() < NEW_DEVICE_MS;
        if ((status === 404 || status === 410) && !isNew) {
          await prisma.pushSubscription
            .deleteMany({ where: { id: device.id } })
            .catch(() => console.error("Push cleanup failed"));
        }
        return false;
      }
    }),
  );
  return accepted.filter(Boolean).length;
}

/**
 * Wins at most once per customer per quiet period, also when two requests arrive together.
 * Returns the claim time, which is needed to release exactly this claim.
 */
async function claimAlert(businessId: string, customerKey: string, quietMinutes: number) {
  const now = new Date();
  const renewed = await prisma.pushThrottle.updateMany({
    where: { businessId, customerKey, sentAt: { lt: new Date(now.getTime() - quietMinutes * 60_000) } },
    data: { sentAt: now },
  });
  if (renewed.count === 1) return now;
  const created = await prisma.pushThrottle.createMany({
    data: [{ businessId, customerKey, sentAt: now }],
    skipDuplicates: true,
  });
  return created.count === 1 ? now : null;
}

export async function notifyBusiness(businessId: string, customerKey: string, payload: PushPayload) {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: {
      ownerId: true,
      botSettings: true,
      memberships: { where: { status: "ACTIVE" }, select: { userId: true } },
      pushSubscriptions: {
        select: {
          id: true,
          endpoint: true,
          p256dh: true,
          auth: true,
          createdAt: true,
          userId: true,
          user: { select: { role: true, approvalStatus: true } },
        },
      },
    },
  });
  if (!business) return "no-business" as const;

  // Someone removed from the business must stop receiving its customers' messages.
  const allowed = new Set([business.ownerId, ...business.memberships.map((m) => m.userId)]);
  const devices = business.pushSubscriptions.filter(
    (device) =>
      device.user.role === "admin" ||
      (device.user.approvalStatus === "APPROVED" && allowed.has(device.userId)),
  );
  if (!devices.length) return "no-devices" as const;
  const quietMinutes = getPushQuietMinutes(business.botSettings);
  const claimedAt = quietMinutes
    ? await claimAlert(businessId, customerKey, quietMinutes)
    : null;
  if (quietMinutes && !claimedAt) return "quiet" as const;

  if ((await sendPush(devices, payload)) > 0) return "sent" as const;
  // Nothing arrived, so let the customer's next message try again.
  if (claimedAt) {
    await prisma.pushThrottle.deleteMany({
      where: { businessId, customerKey, sentAt: claimedAt },
    });
  }
  return "failed" as const;
}
