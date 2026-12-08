// Unstuck extension: background service worker. A plain classic script (no imports, no build step).
// The pages write the reminder queue to chrome.storage.local['reminders:queue'] as
//   { v: 1, items: [{ tag, atMs, title, body, url? }] }
// This worker keeps one alarm per future item (named "r:<tag>") and shows a notification when an alarm
// goes off (once per tag, remembered in 'reminders:fired'), so reminders arrive with no Unstuck tab open (Chrome must be running).
// Every listener is registered at the top level, synchronously, as Manifest V3 requires.
// Mirrored by src/features/reminders/queue.ts (parseStored). Tested in src/ext/background.test.ts.
(function () {
  'use strict'

  var KEY = 'reminders:queue'
  var FIRED = 'reminders:fired'
  var PREFIX = 'r:'
  var LATE_MS = 10 * 60 * 1000
  var EARLY_MS = 60 * 1000
  var REPEAT_MS = 12 * 3600 * 1000
  var KEEP_MS = 48 * 3600 * 1000
  var ICON = 'icon-128.png'

  // Run a step; one failure never stops the rest.
  function safe(fn) {
    try {
      return fn()
    } catch {
      return undefined
    }
  }

  // Swallow chrome.runtime.lastError after a callback-style call.
  function quiet() {
    safe(function () {
      return chrome.runtime && chrome.runtime.lastError
    })
  }

  // Only a well-formed queue is used. Bad items are skipped; a bad whole value gives an empty list.
  function parse(value) {
    var out = []
    if (!value || typeof value !== 'object' || value.v !== 1 || !Array.isArray(value.items)) return out
    for (var i = 0; i < value.items.length; i++) {
      var it = value.items[i]
      if (!it || typeof it !== 'object') continue
      if (typeof it.tag !== 'string' || it.tag === '') continue
      if (typeof it.atMs !== 'number' || !isFinite(it.atMs)) continue
      if (typeof it.title !== 'string' || typeof it.body !== 'string') continue
      out.push({ tag: it.tag, atMs: it.atMs, title: it.title, body: it.body, url: typeof it.url === 'string' ? it.url : '' })
    }
    return out
  }

  // Read the queue, then hand the parsed items on. Never throws.
  function readQueue(cb) {
    var done = false
    function finish(items) {
      if (done) return
      done = true
      safe(function () {
        cb(items)
      })
    }
    try {
      chrome.storage.local.get(KEY, function (r) {
        quiet()
        finish(parse(r && r[KEY]))
      })
    } catch {
      finish([])
    }
  }

  // Notifications already shown: { [tag]: { atMs, url } }. Written BEFORE a notification is created, so a
  // rebuilt queue never shows the same one twice, and a click can find its page after the queue moved on.
  function readState(cb) {
    var done = false
    function finish(items, fired) {
      if (done) return
      done = true
      safe(function () {
        cb(items, fired)
      })
    }
    try {
      chrome.storage.local.get([KEY, FIRED], function (r) {
        quiet()
        var f = r && r[FIRED]
        finish(parse(r && r[KEY]), f && typeof f === 'object' && !Array.isArray(f) ? f : {})
      })
    } catch {
      finish([], {})
    }
  }

  function writeFired(fired, cb) {
    var finished = false
    function next() {
      if (finished) return
      finished = true
      safe(cb)
    }
    try {
      var o = {}
      o[FIRED] = fired
      chrome.storage.local.set(o, function () {
        quiet()
        next()
      })
    } catch {
      next()
    }
  }

  // Already shown? A tag may show again when its new time is more than 12 hours after the shown one
  // (undated tags such as block:<id> repeat weekly; dated tags like recap:<date> are new tags anyway).
  function isFired(fired, item) {
    var e = fired[item.tag]
    return !!e && typeof e.atMs === 'number' && item.atMs - e.atMs <= REPEAT_MS
  }

  // One in-worker queue for every read-modify-write of the fired map, so two alarms (or an alarm and the
  // prune) never overwrite each other. Only an ordering aid within one worker lifetime; nothing relies on it
  // surviving a restart. A step MUST call resolve on every path or the chain stalls.
  var chain = Promise.resolve()
  function locked(step) {
    chain = chain.then(function () {
      return new Promise(function (resolve) {
        try {
          step(resolve)
        } catch {
          resolve()
        }
      })
    })
  }

  function permitted(cb) {
    try {
      chrome.permissions.contains({ permissions: ['notifications'] }, function (ok) {
        quiet()
        cb(ok === true)
      })
    } catch {
      cb(false)
    }
  }

  // Replace every "r:" alarm with one per item not yet shown: future ones at their time, ones at most
  // 10 minutes late in a second from now (so clearing never loses a due alarm). Late alarms are only made
  // when notifications can actually be shown, or the alarm would loop every second until it is 10 minutes late.
  function reschedule() {
    locked(function (resolve) {
      permitted(function (granted) {
        var canShow = granted && !!chrome.notifications
        readState(function (items, fired) {
          var now = Date.now()
          var pruned = false
          for (var k in fired) {
            if (!fired[k] || typeof fired[k].atMs !== 'number' || now - fired[k].atMs > KEEP_MS) {
              delete fired[k]
              pruned = true
            }
          }
          function alarms() {
            var finished = false
            function end() {
              if (finished) return
              finished = true
              resolve()
            }
            try {
              chrome.alarms.getAll(function (all) {
                quiet()
                safe(function () {
                  for (var i = 0; i < (all || []).length; i++) {
                    var name = all[i] && all[i].name
                    if (typeof name === 'string' && name.indexOf(PREFIX) === 0) safe(function () { chrome.alarms.clear(name) })
                  }
                  for (var j = 0; j < items.length; j++) {
                    var it = items[j]
                    if (isFired(fired, it)) continue
                    var when = it.atMs > now ? it.atMs : canShow && now - it.atMs <= LATE_MS ? Date.now() + 1000 : 0
                    if (when) safe(function () { chrome.alarms.create(PREFIX + it.tag, { when: when }) })
                  }
                })
                end()
              })
            } catch {
              end()
            }
          }
          if (!pruned) return alarms()
          // Prune from a fresh read taken inside the lock (this read is that fresh read), never an older map.
          writeFired(fired, alarms)
        })
      })
    })
  }

  function onAlarm(alarm) {
    var name = alarm && alarm.name
    if (typeof name !== 'string' || name.indexOf(PREFIX) !== 0) return reschedule()
    var tag = name.slice(PREFIX.length)
    readState(function (items, fired) {
      var item = null
      for (var i = 0; i < items.length; i++) if (items[i].tag === tag) item = items[i]
      var now = Date.now()
      // Not in the queue, already shown, too late (a packed Chrome delays a 1 s alarm to about 30 s, so allow
      // a minute over), or moved later under the same tag: show nothing.
      if (!item || isFired(fired, item) || now - item.atMs > LATE_MS + 60000 || item.atMs - now > EARLY_MS) return reschedule()
      permitted(function (ok) {
        if (!ok) return reschedule()
        locked(function (resolve) {
          // Read the map again inside the lock, right before writing.
          readState(function (_items, fresh) {
            if (isFired(fresh, item)) {
              resolve()
              return reschedule()
            }
            fresh[item.tag] = { atMs: item.atMs, url: item.url || '' }
            writeFired(fresh, function () {
              safe(function () {
                if (chrome.notifications) {
                  chrome.notifications.create(item.tag, { type: 'basic', iconUrl: ICON, title: item.title, message: item.body }, quiet)
                }
              })
              resolve()
              reschedule()
            })
          })
        })
      })
    })
  }

  function onClicked(id) {
    readState(function (_items, fired) {
      var e = fired[id]
      var url = e && typeof e.url === 'string' ? e.url : ''
      safe(function () {
        chrome.tabs.create({ url: chrome.runtime.getURL('newtab.html') + url })
      })
      safe(function () {
        chrome.notifications.clear(id)
      })
    })
  }

  safe(function () {
    chrome.runtime.onInstalled.addListener(reschedule)
  })
  safe(function () {
    chrome.runtime.onStartup.addListener(reschedule)
  })
  safe(function () {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area === 'local' && changes && changes[KEY]) reschedule()
    })
  })
  safe(function () {
    chrome.alarms.onAlarm.addListener(onAlarm)
  })
  // chrome.notifications exists only once the optional permission is granted; listen for that too.
  safe(function () {
    if (chrome.notifications) chrome.notifications.onClicked.addListener(onClicked)
  })
  safe(function () {
    chrome.permissions.onAdded.addListener(function () {
      safe(function () {
        if (chrome.notifications) chrome.notifications.onClicked.addListener(onClicked)
      })
    })
  })
})()
