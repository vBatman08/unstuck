// History & backup view: the planner's "Past days" table (stacked rows on phones), then the backup card.
import { useMemo } from 'react'
import { dayHistory } from '../../engine/schedule'
import { dateOf, fmtDate, fmtMin } from '../../engine/time'
import { useNow, useStore } from '../../store'
import { Card } from '../../ui'
import { pushedLabel } from '../plan/planLogic'
import { DataCard } from '../settings/DataCard'
import './history.css'

const BIG = 45

export function HistoryView() {
  const state = useStore((s) => s.state)
  const now = useNow()
  const list = useMemo(() => dayHistory(state, dateOf(now)), [state, now])
  const what = (h: (typeof list)[number]) => h.pushed.map((p) => `${pushedLabel(state, p)}, ${fmtMin(p.minutes)}`).join(' · ')
  const pushedCell = (min: number) =>
    min >= BIG ? (
      <span className="hist-big">
        {fmtMin(min)}
        <span className="hist-mark">High</span>
      </span>
    ) : (
      fmtMin(min)
    )
  return (
    <>
      <Card className="hist-card" as="section" aria-label="Past days">
        <h2 className="hist-title">Past days</h2>
        {list.length === 0 ? (
          <p className="hist-empty">Nothing yet. Each day shows up here once it's over.</p>
        ) : (
          <>
            <table className="hist-table">
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Planned</th>
                  <th scope="col">Done</th>
                  <th scope="col">Pushed</th>
                  <th scope="col">What got pushed</th>
                </tr>
              </thead>
              <tbody>
                {list.map((h) => (
                  <tr key={h.date}>
                    <td>{fmtDate(h.date)}</td>
                    <td>{fmtMin(h.plannedMin)}</td>
                    <td>{fmtMin(h.doneMin)}</td>
                    <td>{pushedCell(h.pushedMin)}</td>
                    <td className="hist-small">{what(h) || 'None'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="hist-list">
              {list.map((h) => (
                <li key={h.date}>
                  <div className="hist-row-head">
                    <span>{fmtDate(h.date)}</span>
                  </div>
                  <div className="hist-row-nums">
                    <span>Planned {fmtMin(h.plannedMin)}</span>
                    <span>Done {fmtMin(h.doneMin)}</span>
                    <span>Pushed {pushedCell(h.pushedMin)}</span>
                  </div>
                  {h.pushed.length > 0 ? <div className="hist-row-what">{what(h)}</div> : null}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      <DataCard />
    </>
  )
}
