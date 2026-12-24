import { prisma } from '@/lib/prisma'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

/** Daily Vercel cron target: one trivial query keeps the Supabase project from pausing. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401, headers: noStore })
  }

  try {
    await prisma.$queryRaw`SELECT 1`
    return new Response(null, { status: 204, headers: noStore })
  } catch (error) {
    console.error('keepalive failed', error)
    return new Response('Keepalive failed', { status: 500, headers: noStore })
  }
}
