# Store UI

The Revised Store screen that runs inside the stock HMI (Opera 12 / Presto) on the CMU150,
plus the files that package it and the tools used to drive it on a test unit.

The UI is plain ES5 JavaScript and CSS that Presto supports: no flexbox, grid, `var()`,
`calc()` or vendor prefixes. It talks to the store daemon over a WebSocket on
`127.0.0.1:2777` and draws a full-screen overlay (800×480) that is operated with the
Commander knob and the touchscreen.

## Layout

| Path | Contents |
|---|---|
| `webapp/controls.js` | The renderer: screens, controls, knob and touch navigation, daemon protocol |
| `webapp/rvp-ui.html` | Desktop preview of the store screens with sample data |
| `webapp/index.html` | Desktop host for `controls.js` with a live event log |
| `webapp/controls.testapp-reference.js` | The first, minimal renderer; kept as a reference for Presto-safe patterns |
| `webapp/test/` | Headless checks (`node ui/webapp/test/check11.js`, `check-sdk.js`) |
| `deploy/` | What ships in the store package: the HMI injector (`developer_mode_GuiConfig.js`), `sdk.js`, `hmi.json`, the SM service entries, the manifest, and the scripts that build the package |
| `deploy/u.sh`, `deploy/rvp-helpers.js` | Test-unit driver (see below) |
| `design/` | Logo and UI-kit mockups; not shipped |
| `tools/ws-client.js` | Minimal WebSocket client for poking the daemon by hand (Node 22+) |

## Knob keys

While the store is open it captures these keys, so the stock HMI does not act on them too:

| Input | keyCode | Action |
|---|---|---|
| Rotate clockwise, right, down | 77, 39, 40 | Next control |
| Rotate counter-clockwise, left, up | 78, 37, 38 | Previous control |
| Press | 13 | Activate |
| Back | 8 | Back, or close the store |

Closing the store releases the keys back to the HMI.

## Building

`deploy/mk-store-pkg.sh` assembles the package source (manifest and payload) and the dev
catalog. Build the daemon first; see the repository README.

## Driving a test unit

`deploy/u.sh` runs commands against a unit in Developer mode over SSH (port 36000, key-only).
The `js` and `helpers` commands also need the `cmu-re-dev-bridge` package.

```sh
u.sh js '<code>'    # evaluate JavaScript in the HMI page
u.sh helpers        # load rvp-helpers.js (window.__rvp: cards, go, open, press, act, confirm)
u.sh ctl '<line>'   # send a raw line to the daemon's control FIFO
u.sh shot <name>    # take a screenshot of the unit's screen
u.sh sh '<cmd>'     # run a shell command on the unit
```

Set `CMU_KEY` and `CMU_HOST` in a git-ignored `deploy/local.env`.

Never reload the HMI page (`location.reload()`): the unit reboots about a minute later.
`u.sh js` refuses it. Restart with the SafeReboot D-Bus call instead.
