// Christmas decoration: gentle snow behind the page and a string of lights at the very top of it.
//   <Christmas />  mounted once in the app shell (website and new tab page, not the popup).
// Renders nothing unless a Christmas theme is the effective theme. Everything is aria-hidden and
// pointer-events none. With "reduce motion" on there is no snow and the lights stay still (ChristmasDecor.css).
import { useEffectiveTheme } from './useEffectiveTheme'
import { isChristmasTheme } from './christmas'
import './ChristmasDecor.css'

const FLAKES = Array.from({ length: 16 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 6 + ((i * 5) % 6),
  dur: 22 + ((i * 7) % 15),
  delay: -((i * 11) % 30),
  drift: ((i % 5) - 2) * 14,
}))

export function Christmas() {
  const theme = useEffectiveTheme()
  if (!isChristmasTheme(theme)) return null
  return (
    <>
      <div className="xmas-snow" aria-hidden="true">
        {FLAKES.map((f, i) => (
          <span
            key={i}
            className="xmas-flake"
            style={{
              left: `${f.left}%`,
              width: f.size,
              height: f.size,
              animationDuration: `${f.dur}s`,
              animationDelay: `${f.delay}s`,
              ['--drift' as string]: `${f.drift}px`,
            }}
          />
        ))}
      </div>
      <div className="xmas-lights" aria-hidden="true">
        <span className="xmas-bulbs xmas-bulbs--a" />
        <span className="xmas-bulbs xmas-bulbs--b" />
      </div>
    </>
  )
}
