import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  advanceSalonappySyncJob,
  getSalonappySyncJobStatus,
  startOrResumeSalonappySyncJob,
} from "@/lib/salonappy-sync";
import { NextResponse } from "next/server";

export const maxDuration = 10;

const BUSINESS_ID = "cmsg51y28000004l6hacg2plq";
const JOB_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function response(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function unauthorized() {
  return response(
    { code: "UNAUTHORIZED", message: "Yönetici yetkisi gerekli." },
    403,
  );
}

async function isAuthorized() {
  const session = await auth();
  if (!session) return false;
  if ((session.user as { role?: string } | undefined)?.role === "admin") {
    return true;
  }
  const userId = (session.user as { id?: string } | undefined)?.id;
  if (!userId) return false;
  const membership = await prisma.businessMembership.findFirst({
    where: { businessId: BUSINESS_ID, userId, status: "ACTIVE", role: "owner" },
    select: { id: true },
  });
  return Boolean(membership);
}

function originAllowed(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    return new Set([
      new URL(request.url).host,
      "aloyz.co",
      "www.aloyz.co",
      "localhost:3000",
    ]).has(originHost);
  } catch {
    return false;
  }
}

function failure() {
  return response(
    { code: "SYNC_UNAVAILABLE", message: "Senkron işlemi tamamlanamadı. Tekrar deneyin." },
    500,
  );
}

export function isActiveLeaseWithoutAdvance(
  before: { status: string; updatedAt: Date; leaseExpiresAt: Date | null },
  after: { updatedAt: Date; leaseExpiresAt: Date | null },
  now: Date,
) {
  return before.status === "running" &&
    before.leaseExpiresAt !== null &&
    before.leaseExpiresAt > now &&
    after.leaseExpiresAt !== null &&
    after.leaseExpiresAt > now &&
    before.updatedAt.getTime() === after.updatedAt.getTime();
}

async function readBoundedJson(request: Request): Promise<
  | { ok: true; value: unknown }
  | { ok: false; code: "BODY_TOO_LARGE" | "INVALID_BODY" }
> {
  if (!request.body) return { ok: false, code: "INVALID_BODY" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2048) {
        await reader.cancel();
        return { ok: false, code: "BODY_TOO_LARGE" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, code: "INVALID_BODY" };
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, code: "INVALID_BODY" };
  }
}

export async function POST(request: Request) {
  if (!originAllowed(request)) {
    return response({ code: "BAD_ORIGIN", message: "Geçersiz istek kaynağı." }, 403);
  }
  if (!(await isAuthorized())) return unauthorized();

  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 2048) {
    return response({ code: "BODY_TOO_LARGE", message: "İstek çok büyük." }, 413);
  }
  const contentType = request.headers.get("content-type")?.split(";")[0].trim();
  if (contentType !== "application/json") {
    return response({ code: "INVALID_CONTENT_TYPE", message: "JSON istek gerekli." }, 415);
  }

  const parsed = await readBoundedJson(request);
  if (!parsed.ok) {
    return parsed.code === "BODY_TOO_LARGE"
      ? response({ code: parsed.code, message: "İstek çok büyük." }, 413)
      : response({ code: parsed.code, message: "Geçersiz istek." }, 400);
  }
  const body = parsed.value;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return response({ code: "INVALID_BODY", message: "Geçersiz istek." }, 400);
  }
  const { action, jobId } = body as { action?: unknown; jobId?: unknown };
  if (action !== "start" && action !== "continue") {
    return response({ code: "INVALID_ACTION", message: "Geçersiz işlem." }, 400);
  }
  if (
    action === "continue" &&
    (typeof jobId !== "string" || !JOB_ID_PATTERN.test(jobId))
  ) {
    return response({ code: "INVALID_JOB_ID", message: "Geçersiz işlem kimliği." }, 400);
  }

  try {
    const job = action === "start"
      ? await startOrResumeSalonappySyncJob()
      : await getSalonappySyncJobStatus(jobId as string);
    const checkpoint = await prisma.salonappySyncJob.findFirst({
      where: { id: job.jobId, businessId: BUSINESS_ID },
      select: { status: true, updatedAt: true, leaseExpiresAt: true },
    });
    const advanced = await advanceSalonappySyncJob(job.jobId);
    const after = await prisma.salonappySyncJob.findFirst({
      where: { id: job.jobId, businessId: BUSINESS_ID },
      select: { updatedAt: true, leaseExpiresAt: true },
    });
    if (checkpoint && after && isActiveLeaseWithoutAdvance(checkpoint, after, new Date())) {
      return response({
        ...advanced,
        busy: true,
        retryAfterMs: 5000,
      }, 202);
    }
    return response(advanced);
  } catch {
    return failure();
  }
}

export async function GET(request: Request) {
  if (!(await isAuthorized())) return unauthorized();
  const jobId = new URL(request.url).searchParams.get("jobId");
  if (!jobId || !JOB_ID_PATTERN.test(jobId)) {
    return response({ code: "INVALID_JOB_ID", message: "Geçersiz işlem kimliği." }, 400);
  }
  try {
    return response(await getSalonappySyncJobStatus(jobId));
  } catch {
    return response({ code: "JOB_UNAVAILABLE", message: "İşlem durumu alınamadı." }, 404);
  }
}
