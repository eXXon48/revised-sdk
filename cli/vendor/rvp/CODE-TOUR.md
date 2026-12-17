# Code tour

A map of the Revised Store sources: where to start reading and how a request flows through them.

## The three parts

| Part | Where | Runs on | Job |
|------|-------|---------|-----|
| `rvp` library | `src/` | build host and unit | The `.rvp` package format: pack, unpack, hash, sign-check, manifest rules |
| Daemon | `daemon/` | unit | Installs, updates and removes packages; talks to the HMI over a local WebSocket |
| HMI UI | `ui/` | unit (Opera 12 / Presto) | The Store screen and the SDK that package UIs use |

`src/bin/rvp-pack.rs` is the packaging tool. It runs the same checks the daemon runs on install, so a
package that packs cleanly also passes on the unit.

## rvp library (`src/`)

Read in this order:

1. `manifest.rs`: the package control file.
2. `pack.rs`: package directory to a deterministic core and back; all manifest rules live in `validate`.
3. `ustar.rs`, `container.rs`, `hash.rs`: the byte format of a core and of the `.rvp` around it.
4. `verify.rs`, `trust.rs`: signatures and the two-tier key chain.
5. `stock.rs`, `smsvc.rs`, `deps.rs`, `config.rs`: checks against the stock firmware, service
   declarations, dependency fields and package settings.

## Daemon (`daemon/src/`)

- `main.rs`: arguments and startup.
- `server.rs` and `server/`: the process. One thread per WebSocket client (`connection.rs`), one
  worker thread that owns every rootfs write (`worker.rs`). UI messages are dispatched in
  `requests.rs`; each other file covers one feature (catalog sync, pairing, developer mode,
  local installs and so on).
- `store.rs` and `store/`: install, update and uninstall, all or nothing. Start at `store/commit.rs`:
  it builds every resulting file in memory, checks it, and only then remounts `/` read-write and
  writes. `store/rootfs.rs` is the remount guard; `store/scripts.rs` runs package scripts, which
  never run while `/` is writable.
- `rebuild.rs`, `merge3.rs`, `xmlops.rs`: how a file that several packages change is rebuilt from
  the stock copy plus every installed layer, in install order.
- `vanilla.rs`: the backup of every stock file the store touches, shared with the boot-loop
  recovery (tripwire), which restores from it.
- `registry.rs`, `layout.rs`: what is installed, and where the daemon keeps its state.
- `fetch.rs`, `catalog.rs`, `assets.rs`, `ota.rs`: network, catalog, images, and self-update.

## HMI UI (`ui/`)

- `ui/deploy/developer_mode_GuiConfig.js`: loaded by the stock HMI at boot. It keeps the WebSocket to
  the daemon open and passes frames to whoever subscribed.
- `ui/deploy/sdk.js`: `window.RevisedHMI`, the API package UIs use (open an app, start a service,
  key and knob events, the overlay).
- `ui/webapp/controls.js`: the Store screen itself, one handler per daemon frame type.

The HMI browser is from 2012: ES5 only, no flexbox, no CSS variables. Keep it that way.

## Tests

- `./t.sh cargo test --workspace`: library and daemon tests in the build container. The daemon tests
  run the real daemon against a fake unit tree.
- `node ui/webapp/test/check11.js` and `node ui/webapp/test/check-sdk.js`: UI checks in plain Node.
- `local-sim/`: the Store UI in a real Opera 12 against a fake unit, for checks without a car.
