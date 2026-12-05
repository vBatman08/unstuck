// Hidden developer affordance: ?demo=sample or ?demo=behind loads a demo plan at start-up when there are no tasks.
import { dateOf, nowLocal } from '../../engine/time'
import { useStore } from '../../store'
import { useInbox } from '../import/inbox'
import { buildBehindState, buildSampleState } from './sampleState'

export function loadDemoFromUrl(): void {
  if (typeof location === 'undefined') return
  const which = new URLSearchParams(location.search).get('demo')
  if (which !== 'sample' && which !== 'behind') return
  const { state, act } = useStore.getState()
  const dropParam = () => {
    const url = new URL(location.href)
    url.searchParams.delete('demo')
    history.replaceState(null, '', url)
  }
  if (state.tasks.length > 0) { dropParam(); return }
  const today = dateOf(nowLocal())
  act.replaceAll(which === 'sample' ? buildSampleState(today) : buildBehindState(today))
  useInbox.getState().clear()
  dropParam()
}
