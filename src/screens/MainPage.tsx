// The one page: header (name, date, numbers, Setup), deadline pills, the view switch, then the view.
import { useRoute, viewForRoute } from '../lib/router'
import { HistoryView } from '../features/history/HistoryView'
import { AppHeader } from '../features/header/AppHeader'
import { ScheduleView } from '../features/schedule/ScheduleView'
import { TasksView } from '../features/tasks/TasksView'
import { CanvasBanner } from '../features/sync/CanvasBanner'
import { WaitingBanner } from '../features/sync/WaitingBanner'
import { useCanvasAutoCheck } from '../features/sync/useCanvasAutoCheck'
import { FreePeriodCard } from '../features/freeperiod/FreePeriodCard'
import { RecapHost } from '../features/recap/RecapHost'
import { Tabs } from '../ui'

const ITEMS = [
  { id: 'schedule', label: 'Schedule', href: '#/today' },
  { id: 'tasks', label: 'All tasks', href: '#/tasks' },
  { id: 'history', label: 'History & backup', href: '#/history' },
]

function MainPage() {
  const view = viewForRoute(useRoute())
  useCanvasAutoCheck()
  return (
    <>
      <FreePeriodCard />
      <AppHeader />
      <div className="hdr-views">
        <Tabs ariaLabel="Views" current={view} items={ITEMS} />
      </div>
      <CanvasBanner />
      <WaitingBanner />
      {view === 'tasks' ? <TasksView /> : view === 'history' ? <HistoryView /> : <ScheduleView />}
      <RecapHost />
    </>
  )
}

export { MainPage }
export default MainPage
