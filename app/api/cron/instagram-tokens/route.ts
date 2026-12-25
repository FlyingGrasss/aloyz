import { refreshInstagramTokens } from "@/lib/instagramTokens";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };

/** Daily Vercel cron target: renews every connected Instagram token before its 60 days run out. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401, headers: noStore });
  }

  try {
    const result = await refreshInstagramTokens({
      list: async () => {
        const rows = await prisma.business.findMany({
          where: { instagram_access_token: { not: null } },
          select: { id: true, slug: true, instagram_access_token: true },
        });
        return rows.flatMap((row) =>
          row.instagram_access_token
            ? [{ id: row.id, slug: row.slug, token: row.instagram_access_token }]
            : [],
        );
      },
      replace: async (id, previous, next) => {
        const { count } = await prisma.business.updateMany({
          where: { id, instagram_access_token: previous },
          data: { instagram_access_token: next },
        });
        return count === 1;
      },
    });
    console.log("Instagram token refresh:", JSON.stringify(result));
    return Response.json(result, { status: result.failed ? 500 : 200, headers: noStore });
  } catch (error) {
    console.error(
      "Instagram token refresh crashed:",
      error instanceof Error ? error.name : "unknown",
    );
    return new Response("Refresh failed", { status: 500, headers: noStore });
  }
}
