// Classic script, first thing in <head>: set the saved theme on <html> before first paint so a dark
// theme never flashes white. Reads only the theme name from the saved plan. Any error: do nothing.
(function () {
  try {
    var raw = localStorage.getItem('unstuck:v1')
    if (!raw) return
    var theme = JSON.parse(raw).settings.theme
    var known = ['auto', 'light', 'dark', 'dusk', 'forest', 'paper', 'high-contrast']
    if (known.indexOf(theme) !== -1) document.documentElement.setAttribute('data-theme', theme)
  } catch {
    /* leave the default */
  }
})()
