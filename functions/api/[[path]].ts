// Cloudflare Pages Function: every /api/* request. All logic lives in server/.
import { handle } from '../../server/app.ts'
import { createD1Store } from '../../server/store-d1.ts'
import type { Env } from '../../server/types.ts'

export const onRequest = (ctx: { request: Request; env: Env }): Promise<Response> =>
  handle(ctx.request, ctx.env, ctx.env.DB ? createD1Store(ctx.env.DB) : null)
