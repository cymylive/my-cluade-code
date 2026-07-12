import { anthropicToOpenaiChat } from './zen/anthropicToOpenaiChat.js'
import { openaiChatToAnthropic } from './zen/openaiChatToAnthropic.js'
import { openaiChatStreamToAnthropic } from './zen/openaiChatStreamToAnthropic.js'
import type { AnthropicRequest } from './zen/types.js'

let zenProxy: ReturnType<typeof Bun.serve> | null = null

export function isZenApi(): boolean {
  const baseUrl = process.env.ANTHROPIC_BASE_URL || ''
  return baseUrl.includes('opencode.ai/zen')
}

export function ensureZenProxy(): number {
  if (zenProxy) return zenProxy.port

  const zenBaseUrl = process.env.ANTHROPIC_BASE_URL?.replace(/\/+$/, '') || 'https://opencode.ai/zen/v1'
  const apiKey = process.env.ANTHROPIC_AUTH_TOKEN || ''

  zenProxy = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(req) {
      const url = new URL(req.url)
      if (url.pathname === '/health') return Response.json({ status: 'ok' })

      if (req.method !== 'POST' || !url.pathname.endsWith('/messages')) {
        return Response.json({ error: 'Not Found' }, { status: 404 })
      }

      let body: AnthropicRequest
      try { body = (await req.json()) as AnthropicRequest }
      catch {
        return Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'Invalid JSON' } }, { status: 400 })
      }

      const isStream = body.stream === true
      const openaiBody = anthropicToOpenaiChat(body)
      const upstreamUrl = `${zenBaseUrl}/chat/completions`

      try {
        const upstream = await fetch(upstreamUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify(openaiBody),
        })

        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => '')
          return Response.json({ type: 'error', error: { type: 'api_error', message: `Upstream HTTP ${upstream.status}: ${errText.slice(0, 500)}` } }, { status: upstream.status })
        }

        if (isStream) {
          if (!upstream.body) return Response.json({ type: 'error', error: { type: 'api_error', message: 'No body' } }, { status: 502 })
          const anthropicStream = openaiChatStreamToAnthropic(upstream.body, body.model)
          return new Response(anthropicStream, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
          })
        }

        const json = await upstream.json()
        return Response.json(openaiChatToAnthropic(json, body.model))
      } catch (err) {
        return Response.json({ type: 'error', error: { type: 'api_error', message: err instanceof Error ? err.message : String(err) } }, { status: 502 })
      }
    },
  })

  return zenProxy.port
}

export function stopZenProxy(): void {
  zenProxy?.stop(true)
  zenProxy = null
}
