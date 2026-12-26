import { getApiUser } from "@/lib/apiAuth";
import { canManageBusiness } from "@/lib/businessAccess";
import { prisma } from "@/lib/prisma";
import { getPushPublicKey, isAllowedPushEndpoint } from "@/lib/pushNotifications";

export const runtime = "nodejs";

const MAX_DEVICES_PER_USER = 10;

function isKey(value: unknown, bytes: number): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]+=*$/.test(value) &&
    Buffer.from(value, "base64url").length === bytes
  );
}

export async function GET(request: Request) {
  if (!(await getApiUser(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const publicKey = getPushPublicKey();
  if (!publicKey) return Response.json({ error: "Bildirimler henüz ayarlanmadı." }, { status: 503 });
  return Response.json({ publicKey }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const user = await getApiUser(request);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const { businessId, subscription } = body || {};
  const { endpoint, keys } = subscription || {};
  if (
    typeof businessId !== "string" ||
    !isAllowedPushEndpoint(endpoint) ||
    !isKey(keys?.p256dh, 65) ||
    !isKey(keys?.auth, 16)
  ) {
    return Response.json({ error: "Bu tarayıcı desteklenmiyor." }, { status: 400 });
  }
  if (
    user.role !== "admin" &&
    (user.approvalStatus !== "APPROVED" || !(await canManageBusiness(user.id, businessId)))
  ) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!(await prisma.business.findUnique({ where: { id: businessId }, select: { id: true } }))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  // One browser has one endpoint, so signing in as someone else moves it to them.
  const data = { businessId, userId: user.id, p256dh: keys.p256dh, auth: keys.auth };
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    update: { ...data, createdAt: new Date() },
    create: { endpoint, ...data },
  });

  const extra = await prisma.pushSubscription.findMany({
    where: { userId: user.id, endpoint: { not: endpoint } },
    orderBy: { createdAt: "desc" },
    skip: MAX_DEVICES_PER_USER - 1,
    select: { id: true },
  });
  if (extra.length) {
    await prisma.pushSubscription.deleteMany({ where: { id: { in: extra.map((row) => row.id) } } });
  }
  return Response.json({ ok: true });
}

/** Tells the page whether this browser is registered for this account and business. */
export async function PUT(request: Request) {
  const user = await getApiUser(request);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (typeof body?.endpoint !== "string" || typeof body?.businessId !== "string") {
    return Response.json({ error: "endpoint gerekli." }, { status: 400 });
  }
  const count = await prisma.pushSubscription.count({
    where: { endpoint: body.endpoint, businessId: body.businessId, userId: user.id },
  });
  return Response.json({ registered: count > 0 });
}

export async function DELETE(request: Request) {
  const user = await getApiUser(request);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (typeof body?.endpoint !== "string") {
    return Response.json({ error: "endpoint gerekli." }, { status: 400 });
  }
  await prisma.pushSubscription.deleteMany({ where: { endpoint: body.endpoint, userId: user.id } });
  return Response.json({ ok: true });
}
