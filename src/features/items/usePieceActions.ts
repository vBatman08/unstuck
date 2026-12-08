// Everything a user can do to one piece, with a toast and Undo for each. Shared by the to-do list,
// the piece menu, the Next up card and the focus view.
import { useMemo } from 'react'
import type { AppState, ISODate } from '../../types'
import { dateOf, fmtMin } from '../../engine/time'
import { navigate } from '../../lib/router'
import { useNow, useStore } from '../../store'
import { useToast } from '../../ui'
import { pieceName, planCheckOff, planCheckOffAll, shouldFinishChunk } from './pieces'
import type { Piece } from './pieces'
import { endTimerForPiece as endTimerFor } from '../today/sessionTarget'

const loggedOn = (state: AppState, chunkId: string, date: ISODate): number =>
  state.workLog.reduce((n, w) => (w.chunkId === chunkId && w.date === date ? n + w.minutes : n), 0)

export interface PieceActions {
  checkOff: (piece: Piece) => void
  /** Check off several homework pieces with one toast and one Undo. */
  checkOffAll: (pieces: Piece[]) => void
  /** Log minutes, more to do. Chunks only. */
  logMore: (piece: Piece, minutes: number) => void
  /** Log minutes and finish the chunk (or check off the homework). */
  logAndFinish: (piece: Piece, minutes: number) => void
  /** "Done" in focus view: finish if the minutes cover what is left, otherwise just log. */
  done: (piece: Piece, minutes: number) => void
  finishTask: (piece: Piece) => void
  needMore: (piece: Piece) => void
  notToday: (piece: Piece, plannedMin: number) => void
  nothingAssigned: (piece: Piece) => void
  openTask: (piece: Piece) => void
}

export function usePieceActions(): PieceActions {
  const act = useStore((s) => s.act)
  const toast = useToast()
  const now = useNow()
  const today = dateOf(now)

  return useMemo(() => {
    const undoable = (message: string, undo: () => void) => toast.show(message, { action: { label: 'Undo', onClick: undo } })
    const ahead = (piece: Piece) => (piece.date > today ? ' Counted as work done today.' : '')

    /** Undo for logged chunk time: remove today's entries, then put back what was there before. */
    const undoLog = (chunkId: string, priorMin: number) => () => {
      act.undoWork({ date: today, chunkId })
      if (priorMin > 0) act.logChunkTime({ chunkId, minutes: priorMin, date: today })
    }

    const finishHomework = (piece: Piece, minutes: number) => {
      if (piece.courseId === undefined) return
      const { courseId, date } = piece
      act.completeHomework({ courseId, date, minutes })
      undoable(`Checked off ${pieceName(piece)}${minutes > 0 ? `, ${fmtMin(minutes)} logged` : ''}.${ahead(piece)}`, () =>
        act.undoWork({ date, homeworkCourseId: courseId }),
      )
    }

    const log = (piece: Piece, minutes: number, finish: boolean) => {
      const chunkId = piece.chunkId
      if (chunkId === undefined) return
      const prior = loggedOn(useStore.getState().state, chunkId, today)
      if (finish) act.completeChunk({ chunkId, minutes, date: today })
      else act.logChunkTime({ chunkId, minutes, date: today })
      const text = finish
        ? `Finished ${pieceName(piece)}${minutes > 0 ? `, ${fmtMin(minutes)} logged` : ''}.`
        : `Logged ${fmtMin(minutes)} on ${pieceName(piece)}.`
      undoable(text + ahead(piece), undoLog(chunkId, prior))
    }

    return {
      checkOff(piece) {
        const plan = planCheckOff(piece, today)
        if (!plan) return
        endTimerFor(piece)
        if (plan.type === 'completeHomework') return finishHomework(piece, plan.minutes)
        const chunkId = plan.chunkId
        const prior = loggedOn(useStore.getState().state, chunkId, today)
        if (plan.type === 'completeChunk') {
          act.completeChunk({ chunkId, date: today })
          undoable(`Finished ${pieceName(piece)}.${ahead(piece)}`, undoLog(chunkId, prior))
        } else {
          act.logChunkTime({ chunkId, minutes: plan.minutes, date: today })
          undoable(`Logged ${fmtMin(plan.minutes)} on ${pieceName(piece)}.${ahead(piece)}`, undoLog(chunkId, prior))
        }
      },
      checkOffAll(pieces) {
        const done = planCheckOffAll(pieces, today)
        let total = 0
        for (const d of done) {
          act.completeHomework({ courseId: d.courseId, date: d.date, minutes: d.minutes })
          total += d.minutes
        }
        if (done.length === 0) return
        pieces.forEach((p) => endTimerFor(p))
        undoable(
          `Checked off homework for ${done.length} ${done.length === 1 ? 'class' : 'classes'}${total > 0 ? `, ${fmtMin(total)} logged` : ''}.${ahead(pieces[0])}`,
          () => done.forEach((d) => act.undoWork({ date: d.date, homeworkCourseId: d.courseId })),
        )
      },
      logMore: (piece, minutes) => {
        if (minutes <= 0) return
        endTimerFor(piece)
        log(piece, minutes, false)
      },
      logAndFinish(piece, minutes) {
        endTimerFor(piece)
        if (piece.kind === 'homework') finishHomework(piece, minutes)
        else log(piece, minutes, true)
      },
      done(piece, minutes) {
        endTimerFor(piece)
        if (piece.kind === 'homework') finishHomework(piece, minutes)
        else log(piece, minutes, shouldFinishChunk(piece, minutes))
      },
      finishTask(piece) {
        const task = useStore.getState().state.tasks.find((t) => t.id === piece.taskId)
        if (!task) return
        endTimerFor(piece, task.chunks.map((c) => c.id))
        const open = task.chunks.filter((c) => !c.done).map((c) => c.id)
        act.finishTask({ taskId: task.id, date: today })
        undoable(`Marked ${task.title} finished.`, () => open.forEach((chunkId) => act.uncompleteChunk({ chunkId })))
      },
      needMore(piece) {
        const { taskId, chunkId } = piece
        if (taskId === undefined || chunkId === undefined) return
        const task = useStore.getState().state.tasks.find((t) => t.id === taskId)
        const prev = task?.chunks.find((c) => c.id === chunkId)?.estMin
        act.needMoreTime({ chunkId, minutes: 15 })
        undoable(`Added 15m to ${pieceName(piece)}.`, () => {
          if (prev !== undefined) act.updateChunk({ taskId, chunkId, patch: { estMin: prev } })
        })
      },
      notToday(piece, plannedMin) {
        const taskId = piece.taskId
        if (taskId === undefined) return
        endTimerFor(piece, useStore.getState().state.tasks.find((t) => t.id === taskId)?.chunks.map((c) => c.id))
        const before = useStore.getState().state
        const prevStart = before.tasks.find((t) => t.id === taskId)?.startOn
        act.pushTask({ taskId, today, minutes: plannedMin })
        const added = useStore.getState().state.pushLog.filter((e) => !before.pushLog.includes(e))
        undoable(`Moved ${piece.title} to tomorrow. ${fmtMin(plannedMin)} counts as pushed.`, () => {
          const cur = useStore.getState().state
          act.replaceAll({
            ...cur,
            tasks: cur.tasks.map((t) => {
              if (t.id !== taskId) return t
              if (prevStart !== undefined) return { ...t, startOn: prevStart }
              const { startOn: _drop, ...rest } = t
              return rest
            }),
            pushLog: cur.pushLog.filter((e) => !added.includes(e)),
          })
        })
      },
      nothingAssigned(piece) {
        if (piece.courseId === undefined) return
        endTimerFor(piece)
        const { courseId, date } = piece
        act.noHomework({ courseId, date })
        undoable(`Marked ${pieceName(piece)} as nothing assigned.`, () => act.undoWork({ date, homeworkCourseId: courseId }))
      },
      openTask(piece) {
        if (piece.taskId !== undefined) navigate(`/tasks?open=${encodeURIComponent(piece.taskId)}`)
      },
    }
  }, [act, toast, today])
}
