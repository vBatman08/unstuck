// Classic script, first thing in <head>: set the theme on <html> before first paint so a dark
// theme never flashes white. Reads only the theme name and christmasOff from the saved plan.
// Christmas (2026-12-01 to 2026-12-31) mirrors src/ui/christmas.ts. Any error: do nothing.
(function () {
  try {
    var raw = localStorage.getItem('unstuck:v1')
    // First visit (nothing saved yet): carry on as the light theme, Christmas allowed.
    var settings = raw ? JSON.parse(raw).settings : { theme: 'light' }
    var theme = settings.theme
    var known = ['auto', 'light', 'dark', 'dusk', 'forest', 'paper', 'high-contrast']
    if (known.indexOf(theme) === -1) return
    var d = new Date()
    var pad = function (n) { return (n < 10 ? '0' : '') + n }
    var today = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    if (today >= '2026-12-01' && today <= '2026-12-31' && settings.christmasOff !== true && theme !== 'high-contrast') {
      var dark = theme === 'auto' ? window.matchMedia('(prefers-color-scheme: dark)').matches : ['dark', 'dusk', 'forest'].indexOf(theme) !== -1
      theme = dark ? 'christmas-dark' : 'christmas'
    }
    document.documentElement.setAttribute('data-theme', theme)
  } catch {
    /* leave the default */
  }
})()
