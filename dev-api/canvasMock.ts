// Dev-only stand-in for a school's Canvas, for `npm run dev:ext` (added only by vite.ext.config.ts).
// Answers /api/v1/users/self and /api/v1/planner/items on the dev server's own origin with fixture data
// shaped like the real API (two pages, a submitted item, a quiz, an ungraded page, the "while(1);" prefix).
// POST /api/v1/_mock { signedIn: boolean } flips between signed in and answering 401.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

const DAY = 86_400_000
const PREFIX = 'while(1);'

type Item = Record<string, unknown>

function assignment(id: number, title: string, course: string, dueAt: Date, extra: Item = {}): Item {
  return {
    context_type: 'Course',
    course_id: 100,
    context_name: course,
    plannable_id: id,
    plannable_type: 'assignment',
    plannable_date: dueAt.toISOString(),
    submissions: { submitted: false, excused: false, graded: false, late: false, missing: false, needs_grading: false, has_feedback: false },
    planner_override: null,
    html_url: `/courses/100/assignments/${id}`,
    plannable: { id, title, course_id: 100, assignment_id: null, points_possible: 20, due_at: dueAt.toISOString() },
    ...extra,
  }
}

/** Two pages of planner items, due relative to `now` so they are always in the future. */
export function mockPages(now: Date): Item[][] {
  const at = (days: number, hour: number) => {
    const d = new Date(now.getTime() + days * DAY)
    d.setHours(hour, 0, 0, 0)
    return d
  }
  const page1: Item[] = [
    assignment(9001, 'Problem set 5', 'ECON 101', at(2, 23)),
    assignment(9002, 'Lab report 3', 'BIO 210', at(4, 9)),
    assignment(9003, 'Reading response 2', 'ENG 120', at(1, 12), { submissions: { submitted: true, excused: false, graded: false } }),
    {
      context_type: 'Course',
      course_id: 100,
      context_name: 'ECON 101',
      plannable_id: 7001,
      plannable_type: 'quiz',
      plannable_date: at(5, 20).toISOString(),
      submissions: false,
      planner_override: null,
      html_url: '/courses/100/quizzes/7001',
      plannable: { id: 7001, title: 'Chapter 4 quiz', course_id: 100, assignment_id: 9004, points_possible: 10, due_at: at(5, 20).toISOString() },
    },
    {
      context_type: 'Course',
      course_id: 100,
      context_name: 'BIO 210',
      plannable_id: 8001,
      plannable_type: 'wiki_page',
      plannable_date: at(3, 8).toISOString(),
      submissions: false,
      planner_override: null,
      html_url: '/courses/100/pages/week-3-notes',
      plannable: { title: 'Week 3 notes', course_id: 100 },
    },
  ]
  const page2: Item[] = [
    assignment(9005, 'Essay draft', 'ENG 120', at(9, 23)),
    assignment(9006, 'Midterm project proposal', 'HIST 140', at(14, 17)),
    assignment(9007, 'Problem set 6', 'ECON 101', at(16, 23)),
  ]
  return [page1, page2]
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v)
  res.end((status === 200 ? PREFIX : '') + JSON.stringify(body))
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return null
  }
}

export function canvasMock(): Plugin {
  let signedIn = true
  return {
    name: 'unstuck-canvas-mock',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
        const path = url.pathname
        if (!path.startsWith('/api/v1/')) return next()
        if (path === '/api/v1/_mock' && req.method === 'POST') {
          void readJson(req).then((b) => {
            if (typeof b === 'object' && b !== null && typeof (b as { signedIn?: unknown }).signedIn === 'boolean') {
              signedIn = (b as { signedIn: boolean }).signedIn
              send(res, 201, { signedIn })
            } else send(res, 400, { error: 'signedIn must be true or false' })
          })
          return
        }
        if (req.method !== 'GET') return next()
        if (path !== '/api/v1/users/self' && path !== '/api/v1/planner/items') return next()
        if (!signedIn) {
          return send(res, 401, { status: 'unauthenticated', errors: [{ message: 'user authorization required' }] }, { 'WWW-Authenticate': 'Bearer realm="canvas-lms"' })
        }
        if (path === '/api/v1/users/self') {
          return send(res, 200, { id: 1234, name: 'Sam Rivera', short_name: 'Sam', sortable_name: 'Rivera, Sam', first_name: 'Sam' })
        }
        const pages = mockPages(new Date())
        const n = Math.min(pages.length, Math.max(1, Number(url.searchParams.get('page')) || 1))
        const headers: Record<string, string> = {}
        if (n < pages.length) {
          const next = new URL(url.href)
          next.searchParams.set('page', String(n + 1))
          headers.Link = `<${next.origin}${next.pathname}${next.search}>; rel="next"`
        }
        send(res, 200, pages[n - 1], headers)
      })
    },
  }
}
