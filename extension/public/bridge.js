// Unstuck extension: website bridge. A classic content script that runs only on the Unstuck website.
// It does nothing unless the extension asked (chrome.storage.local['bridge:want'], under 10 minutes old).
// It reads at most one key of the page's storage, hands the value to the extension, and writes nothing
// to the page's storage. Nothing is sent anywhere else and nothing is logged.
// The same checks are mirrored, with tests, in src/ext/bridge/protocol.ts.
(function () {
  'use strict'

  var WANT = 'bridge:want'
  var PLAN = 'bridge:plan'
  var ACCOUNT = 'bridge:account'
  var TTL = 10 * 60 * 1000
  var SKEW = 60 * 1000
  var MESSAGE = 'Sent to the Unstuck extension. You can close this tab.'

  var store = null
  try {
    if (chrome && chrome.storage && chrome.storage.local && typeof chrome.storage.local.get === 'function') {
      store = chrome.storage.local
    }
  } catch {
    store = null
  }
  if (!store) return

  var startedAt = Date.now()

  function failed() {
    try {
      return !!(chrome.runtime && chrome.runtime.lastError)
    } catch {
      return true
    }
  }

  // A want counts only when it names a known thing and is fresh.
  function validWant(w, now) {
    if (!w || typeof w !== 'object') return null
    if (w.what !== 'plan' && w.what !== 'account') return null
    if (typeof w.at !== 'number' || !isFinite(w.at)) return null
    if (now - w.at > TTL || w.at > now + SKEW) return null
    return w.what
  }

  // Only a session that parses and has a non-empty token is handed over.
  function validSession(raw) {
    if (typeof raw !== 'string') return false
    try {
      var o = JSON.parse(raw)
      return !!o && typeof o === 'object' && typeof o.token === 'string' && o.token !== ''
    } catch {
      return false
    }
  }

  function readPage(key) {
    try {
      var v = localStorage.getItem(key)
      return typeof v === 'string' ? v : null
    } catch {
      return null
    }
  }

  function readWant(cb) {
    store.get(WANT, function (r) {
      if (failed()) return cb(null)
      cb(validWant(r && r[WANT], Date.now()))
    })
  }

  function notice() {
    try {
      var el = document.createElement('div')
      el.setAttribute('role', 'status')
      el.textContent = MESSAGE
      el.style.cssText =
        'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647;max-width:90vw;' +
        'padding:10px 16px;border-radius:8px;font:500 14px/1.4 system-ui,sans-serif;text-align:center;' +
        'background:#1f2937;color:#ffffff;border:1px solid rgba(255,255,255,0.45);box-shadow:0 2px 8px rgba(0,0,0,0.35)'
      document.body.appendChild(el)
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el)
      }, 8000)
    } catch {
      // no page to draw on: the hand-over has still happened
    }
  }

  function handOver(key, json) {
    var item = {}
    item[key] = { at: Date.now(), json: json }
    store.set(item, function () {
      if (failed()) return
      store.remove(WANT, function () {
        notice()
      })
    })
  }

  function watchAccount() {
    readWant(function (what) {
      if (what !== 'account' || Date.now() - startedAt > TTL) return
      var raw = readPage('unstuck:account')
      if (validSession(raw)) {
        handOver(ACCOUNT, raw)
        return
      }
      setTimeout(watchAccount, 1000)
    })
  }

  readWant(function (what) {
    if (what === 'plan') handOver(PLAN, readPage('unstuck:v1'))
    else if (what === 'account') watchAccount()
  })
})()
