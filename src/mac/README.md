# UnstuckCore (Mac app planning code)

`npm run build:mac` -> `dist-mac/unstuck-core.js`: one classic script (ES2020, no imports) that sets
`globalThis.UnstuckCore`. Every function takes strings and returns a JSON string; it never throws.
A failure is `{"error":"The plan is not valid JSON."}`. `state`, `base`, `local`, `remote`, `target`
and `keys` arguments are JSON text; `now` is `YYYY-MM-DDTHH:mm` (local). In results, `state` is a
JSON object (embedded); `undo` is an opaque string, pass it back unchanged. A result `state` never
has the rollover applied. Only the website and the Mac app's own saved copy keep that.

Target (the website's focus target): `{"kind":"chunk","chunkId":"k1"}` or
`{"kind":"homework","courseId":"c1","date":"2026-12-14"}`.

- `normalize(state)` -> `{"state":{...}}`
- `payload(state)` -> `{"state":{...}}` (no theme, supporter, feed urls: what is uploaded)
- `merge(base | "null", local, remote)` -> `{"state":{...}}`
- `same(a, b)` -> `{"same":true}`

## view(state, now)
```json
{"date":"2026-12-14","ended":false,"capacityMin":60,"doneMin":0,"plannedMin":60,
 "study":{"loggedMin":0,"totalMin":150},
 "entries":[
  {"type":"piece","piece":{"key":"2026-12-14|hw:c1|0","target":{"kind":"homework","courseId":"c1","date":"2026-12-14"},
   "title":"Homework","minutes":30,"partial":false,"lengthLabel":"30m","late":false,"courseName":"Econ",
   "color":{"bg":"#177540","fg":"#ffffff"},"start":"16:00","end":"16:30","timeLabel":"4:00pm-4:30pm"}},
  {"type":"piece","piece":{"key":"2026-12-14|k1|1","target":{"kind":"chunk","chunkId":"k1"},
   "title":"Econ essay: Outline","minutes":30,"partial":true,"lengthLabel":"30m","late":false,
   "courseName":"Econ","color":{"bg":"#177540","fg":"#ffffff"},"start":"16:30","end":"17:00",
   "timeLabel":"4:30pm-5:00pm","dueLabel":"finish by Dec 19"}}],
 "nextKey":"2026-12-14|hw:c1|0","doneCount":0,
 "blocks":[{"id":"b1","start":"16:00","end":"17:00"}]}
```
Two or more homework classes become one group entry (key `<date>|hw-group`):
`{"type":"group","key":"2026-12-14|hw-group","classes":2,"minutes":50,"timeLabel":"4:00pm-4:50pm","pieces":[...]}`
(`timeLabel` only when the pieces run back to back). `dueLabel` is "finish by Dec 19" or "was due Dec 19"
(with `late: true`). Optional fields are left out when empty. An ended day has `entries: []`, `nextKey: null`.

## resolve(state, now, target)
`{"piece":{...same piece as above...}}` or `{"piece":null}` (gone or done). A still-open chunk that
the plan does not place today comes back as a short piece of its own, so a running timer keeps its row.

## checkOff(state, now, keys)
`keys` is a JSON array of piece keys and/or group keys: `["2026-12-14|hw-group"]`.
```json
{"state":{...},"undo":"{\"v\":1,\"ops\":[...]}","message":"Checked off homework for 2 classes, 50m logged."}
```
Other messages: `Finished Econ essay, Outline.`, `Logged 30m on Econ essay, Outline.`,
`Checked off Econ homework, 30m logged.`, `Nothing to check off.` (unknown keys: state unchanged, undo still valid).

## undo(state, undoToken)
`{"state":{...}}`. Reverses only that action, so it is right after a merge in between.

## finish(state, now, target, minutes)
Logs the minutes and finishes (homework: already logged minutes today + `minutes`).
`{"state":{...},"undo":"...","message":"Finished Econ essay, Outline, 25m logged."}`

## notFinished(state, now, target, minutes, extendMin)
Never marks anything done. Chunk: logs `minutes`, keeps at least `extendMin` (or 10) open, adds today
time if it no longer fits. Homework: logs what leaves at least `extendMin` (or 5) open, the rest is `carryMin`.
```json
{"state":{...},"undo":"...","loggedMin":20,"carryMin":35,
 "message":"Logged 20m on Econ homework. 10m still open today. 35m is saved for when you finish."}
```
Chunk example message: `Logged 55m on Econ essay, Outline. 5m more added to it. Added 15m to today.`
(`undo` is extra to the spec.) When the day has no room (late evening) the state is still returned and
the message ends `There was no room to add time today.`
