const BOT_INSTAGRAM_WEBHOOK_URL =
  process.env.INSTAGRAM_BOT_WEBHOOK_URL || 'https://tuxman.tail69b94e.ts.net/webhook/instagram'

async function forwardInstagramWebhook(request: Request) {
  const incomingUrl = new URL(request.url)
  const targetUrl = new URL(BOT_INSTAGRAM_WEBHOOK_URL)
  targetUrl.search = incomingUrl.search

  const method = request.method
  const hasBody = !['GET', 'HEAD'].includes(method)

  let body: ArrayBuffer | undefined
  if (hasBody) {
    body = await request.arrayBuffer()
  }

  const headers = new Headers()
  headers.set('Content-Type', 'application/json')
  const signature = request.headers.get('x-hub-signature-256')
  if (signature) headers.set('x-hub-signature-256', signature)

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      redirect: 'manual',
    })
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: upstream.headers,
    })
  } catch (error) {
    console.error('Instagram webhook forward error:', error)
    return Response.json({ error: 'Instagram webhook forwarding failed.' }, { status: 502 })
  }
}

export const GET = forwardInstagramWebhook
export const POST = forwardInstagramWebhook
export const PUT = forwardInstagramWebhook
export const PATCH = forwardInstagramWebhook
export const DELETE = forwardInstagramWebhook
export const HEAD = forwardInstagramWebhook
