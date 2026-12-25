import { appendInstagramResult, parseInstagramOAuthState } from "@/lib/instagramOAuthState";
import { canManageBusiness } from "@/lib/businessAccess";
import { prisma } from "@/lib/prisma";
import { NextRequest } from "next/server";

export const runtime = "nodejs";

const TOKEN_URL = "https://api.instagram.com/oauth/access_token";
const PROFILE_URL = "https://graph.instagram.com/v22.0/me";
const LONG_LIVED_TOKEN_URL = "https://graph.instagram.com/access_token";

function getBaseUrl(request: NextRequest) {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    `${request.nextUrl.protocol}//${request.nextUrl.host}`
  ).replace(/\/$/, "");
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const parsedState = parseInstagramOAuthState(request.nextUrl.searchParams.get("state"));
  const dashboardUrl = new URL("/dashboard", request.url);
  dashboardUrl.searchParams.set("view", "messaging/instagram/setup");

  if (!code || !parsedState) {
    dashboardUrl.searchParams.set("instagram", "invalid-callback");
    return Response.redirect(dashboardUrl);
  }

  const resultUrl = (result: string) => parsedState.returnUrl
    ? appendInstagramResult(parsedState.returnUrl, result)
    : (() => { dashboardUrl.searchParams.set("instagram", result); return dashboardUrl; })();

  const clientId =
    process.env.INSTAGRAM_APP_ID ||
    process.env.INSTAGRAM_CLIENT_ID ||
    process.env.META_APP_ID;
  const clientSecret =
    process.env.INSTAGRAM_APP_SECRET ||
    process.env.INSTAGRAM_CLIENT_SECRET ||
    process.env.META_APP_SECRET;
  if (!clientId || !clientSecret) {
    dashboardUrl.searchParams.set("instagram", "missing-config");
    return Response.redirect(dashboardUrl);
  }

  // Only the stage is logged: provider and database errors can contain tokens.
  let stage = "access check";
  try {
    if (!(await canManageBusiness(parsedState.userId, parsedState.businessId))) {
      throw new Error("User can no longer manage this business");
    }

    const redirectUri = `${getBaseUrl(request)}/api/integrations/instagram/callback`;
    stage = "code exchange";
    const tokenRes = await fetch(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
        code,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok) {
      throw new Error(tokenData.error_message || tokenData.error || "Token exchange failed");
    }

    let accessToken = tokenData.access_token as string;
    stage = "long-lived token exchange";
    const longTokenRes = await fetch(
      `${LONG_LIVED_TOKEN_URL}?${new URLSearchParams({
        grant_type: "ig_exchange_token",
        client_secret: clientSecret,
        access_token: accessToken,
      }).toString()}`,
    );
    const longTokenData = await longTokenRes.json().catch(() => null);
    if (!longTokenRes.ok || !longTokenData?.access_token) {
      // The short-lived token dies within an hour and cannot be renewed, so never store it.
      throw new Error("Instagram long-lived token exchange failed");
    }
    accessToken = longTokenData.access_token;
    stage = "profile lookup";
    const profileRes = await fetch(
      `${PROFILE_URL}?${new URLSearchParams({
        fields: "user_id,username,account_type,profile_picture_url",
        access_token: accessToken,
      }).toString()}`,
    );
    const profile = await profileRes.json();
    if (!profileRes.ok) {
      throw new Error(profile.error?.message || "Instagram profile lookup failed");
    }

    // Without this, Meta never sends this account's messages to the webhook.
    stage = "webhook subscription";
    const subscribeRes = await fetch(
      `https://graph.instagram.com/v22.0/${profile.user_id || profile.id}/subscribed_apps?${new URLSearchParams({
        subscribed_fields: "messages",
        access_token: accessToken,
      }).toString()}`,
      { method: "POST" },
    );
    const subscribeData = await subscribeRes.json().catch(() => null);
    if (!subscribeRes.ok || subscribeData?.success !== true) {
      throw new Error(subscribeData?.error?.message || "Instagram webhook subscription failed");
    }

    stage = "saving";
    const existing = await prisma.business.findUnique({
      where: { id: parsedState.businessId },
      select: { botSettings: true },
    });

    await prisma.business.update({
      where: { id: parsedState.businessId },
      data: {
        instagram_page_id: String(profile.user_id || profile.id),
        instagram_access_token: accessToken,
        botSettings: {
          ...((existing?.botSettings as Record<string, unknown>) || {}),
          instagram: true,
          instagramConnected: true,
          instagramUsername: profile.username || "",
          instagramProfilePicture: profile.profile_picture_url || "",
        },
      },
    });

    return Response.redirect(resultUrl("connected"));
  } catch {
    console.error("Instagram callback failed at:", stage);
    return Response.redirect(resultUrl("failed"));
  }
}
