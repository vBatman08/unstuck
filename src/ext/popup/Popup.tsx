// The toolbar popup: today's to-do rows with check circles, one summary line, "Open full plan".
// Same store and same check-off action as the Today card (Undo toast included). No menus, no timer.
import { useEffect, useMemo } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useWaiting } from '../../features/import/inbox'
import { groupHomework } from '../../features/items/groupPieces'
import { HomeworkGroupRow, ItemRow } from '../../features/items/ItemRow'
import { pieceMeta, pieceName, pieceRowTitle } from '../../features/items/pieces'
import type { Piece } from '../../features/items/pieces'
import { usePieceActions } from '../../features/items/usePieceActions'
import { clearFocusSession, sessionLine, useFocusSession } from '../../features/today/focusSession'
import { resolveSessionPiece } from '../../features/today/sessionTarget'
import { dateOf } from '../../engine/time'
import { useMessages, useNow, useSchedule, useStore } from '../../store'
import { applyTheme, Button, CheckCircle, setCheckBurstEnabled, ToastHost, useEffectiveTheme } from '../../ui'

// No snowflake burst in the small popup.
setCheckBurstEnabled(false)
import { extApi } from '../browser'
import { buildPopupModel, doneLine, earlierLine } from './popupModel'
import './popup.css'

/** Open the full app in a tab and close the popup. Falls back to a plain link in an ordinary tab. */
function openPlan(): void {
  const api = extApi()
  if (api) {
    api.openTab(api.pageUrl('newtab.html'))
    window.close()
  } else {
    location.href = './newtab.html'
  }
}

export function Popup() {
  const state = useStore((s) => s.state)
  const now = useNow()
  const schedule = useSchedule()
  const messages = useMessages()
  const actions = usePieceActions()
  const theme = useEffectiveTheme()
  const waiting = useWaiting().length
  const { session, nowMs } = useFocusSession()

  useEffect(() => applyTheme(theme), [theme])

  const today = dateOf(now)
  const inPlan = useMemo(() => (session ? resolveSessionPiece(state, schedule, session, today) !== undefined : false), [session, state, schedule, today])

  const model = useMemo(() => buildPopupModel(state, schedule, messages, now), [state, schedule, messages, now])

  const entries = useMemo(() => (model.kind === 'plan' ? groupHomework(model.pieces) : []), [model])
  const row = (p: Piece) => {
    const m = pieceMeta(p)
    return (
      <ItemRow
        key={p.key}
        late={p.late}
        lead={<CheckCircle checked={false} onChange={() => actions.checkOff(p)} label={`Mark ${pieceName(p)} done`} />}
        tag={p.courseName ? { name: p.courseName, color: p.courseColor ?? 0 } : undefined}
        title={pieceRowTitle(p)}
        meta={[m.length]}
      />
    )
  }

  return (
    <div className="px-popup">
      <div className="px-scroll">
        {session ? (
          <section className="px-focus" aria-label="Focus timer">
            <p className="px-focus-text">{sessionLine(session, nowMs)}</p>
            <Button variant="secondary" size="tiny" onClick={inPlan ? openPlan : clearFocusSession}>
              {inPlan ? 'Open' : 'Stop timer'}
            </Button>
          </section>
        ) : null}
        {model.kind === 'setup' ? (
          <section className="px-setup" aria-label="Unstuck">
            <p className="px-text">{model.message}</p>
            <Button onClick={openPlan}>Open Unstuck</Button>
          </section>
        ) : (
          <section aria-label="Today">
            <header className="px-head">
              <h1 className="px-title">{model.heading}</h1>
              <Button variant="secondary" size="tiny" onClick={openPlan}>
                Open full plan
              </Button>
            </header>
            <p className="px-muted">{model.summary}</p>

            {model.pieces.length > 0 ? (
              <>
                <h2 className="px-sec">To do</h2>
                <ul className="it-rows" aria-label="To do today">
                  {entries.map((e) =>
                    e.type === 'piece' ? (
                      row(e.piece)
                    ) : (
                      <HomeworkGroupRow key={e.key} group={e} onCheckAll={() => actions.checkOffAll(e.pieces)}>
                        {e.pieces.map(row)}
                      </HomeworkGroupRow>
                    ),
                  )}
                </ul>
              </>
            ) : (
              <p className="px-text px-empty">{model.emptyText}</p>
            )}

            {waiting > 0 ? (
              <button type="button" className="px-link" onClick={openPlan}>
                <span className="px-clamp">{waiting} waiting from Canvas</span>
              </button>
            ) : null}
            {model.earlierCount > 0 ? (
              <button type="button" className="px-link" onClick={openPlan}>
                {earlierLine(model.earlierCount)}
              </button>
            ) : null}
            {model.warning ? (
              <button type="button" className="px-link px-link--warn" onClick={openPlan}>
                <TriangleAlert aria-hidden="true" />
                <span className="px-clamp">{model.warning}</span>
              </button>
            ) : null}
            {model.doneCount > 0 ? <p className="px-muted px-done">{doneLine(model.doneCount)}</p> : null}
          </section>
        )}
      </div>
      <ToastHost />
    </div>
  )
}
