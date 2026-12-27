# Revised SDK guide

`revised-sdk` builds, checks, previews and installs HMI apps for the Mazda CMU150 (firmware `74.00.324A`) through CMU-Revised. It runs on your PC. Its output is an unsigned `.rvp` package.

This guide and the `AGENTS.md` file in every new project come from the same source, so you and your coding agent read the same rules. Point your agent at `AGENTS.md` (`CLAUDE.md` in the project says only `Read AGENTS.md.`).

## Quick start

1. Install podman or docker, then run `revised-sdk setup --store <path to your cmu-re-store checkout>` once. It builds the SDK image. Add `--sdk <path to this repo>` if the binary does not run from inside a revised-sdk checkout, and `--dry-run` to print the build command only.
2. Install Opera 12.10 for the preview: `revised-sdk opera install --image`. Opera is not part of this project and comes under its own license.
3. Make a project: `revised-sdk new app mydash`, then `cd mydash`.
4. Edit `ui/main.js` and `ui/style.css`. Run `revised-sdk lint` until it is clean.
5. `revised-sdk build` writes `dist/mydash-0.1.0.rvp`.
6. `revised-sdk preview up --accept-opera-license` starts a fake unit and prints a URL. Passing `--accept-opera-license` means you accept the Opera 12.10 EULA on this machine. Open the URL in your own Opera 12.10, or let your agent use `preview eval`, `shot` and `key`.
7. For a real unit: turn on Developer mode on the unit, then `revised-sdk push --unit cmu@<ip> --key <ecdsa-key-file>`.

Your project has a `mod.yaml` (package description) and a `ui/` directory (your app). The stock baseline (below) is optional for plain HMI apps. It is used by `baseline check` and, later, by deeper checks.

The sections below are the shared reference.

## Rules

### Presto and ES5

The HMI is the 2012 Opera (Presto) browser. `revised-sdk lint` enforces these rules on every `ui/**/*.js`, `ui/**/*.css` and `ui/**/*.html` file. `build` runs lint first and stops on errors. `build` does not print lint warnings (only errors): run `lint` to see them. Lint reads `style=""` attributes in HTML, but does not look inside `<style>` or `<script>` blocks: keep CSS and JavaScript in their own `.css` and `.js` files.

- JavaScript is ES5 only. Do not use `let`, `const`, arrow functions, `class`, template strings, spread or rest `...`, `for...of`, `async` or `await`. Use `var`, function expressions, string concatenation and indexed `for` loops. There is no `Promise` and no `fetch()`: use callbacks and `XMLHttpRequest`.
- CSS: no `display: flex`, `inline-flex`, `grid` or `inline-grid` (use `block`, `inline-block` or `float`), no `var(`, no `calc(`, no `clip-path`, no `display: table`, `table-cell` or `inline-table` (cells built after load do not repaint), no `-webkit-` properties. The vendor prefix is `-o-`: write it before the unprefixed form (`-o-linear-gradient(...)`, then `linear-gradient(...)`).
- Files must be valid UTF-8.
- Never reload or navigate the HMI page (`location.reload()`, `location.href = ...`). It reboots the whole unit about a minute later. To pick up changed code, use `push` or SafeReboot.

### Lint rule ids

Every finding has a `rule` id, a `level` (`error` or `warning`), and `file`, `line`, `col` (1-based) when it points at a place in a file. Errors give exit code 1. Warnings do not.

| Rule | Level | Meaning |
|---|---|---|
| `es5-syntax` | error | JavaScript that is not ES5, or a `.reload(` call (reloading the HMI page reboots the unit). The message names the replacement. |
| `css-presto` | error | CSS (or an inline `style=""`, or a line a `three-way` diff of a `.css` file adds) that Presto does not support. Positions in a diff are the diff's own lines. |
| `ws-literal-port` | warning | A hard-coded `ws://127.0.0.1:<port>` or `ws://localhost:<port>`. Take the endpoint from the HMI framework. |
| `hmi-handwritten` | warning | `ui/hmi.json` exists. `build` generates it and overwrites your copy. |
| `register-key` | error | No `RevisedHMI.register("<name>/...")` call in `ui/**/*.js`. The key must start with the `name` from `mod.yaml` plus `/`. |
| `encoding` | error | A file is not valid UTF-8. It is skipped. The finding points at the first bad byte. |
| `io` | error | A file cannot be read. |
| `mod-yaml` | error | `mod.yaml` is missing or does not parse. |
| `name` | error | `name` (or the `new` argument) is not `[a-z0-9][a-z0-9-]*`, at most 32 characters. |
| `version` | error | `version` uses characters outside `[0-9A-Za-z.+-]`, is longer than 64, starts with `.` or `-`, or contains `..`. |
| `target-cmu` | error | `targetCMU` is not `74.00.324A`, the only supported firmware. |
| `no-app` | error | `mod.yaml` has no `app:` block, `changes:` list, `home:` widget, `layout:` or `native:` service. |
| `category` | error | `category` is not `Apps`, `Skins` or `System mods`. Without it, the category is `Apps` for a project with an app and `System mods` otherwise. |
| `depends`, `conflicts` | error | The field is not a comma-separated list of names, each with optional `\| name` alternatives and an optional version such as `(>= 2)`. |
| `provides` | error | The field is not a comma-separated list of single names, each with an optional `(= version)`. |
| `home` | error | A `home:` widget breaks a field rule: `id` not `[a-z0-9-]`, 1 to 32 characters, or used twice; `title` not 1 to 24 characters; `coin` not `navigation`, `entertainment`, `communication`, `applications` or `settings`; `sizes` empty, with a duplicate or a value other than `tall`, `wide`, `small`, `line`; `main` not a path under `ui/`, or the file does not exist. |
| `layout` | error | The `layout:` block breaks the same `id`, `title` and `main` rules, or `provides` and `conflicts` do not both name `revised-home-layout`. |
| `home-depends` | error | `home:` or `layout:` is set, but `depends` has no clause `revised-home (>= 2)` (or a later version), and the package does not itself provide `revised-home (= 2)` or later. |
| `palette` | error | A `palette:` colour is not `#RRGGBB`. All six roles are required; an unknown key is a `mod-yaml` error. |
| `accent-hex` | warning | A `ui/**/*.js` or `ui/**/*.css` file hard-codes one of the default accent colours. Take colours from `RevisedHMI.palette()`. Not checked for a package that provides `revised-home`. |
| `change-live` | error | A change's `live` is not an absolute path on the unit, or two changes name the same `live` (one change per stock file, except variants: entries with `over: true` and different `when`). |
| `change-over` | error | `over` is set on a `three-way` change; `when` is set without `over: true` or is not one package relation such as `name` or `name (>= 2)`; or a file with `when` entries has no entry without `when`. |
| `store-version` | error | `depends` admits a Store that is too old: `apply: binary`, `over` and `when` need `cmu-re-store (>= 1.22.0)`, a widget with the `xwide` size needs `cmu-re-store (>= 1.19.0)`. |
| `change-file` | error | A change's `file` is empty or absolute, contains a backslash, has an empty, `.` or `..` segment, or starts with the `ui` segment. |
| `change-reason` | error | A change's `reason` is empty. |
| `stock-path` | error | A change's `live` is not a regular file of the stock baseline list, is `/` or has a `..` segment. For a symlink, the message names the target to change instead. |
| `change-missing` | error | A change's `file` does not exist in the project. |
| `png-size` | error | A whole-file PNG has a different pixel size than the stock PNG it replaces. |
| `png-format` | error | A whole-file change of a `.png` is not a PNG file. |
| `whole-file-text` | warning | A `whole-file` change replaces a `.css`, `.js` or `.html` stock file. A full copy carries stock content: ship only the changed lines as a `three-way` diff. |
| `stock-content` | error | A `binary` diff carries bytes of the stock file instead of copying them on the unit. Make it with `revised-sdk delta`. |
| `diff-apply` | error | A `three-way` or `binary` diff does not apply to the stock file in the local baseline directory. Line endings are compared as they are. |
| `no-baseline` | warning | No local baseline directory is recorded, so `three-way` and `binary` diffs were not applied. Record one with `baseline check`. |
| `native` | error | A `native:` entry has a service name that is not `[A-Za-z0-9_]+` or is longer than 64 characters, names the same service twice, has a `bin` that is empty, absolute, contains a backslash, has an empty, `.` or `..` segment or starts with `ui`, or an on-demand entry (no `autorun: true`) is in a package with no `app:` block. |
| `native-bin` | error | A `native:` `bin` does not exist or is not a 32-bit little-endian ARM ELF executable. |

Other commands report these ids:

| Rule | Level | Command | Meaning |
|---|---|---|---|
| `no-app` | error | `build` | `mod.yaml` has no `app:` block, `changes:` list, `home:` widget, `layout:` or `native:` service (the same check as lint). |
| `rows` | error | `build` | `app.rows` is empty. |
| `stock-path` | error | `baseline png-size` | The path is not a PNG of the stock baseline list. |
| `stock-path` | error | `build` | A change's `live` has no mode in the stock baseline list. `build` never guesses a mode. |
| `entry` | error | `build` | `app.entry` is not a path under `ui/`. |
| `entry-missing` | error | `build` | `app.entry` does not exist. |
| `hmi-id` | error | `build` | An HMI id is longer than 32 characters: shorten `name`. |
| `pack` | error | `build` | The package or its manifest is invalid. The message names the cause. |
| `template` | error | `new` | Unknown template. |
| `exists` | error | `new` | The target directory exists and is not empty. |
| `baseline-missing` | error | `baseline check`, `baseline import` | A listed stock file is missing from the directory or volume. |
| `baseline-mismatch` | error | `baseline check`, `baseline import` | A stock file's md5 differs from the published list. |
| `ntfs` | warning | `baseline check` | The directory is on a Windows drive; extract onto a POSIX file system. |
| `local-toml` | warning | `baseline check`, `baseline import` | The baseline path or volume could not be saved to `.revised/local.toml`. |
| `opera-sha256` | error | `opera install` | The download does not match the pinned sha256. It is deleted. |
| `devmode-off` | error | `push` | The unit is not in Developer mode. Nothing was installed. |
| `install-failed` | error | `push` | The daemon refused the package. The message has its reason. |
| `env` | error | any | Environment problem (no engine, unit unreachable, bad key). Exit code 2. |
| `io` | error | `new`, `build` | A file cannot be read or written. |

When a `preview` or `unit` action itself fails (exit 1), the rule id is the sub-command: `up`, `restart`, `down`, `url`, `eval`, `shot`, `logs`, `key`.

### Jail rules

- A package owns only its own jail directory. Every app file lives under `ui/`; `build` generates `ui/hmi.json` and the manifest. Outside the jail, a package changes only the stock paths listed in `changes:`, each with a `reason`. For each path it carries replacement bytes (`whole-file`) or a diff (`three-way`), never stock file content. Changed files keep the stock mode and owner, and the HMI restarts after install.
- Package names and HMI ids match `[a-z0-9][a-z0-9-]*`, at most 32 characters. Lint enforces this (`name`).
- Lint and `build` check the stock paths of `changes:` against the published baseline list. The daemon checks the jail and stock paths again against the unit when it installs the package. The project must not claim any path in the store's own namespace. A package never contains a stock file or a modified full copy of one.
- Only `targetCMU: "74.00.324A"` is supported.
- `mod.yaml` is the single source of truth. Do not hand-write `ui/hmi.json` or a manifest.
- Package settings (the store's **Configuration** screen) go in the `config:` block of `mod.yaml`. Format and rules: `docs/config.md` in the SDK.

### Agent rules

- Search stock files only in the read-only baseline directory (the one `baseline check` recorded; mount it read-only if you search it from a container). Never run `grep -r`, `find` or any recursive search on the unit.
- Never remount the baseline read-write.
- Never copy stock files into the package or the repository.
- Run `push` only on a unit that is in Developer mode. `push` is refused otherwise. Ask the developer before every `push`.
- Never edit the unit's file system by hand (no `scp`, `cp`, `rm`, `chmod`, `sed` or remount over SSH). Changes reach the unit only as packages that the store installs and uninstalls.
- Never add anything above the `# cmu-re:tripwire` line in `/jci/scripts/start_normal_mode.sh`. That line starts the boot-loop guard, and code above it runs before the guard.
- File ownership is always numeric `uid:gid`, never a user name. Stock files are owned by `1000:1000`, and uid 1000 has no user name.
- Never write the `.up` password, or anything derived from it, into any file, log or message. Refer to it only as the environment variable `CMU_UP_PASS`.
- Do not edit `ui/hmi.json`, `dist/` or `.revised/`. They are generated or per-machine.
- Use `--json` and read the `ok`, `errors[].rule`, `errors[].file` and `errors[].line` fields. Do not parse the plain-text output.
- Fix the first error and run `lint` again. Do not suppress or work around a rule.

## API

`RevisedHMI` is a global that the HMI loads before your code. ES5 only. The calls below are version 1; version 2 adds the Home API (see "Home API (v2)" below).

```js
RevisedHMI.apiVersion            // 2 (1 on Revised Store before 1.18.0)
RevisedHMI.register(key, {       // key = "<name>/<id>"; <name> must equal mod.yaml name
  open:  function (ctx) {},      // build your UI into ctx.root
  close: function () {}          // optional: stop timers and sockets
});
RevisedHMI.on(name, fn)          // read-only listeners:
                                 //   "screen" {uiaId, ctxtId}  on every context change
                                 //   "key"    {key, phase}     every key, cannot consume
                                 //   "ready"  {}               framework and registry loaded
                                 //   "home"   {}               widgets or the layout registered or disabled: re-query ctx.widgets()
RevisedHMI.log(msg)              // writes to the HMI log with a [rvp-sdk <key>] tag
var svc = RevisedHMI.service(name, key) // an on-demand service of your own package; key is optional
svc.start(); svc.stop();         // claim / release it
svc.state()                      // "running" | "stopped" | "unknown"
svc.on("state", fn)              // fn({state}) or fn({error}) on every daemon reply for it
```

Services:

- Declare the service in `mod.yaml`. `build` ships the binary at mode 0755, adds an identical `<service>` (on demand unless `autorun: true`) to both SM files (`/jci/sm/sm.conf` and `/jci/sm/sm_WCP.conf`) and sets `restart: true`, because the system manager reads its files only at start:

  ```yaml
  native:
    - service: my_pkg_worker   # the name passed to RevisedHMI.service()
      bin: bin/worker          # a 32-bit ARM executable in the project, outside ui/
  ```

  The binary runs as `/data_persist/cmu-re/pkg/<package>/<bin>`. Build it for `arm-unknown-linux-musleabi` (static) or any other target that runs on the head unit's kernel 3.0.35. A package with an on-demand service needs an `app:` block, which claims it; a package whose services are all `autorun` needs none.
- The claim names the owning package: the part before `/` of the open app's key, or of `key` when given. Code that runs while none of your apps is open (a `background` app, a data provider) must pass `key`, for example `RevisedHMI.service("my_pkg_worker", "my-pkg/main")`; without an owner the daemon refuses the claim.
- A claim lives on the HMI connection and survives your app closing. Call `stop` when done.
- The service stops 10 s after the last claim is released or the HMI disconnects.
- `error: "reboot pending"` is reported until the reboot after install (also by `status`).
- The `state` listener fires on every reply frame, not only on a change. An error reply carries no `state`; `svc.state()` keeps the last known one.
- Service names are `[A-Za-z0-9_]+` and must be new: a name already in the stock SM files or in another package is refused at install.
- A reboot drops every claim. If the service should keep running, call `start()` from your app's main when it loads.
- `autorun: true` on a `native:` entry starts the service at boot, after the HMI stage (`<dependency type="service" value="stage_3"/>`). The app cannot start or stop it: `autorun="yes"` services are not controllable. Such a service does not need an `app:` block, so a package can ship only services, for other packages to use.

`ctx`, the argument of `open`:

| Member | Meaning |
|---|---|
| `ctx.root` | The content element, under the header, inside the scroll area. Draw your UI here. |
| `ctx.setTitle(text)` | Sets the header title. |
| `ctx.onKey(fn)` | `fn({key, phase})`. Return `true` to consume the key. Active only while your app is open. |
| `ctx.close()` | Closes the app and returns to the stock screen that was showing before. |
| `ctx.assets` | Base URL of your `ui/` directory, for images and extra scripts. |
| `ctx.headerSlot` | An empty element at the right of the header, before the clock. It does not scroll. It is emptied when the app closes. |
| `ctx.scrollTo(y)` | Scrolls to `y` px from the top of `ctx.root`, clamped to the content height. |

There is no widget kit in v1: draw your own elements into `ctx.root`.

Behaviour:

- Only one app is open at a time.
- Back (the knob key, or the header back button) reaches `ctx.onKey` first as `{key: 8, phase: "down"}`. If your handler returns `true`, your app stays open. Otherwise `close()` runs and the app closes.
- Every call into your code is wrapped in try/catch. After the first throw, the entry or listener is disabled for that HMI session and the error is logged.
- The `main` script must call `RevisedHMI.register` when it loads. Otherwise the row stays and a log line is written.
- Knob and key codes: up 38, down 40, left 37, right 39, enter 13, back 8.

`ui/hmi.json` (generated by `build` from the `app:` block of `mod.yaml`):

```json
{"apiVersion": 1, "entries": [{"id": "demo", "section": "applications", "label": "demo", "main": "main.js", "listen": false}]}
```

`mod.yaml`:

```yaml
name: demo                   # package name and HMI id
version: 0.1.0
targetCMU: "74.00.324A"      # the only supported firmware
app:
  title: "demo"              # row label, at most 32 chars
  entry: ui/main.js
  icon: ui/icon.png
  rows: [apps]               # Apps and/or Entertainment
  background: false          # true: main.js is loaded at HMI boot (listeners only)
permissions: []
changes: []                  # must stay empty in this SDK version
```

A mod without a menu row (it only listens or patches the stock HMI): set `rows: []` and
`background: true`. `build` then emits one entry with `section: "none"`; the store draws no row
and loads `main.js` at HMI start. `rows: []` without `background: true` is refused. Needs
Revised Store 0.7.0.2 or later (an older store skips the entry). `main.js` still runs when the
framework is up, but `RevisedHMI.register` is not needed: there is nothing to open.

Two optional keys on the `app:` block change how the overlay is framed. `build` writes them into
`ui/hmi.json` and the store daemon carries them into the HMI registry; any other value is
refused. Both need a Revised Store whose HMI SDK knows them (store 0.13.7 or later); an
older store ignores them and draws its own header.

```yaml
app:
  chrome: statusbar          # full screen under the stock status bar, no SDK header
  takeover: navigation       # this app answers for the stock Navigation entry
```

`chrome: statusbar` is for an app that owns the whole screen (a map, a camera view). The overlay
becomes a transparent layer below the stock status bar, the stock screen content is hidden while
the app is open, `ctx.root` already starts below the bar, and `ctx.setTitle` writes the bar's app
name instead of a header title. The bar keeps its Home button, which closes the app.

`takeover: navigation` makes the stock Navigation entry open this app. One package per value: the
daemon keeps the first claim in package-name order and logs the rest.

### Restart after install

A package with `changes:` always asks for a head unit restart after install or update. A package
without them can ask for one too, for example when it adds Home widgets, which the Home screen
reads only at start:

```yaml
restart: true
```

`build` writes `"restart": true` into the package manifest, and the Store asks the user to restart
the head unit once the install or update is done.

### Relations: depends, conflicts, provides

Three optional string keys at the top level of `mod.yaml` describe how a package relates to others.
`build` copies them into the package manifest unchanged and refuses a value that does not parse.

An app that needs the home screen:

```yaml
depends: "revised-home (>= 2), other-lib"
```

A skin or layout that supplies it, and excludes its alternatives:

```yaml
provides: "revised-home (= 2)"
conflicts: "revised-home"
```

`revised-home` is provided by the Revised skin starting with its version 2. Until that is
published, a package that depends on it cannot be installed.

- `depends` and `conflicts`: a comma-separated list of clauses (all must hold). A clause is a package
  name, optionally with a version constraint in parentheses, `(>= 1.2)`; `|` inside a clause means
  "any of these".
- `provides`: a comma-separated list of virtual names this package supplies. No `|`, and a version is
  allowed only as an exact pin, `name (= 2)`.
- Versions are compared the Debian way, so `1.0~rc1` sorts before `1.0`.
- A name a package provides satisfies a `depends` on that name. A `depends` without a version is
  met by any provider; one with a version (`>= 2`) is met only by a provider pinned with `=` to a
  matching version.
- Listing the same name in both `provides` and `conflicts` makes it exclusive, a switch between
  alternatives such as skins. Installing another exclusive provider of the same name replaces the
  installed one in the same step: the Store asks for confirmation and lists what it replaces. It is
  not refused as a conflict, but it is refused if an installed package needs the old one by name.
- Depend on the virtual name `revised-home`, never on the name of a particular skin package. The
  skin that provides `revised-home` can then be switched without breaking the apps that need it.

### Home API (v2)

Version 2 of `RevisedHMI` (`RevisedHMI.apiVersion` is `2`, Revised Store 1.18.0 or later) adds
Home widgets, Home layouts, the skin palette and data topics. Every version 1 call is unchanged.
The Home screen that hosts widgets and layouts is drawn by the skin that provides `revised-home`.

**The `revised-home (>= 2)` rule.** A package with `home:` or `layout:` must depend on the Home API:

```yaml
depends: "revised-home (>= 2)"
```

Lint refuses the package without it (`home-depends`). The skin that itself provides
`revised-home (= 2)` needs no such clause.

#### Manifest

`build` copies these blocks of `mod.yaml` into `ui/hmi.json`, which then has `"apiVersion": 2`.
A project may have `home:` or `layout:` without an `app:` block.

```yaml
home:                        # Home widgets this package offers
  - id: np                   # key = "<name>/<id>"; [a-z0-9-], at most 32 chars
    title: "Now playing"     # at most 24 chars
    coin: entertainment      # optional: navigation|entertainment|communication|applications|settings
    sizes: [tall, line]      # slot shapes this widget can draw, see below
    main: ui/home/np.js      # loaded at HMI start
layout:                      # a Home layout: replaces the stock Home screen
  id: ribbon
  title: "Card ribbon"
  main: ui/layout.js
provides: "revised-home-layout"    # a layout needs both lines: one layout at a time
conflicts: "revised-home-layout"
palette:                     # skin colours; only for the skin that provides revised-home
  accent: "#E11218"
  accentDark: "#900B0F"
  accentLight: "#F03A3F"
  accentDeep: "#5A070A"
  focus: "#FF2A30"
  glow: "#B50E13"
```

- Several widgets may share one `main` file; each file is loaded once.
- A layout with `widgets` settings (see the package settings docs) lists the widgets of every
  installed package in its picker; a widget does not need to know the layout.
- `coin` is the main-menu entry the widget belongs to. A layout that attaches lines to the menu
  entries puts the widget's `line` on that entry's card; the default Home screen ignores it.

Slot shapes (screen 800 x 480 px):

| Shape | Size | Used by |
|---|---|---|
| `tall` | 284 x 396 px | the widget area of the default Home screen |
| `wide` | 400 x 170 px | dashboard rows, the top area of the revolver layout |
| `small` | 200 x 170 px | dashboard and grid tiles, the top area of the revolver layout |
| `xwide` | 760 x 170 px | full-width dashboard rows |
| `line` | text only: a title and 1 or 2 short lines | ribbon cards, grid tiles, minimal layouts |

#### Widgets

```js
RevisedHMI.home("<name>/<id>", {   // the key must be declared in home: of mod.yaml
  render: function (ctx) {},       // draw into ctx.root at ctx.shape; for "line" call ctx.lines([...])
  show:   function () {},          // optional: visible; start timers
  hide:   function () {},          // optional: hidden; stop timers, do not paint
  press:  function () {}           // optional: press or tap; default opens the package's app row
});
```

`ctx`, the argument of `render`:

| Member | Meaning |
|---|---|
| `ctx.root` | The slot element. Draw the widget here. |
| `ctx.shape` | The slot shape: `tall`, `wide`, `small` or `line`. |
| `ctx.lines(array)` | Replaces the content of `ctx.root` with one text line per array item (for `line`). |
| `ctx.title(text)` | Sets the title the host shows for this widget. |
| `ctx.assets` | Base URL of your `ui/` directory. |
| `ctx.service(name)` | Same as `RevisedHMI.service(name)`. |
| `ctx.palette` | The palette (see below), read when the widget was rendered. |
| `ctx.available(flag)` | `false`: nothing to show now (nothing playing, phone not connected); hosts skip the widget. Default `true`. |
| `ctx.data(topic, fn)` | Subscribes to a data topic like `RevisedHMI.data`; the host unsubscribes when the widget is unmounted. |

- `render` runs once per slot. A widget shown in two slots at once gets two calls, each with its own `ctx`.
- A key that is not declared in `home:` is ignored and logged.
- Keep updates to at most 2 per second.
- A widget method or data subscriber that throws restarts the widget in place (a new `render`
  into the same element), up to three times per HMI session; each throw is logged. After that the
  widget gives up: a `line` widget is dropped, a card keeps its place and shows `<title> cannot start`.

#### Layouts

```js
RevisedHMI.layout("<name>/<id>", {   // the key must be the layout: of mod.yaml
  mount:   function (ctx) {},        // build Home into ctx.root (800 x 480 below the transparent header)
  unmount: function () {},
  key:     function (ev) {}          // knob events while Home has the focus; return true to consume
});
```

| Member | Meaning |
|---|---|
| `ctx.root` | The Home element. |
| `ctx.coins` | The five stock menu entries, each `{id, label, icon, open()}`; `open()` runs the stock select path. |
| `ctx.widgets(shape)` | The registered widgets that support `shape`: `[{key, title, coin, sizes}]`. |
| `ctx.mountWidget(key, el, shape)` | Renders a widget into `el`. Returns a handle with `show()`, `hide()`, `press()`, `title()`, `available()`, `onAvailable(fn)` and `unmount()`, or `null`. |
| `ctx.palette` | The palette. |
| `ctx.focusUp()` | Gives the focus to the stock status bar. |
| `ctx.assets` | Base URL of your `ui/` directory. |

If a layout throws in `mount` or `key`, the host unmounts it, shows its own Home screen for the
rest of the HMI session and logs it. Uninstalling the layout also returns Home to the host's screen.

#### Palette

`RevisedHMI.palette()` returns the colours of the installed skin as `#RRGGBB` strings, a new object
on every call. Without a skin palette it returns the red defaults:

| Role | Default |
|---|---|
| `accent` | `#E11218` |
| `accentDark` | `#900B0F` |
| `accentLight` | `#F03A3F` |
| `accentDeep` | `#5A070A` |
| `focus` | `#FF2A30` |
| `glow` | `#B50E13` |

Take accent colours only from the palette. A default accent colour written into a `ui/**/*.js` or
`ui/**/*.css` file is a lint warning (`accent-hex`).

#### Data topics

```js
RevisedHMI.provide(topic, {      // one backend per topic
  start: function (push) {},     // first subscriber: begin; call push(value) on every change
  stop:  function () {}          // last subscriber gone: stop timers and requests
});
var off = RevisedHMI.data(topic, function (value) {});   // any package; off() unsubscribes
```

- One provider per topic: the first registration wins, a later one is logged and ignored.
- A subscriber gets the last pushed value at once, then every change. `null` means "no data now";
  a widget answers it with `ctx.available(false)`.
- A provider that throws is disabled for the HMI session and its subscribers get `null`. A
  subscriber that throws is removed.
- A topic nobody provides is silent: no value, no error.

Topics, version 1 (fields may be added later, none removed or renamed):

| Topic | Value |
|---|---|
| `nowplaying` | `{source, title, artist, album, state, elapsed, duration}`. `source` is the stock source id (`btaudio`, `usbaudio`, `fmradio`, ...); `state` is `playing`, `paused` or `stopped`; `elapsed` and `duration` are seconds or `null`. For radio, `title` is the station and `artist` the radio text. |
| `calls` | `{items: [{name, number, type, time}]}`, newest first, at most 5. `type` is `incoming`, `outgoing` or `missed`; `name` may be `""`; `time` is milliseconds since the epoch or `null`. |
| `guidance` | The next maneuver of the active navigation: `{maneuver, distance, unit, street, speedLimit, speedUnit, lanes, source}`. Needs `cmu-re-guidanced`. |
| `vehicle`, `vehicle.revs`, `vehicle.pedals`, `vehicle.gmeter` | A flat object of vehicle values keyed by channel id, `null` per value when not fresh. Needs `cmu-re-vehicled`. |

The topics are published by `cmu-re-data-bridge`; the guidance and vehicle topics read native services. See [Data services](https://docs.cmu-revised.com/develop/sdk/data-services) for the values, the dependencies to declare and the services' WebSocket protocols.

## Loop

Work in this loop: `new`, `lint`, `build`, `preview up`, `eval` and `shot`, then `push`. All commands accept `--json`.

### Output contract

- Plain text by default. With `--json`, exactly one JSON object on stdout; logs go to stderr.
- Shape: `{"ok": bool, "command": "<name>", "data": {...}, "errors": [{"file", "line", "col", "level", "rule", "msg"}]}`.
- Exit code `0`: ok. `1`: a check failed or the action was refused. `2`: usage or environment error (for example no container engine; the message names the fix).
- No command asks a question. Anything that would ask takes a flag.
- Global flags: `--json`, `--engine podman|docker`, `-C <project dir>`.

### Commands

| Command | Does |
|---|---|
| `setup --store <cmu-re-store checkout> [--sdk <revised-sdk checkout>] [--dry-run]` | Builds the SDK image with podman or docker. Run once. `--store` is required (phase 1: the store repo is private). `--sdk` is needed only when the binary does not run from inside a revised-sdk checkout. `--dry-run` prints the engine arguments and builds nothing. |
| `opera install --image` | Downloads Opera 12.10 into the `revised-sdk-opera` volume and checks its sha256. |
| `new <template> <name>` | Creates `<name>/` from a template: `app` (also writes `AGENTS.md` and `CLAUDE.md`) or `skin` (see Skins). |
| `lint` | Checks the project (see Rules). |
| `build` | Runs lint, then writes `dist/<name>-<version>.rvp` (unsigned). |
| `baseline import <rootfs.tar> [--replace]` | Unpacks the stock rootfs into the `revised-sdk-baseline` volume, checks it against the published md5 list and records it. An existing volume is deleted only with `--replace`. |
| `delta <stock-file> <new-file> <out>` | Writes the binary diff that turns the stock file into the new one, for a change with `apply: binary`. |
| `baseline check <dir>` | Compares an extracted stock rootfs with the published md5 list. |
| `baseline png-size <live>` | Prints the pixel size of a stock PNG as `W H` (`--json`: `width`, `height`). |
| `preview up --accept-opera-license [--stock [dir]] [--vnc [--vnc-port n]]` | Starts the fake unit and a headless Opera 12.10. `--stock` runs the stock GUI from the imported volume or a baseline directory, `--vnc` adds a live view (see Skins). |
| `preview restart` | Builds the project, installs the new package into the running preview, then restarts Opera with an empty image cache. The page is not reloaded; the stock GUI keeps its screen and state. A failed build or install restarts nothing. |
| `preview down` | Stops it. |
| `preview url` | Prints the page URL for your own Opera. |
| `preview eval '<js>'` | Runs JavaScript in the page and returns the result. |
| `preview shot <file.png>` | Screenshot, saved inside the project. |
| `preview key <name>` | Sends a key: `up down left right enter back home`. |
| `preview logs [n]` | Last `n` lines of the preview log (default 30). |
| `preview ctx <uiaId> <ctxtId>` | Opens a stock screen (only with `--stock`). The trigger console on `http://127.0.0.1:8761/` does the same from a browser, with every screen and every event as a button. |
| `push [--unit cmu@<ip>] [--key <file>]` | Builds, copies the `.rvp` to the unit, installs it as unsigned. |
| `unit logs [n]` | Last `n` log lines that mention your package or an `[rvp-sdk` tag. |
| `unit shot <file.png>` | Screenshot of the unit's screen. The path must not start with `-` or contain `:`. |
| `unit eval '<js>'` | Runs JavaScript in the unit's HMI, through the dev eval bridge. |

### Examples with `--json`

```sh
revised-sdk --json new app demo
{"ok":true,"command":"new","data":{"path":"demo"},"errors":[]}

revised-sdk --json lint        # clean
{"ok":true,"command":"lint","data":{},"errors":[]}

revised-sdk --json lint        # exit 1
{"ok":false,"command":"lint","data":{},"errors":[{"file":"ui/main.js","line":23,"col":12,"level":"error","rule":"es5-syntax","msg":"arrow function is not ES5: use `function () {}`"}]}

revised-sdk --json build
{"ok":true,"command":"build","data":{"path":"dist/demo-0.1.0.rvp"},"errors":[]}

revised-sdk --json baseline check stock/rootfs     # exit 1 when files differ or are missing
{"ok":false,"command":"baseline check","data":{"checked":8464,"mismatch":["<path>"],"missing":["<path>"]},"errors":[...]}

revised-sdk --json preview up --accept-opera-license
{"ok":true,"command":"preview up","data":{"url":"http://127.0.0.1:8750/jci/gui/index.html"},"errors":[]}

revised-sdk --json preview eval 'document.title'
{"ok":true,"command":"preview eval","data":{"result":"..."},"errors":[]}

revised-sdk --json preview shot shots/home.png
{"ok":true,"command":"preview shot","data":{"path":"..."},"errors":[]}

revised-sdk --json preview key enter
{"ok":true,"command":"preview key","data":{"key":"enter","code":13},"errors":[]}

revised-sdk --json preview logs 20
{"ok":true,"command":"preview logs","data":{"lines":["..."]},"errors":[]}

revised-sdk --json push --unit cmu@<ip> --key <ecdsa-key-file>
{"ok":true,"command":"push","data":{"name":"demo","version":"0.1.0","restart":false},"errors":[]}

revised-sdk --json unit logs 20     ->  data: {"lines": [...]}
revised-sdk --json unit shot unit.png  ->  data: {"path": "unit.png"}
revised-sdk --json unit eval '1+1'  ->  data: {"result": ...}
```

In `baseline check`, `missing` and `mismatch` list paths. In `push`, `restart` is the daemon's answer.

### Preview

- `preview up` needs `--accept-opera-license`. Opera 12.10 is not part of this project and comes under its own license (EULA). By passing the flag you, the developer, accept that EULA on this machine. Without the flag the command exits 2 and prints how to read the license. An agent must not pass the flag on its own: ask the developer first.
- Install Opera once with `opera install --image`.
- Preview binds `127.0.0.1` only: sim daemon on port 2777, HTTP on 8750. Running `preview up` again replaces the running preview with a fresh one (there is only ever one preview container).
- Without `--stock`, the preview HMI is a small stub, not the stock HMI. It proves your app's code and layout, not the stock screens around it. With `--stock` it runs the stock GUI from your baseline (see Skins).

### Push and the unit

- `push` and `unit` use ssh port 36000, user `cmu`, with a key file. The key must be ECDSA or RSA: the unit's OpenSSH 5.9 has no ed25519, and the CLI refuses an ed25519 key before it connects. Make one with `ssh-keygen -t ecdsa -b 256 -f <keyfile>`.
- Only `push` saves `--unit` and `--key` to `.revised/local.toml` (git-ignored), so you pass them once. `unit logs|shot|eval` read the saved values but do not save new ones.
- The unit must be in Developer mode with SSH enabled (key `.pub` on the USB stick). Otherwise `push` exits 1 with rule `devmode-off` and installs nothing.
- Host key: ssh runs with `StrictHostKeyChecking=accept-new`. The first connection trusts the unit's host key and stores it in your `known_hosts` (trust on first use). Later connections must match. If the unit was reflashed or replaced and ssh reports a changed host key, check that it is your unit, then remove the old entry with `ssh-keygen -R "[<ip>]:36000"` and connect again.
- Every `push` is an unsigned install and is logged by the unit as `unsigned-install`.
- `unit eval` needs the dev eval bridge on the unit. Without a reply within a few seconds the command fails and says so.
- Testing the CLI itself: `REVISED_SDK_WS_URL` points `push` at a loopback WebSocket. It accepts loopback addresses only. Developers do not need it.

## Stock baseline

The SDK needs the stock `74.00.324A` files to check your project against. This project never ships them. It publishes only a path and md5 list (`baseline/74.00.324A.md5`) and the steps below. You extract the baseline from the official update file (`.up`) that you already have.

The `.up` file is a password-protected ZIP. The password is not published here. It is well known in the CMU community, and it is stored in the stock firmware: look for a 16-character string in `libsecurity.so`. Set it in `CMU_UP_PASS` before you run the extraction.

**Why it is not published here.** The password belongs to the vendor's update format, not to this project. In some countries, publishing a key that opens a protected file can be treated as distributing a circumvention tool, even when the key is already public. A takedown would hit the whole repository, not one line. So this project ships only its own work: the extraction steps, file lists and hashes, never the key and never vendor files.

Extraction gives you a read-only stock baseline for diffs, lint and preview. It does not let you build firmware: an unpacked, modified and repacked `.up` is rejected by the unit's update check. Revised packages never modify or redistribute `.up` files.

### Extract and import

Unpack the update file to get `rootfs.tar`. This step does not touch the file system you keep your project on, so any drive will do, NTFS included:

```sh
unzip -P "$CMU_UP_PASS" -p <ver>_update.up rootfs1upd/e0000000001.dat.gz | gunzip | gunzip > rootfs.tar
revised-sdk baseline import rootfs.tar
revised-sdk preview up --accept-opera-license --stock
```

`baseline import` unpacks the tar (also `.tar.gz`, `.tar.xz` and the other forms GNU tar detects) into the container volume `revised-sdk-baseline`. A volume is a Linux file system inside the container engine, so modes, numeric owners and symlinks survive, and the command needs no `sudo`. It then checks every listed file inside the container against the published md5 list and reports the same `baseline-missing` and `baseline-mismatch` findings as `baseline check`, with the paths. The exit code is not zero unless the baseline is genuine, unmodified `74.00.324A`. Only then does it record the volume in `.revised/local.toml`. A baseline that does not match is not genuine: do not use it. An import that does not verify is removed again, but only the volume that run created itself.

If the volume already exists, the command stops and names it. To import again, add `--replace`: `revised-sdk baseline import rootfs.tar --replace` deletes the volume first. Without `--replace` the command never deletes a volume that already exists: if the engine cannot say whether the volume exists, the command stops with that error instead of assuming it does not. A failed import removes only the volume it created in that same run (best effort: if the removal fails, or cannot run because the verifier itself could not be started, written to or waited for, the leftover volume stays unrecorded and makes the next import ask for `--replace`).

`preview up --stock` without a directory mounts the recorded volume read-only. A volume is only for the preview. `lint` and `build` apply `three-way` diffs to a baseline directory, so for those use the directory workflow below.

### Alternative: a baseline directory

Extract the tar onto a POSIX file system (Linux, WSL or the SDK container) instead of the volume. Do not extract on NTFS: it loses modes, owners and symlinks.

```sh
sudo mkdir -p stock/rootfs
sudo tar -xpf rootfs.tar --numeric-owner -C stock/rootfs
revised-sdk baseline check stock/rootfs
```

`baseline check` compares every listed file with the published md5 and reports `baseline-missing` and `baseline-mismatch` findings. It records the path in `.revised/local.toml`. `preview up --stock <dir>` always uses the directory you name. Without a directory, `--stock` takes the imported volume first and the recorded directory second.

### Mount read-only

- SDK container: bind it as `-v ./stock/rootfs:/rootfs:ro`.
- As an image: `mkfs.ext4 -d stock/rootfs rootfs.img 3G`, then `mount -o loop,ro,norecovery rootfs.img <dir>`.
- Windows: `wsl --mount <vhd> --vhd --bare`, then `mount -o ro,norecovery <device> <dir>`.

Search stock files only there. Never search the unit.

## Skins

A skin is a package with `category: Skins` and no app. It changes stock HMI files through `changes:` in `mod.yaml`. Start from the template: `revised-sdk new skin myskin`. It replaces the screen background (`/jci/gui/common/images/background.png`, a whole-file PNG) and, with a three-way diff of `/jci/gui/common/controls/List2/css/List2Ctrl.css`, changes the colour of the first text line of `style01` list items only. Other list styles keep their colour: for example, the FM station rows use `style06` and stay white. Each list style has its own rule in that file, so each style you want to change needs its own hunk in the diff.

### Ownership and switching

A package owns the stock files it replaces whole-file. Installing a skin that replaces a file another installed package also replaces whole-file is a switch: the store uninstalls the other package and installs the new one in one step, and its confirm pane shows `Replaces: <title>` first. A whole-file change and a `three-way` diff on the same file from different packages conflict: the install is refused and names the other package. `three-way` diffs from different packages stack when they apply. When the last package that changes a file is uninstalled, the stock file is restored.

### Binary files that reuse stock data

`apply: binary` replaces a stock file with one built on the unit from the stock file and a binary diff. The diff holds your own bytes and the ranges to copy from the stock file, so a package can keep a part of a stock video or image without carrying it. Make the diff with `revised-sdk delta <stock-file> <new-file> <out>`. Ownership is the same as for `whole-file`. The package needs `depends: "cmu-re-store (>= 1.22.0)"`.

### A file over another package's file

A change with `over: true` (`whole-file` or `binary`) lies on top of the package that owns the file instead of replacing that package. It wins whatever the install order, and uninstalling it brings the owner's file back. Only one installed package can lie over a file.

With `when`, the entry is used while an installed package meets the relation. List one entry per case and one without `when` for all other cases. The store chooses again whenever packages are installed, updated or removed, so the file follows the installed skin:

```yaml
depends: "cmu-re-store (>= 1.22.0)"
changes:
  - live: /jci/resources/TranLogoEnd.ivf
    file: video/end-green.ivf
    apply: whole-file
    over: true
    when: cmu-re-skin-revised-green
    reason: "loading animation in the skin's colour"
  - live: /jci/resources/TranLogoEnd.ivf
    file: video/end-white.ivf
    apply: whole-file
    over: true
    reason: "loading animation for any other skin"
```

### PNG size

A whole-file PNG must have the exact pixel size of the stock PNG it replaces (lint rule `png-size`). Get the size from the published list:

```sh
revised-sdk baseline png-size /jci/gui/common/images/background.png     # prints: 800 480
```

### CSS is a diff, never a full file

Change a stock CSS file with a `three-way` unified diff, never with a whole-file copy. The diff carries only your changed lines and the few context lines the unified format needs to place them. Context lines are short fragments of the stock file, never the whole file. A full copy of a stock file is stock content, and a package never carries stock content. A diff also applies on top of the stock file the unit has, so it keeps working next to other changes. Lint checks the lines the diff adds against the CSS rules and, with a local baseline, applies the diff to the stock file (`diff-apply`).

Without a recorded baseline, `lint` and `build` do not apply diffs: they only warn (`no-baseline`), and a diff that does not fit the stock file is found only when the package is installed. Record a baseline with `baseline check` and run `lint` and `build` with it before you publish.

### Asset workflow

1. Measure: `revised-sdk baseline png-size <live>` for each PNG you replace, and add a row to `assets.tsv`: live path, width, height, the screens it shows on, its role.
2. Draw: keep the art as SVG in `src/<name>.svg` (or `src/<control>_<name>.svg` when two controls share the file name), at that size (`width`, `height` and `viewBox`).
3. Render: `sh tools/render.sh` in the SDK image (it has `rsvg-convert`) renders every row of `assets.tsv` to `skin/<path under /jci/gui/>` at the stock size. Add a `whole-file` entry for each new PNG to `changes:` in `mod.yaml`.
4. Check: `revised-sdk lint`. With a baseline recorded by `baseline check`, lint also applies every diff.
5. Build: `revised-sdk build`.
6. Look: `revised-sdk preview up --accept-opera-license --stock`, then `preview ctx` to open a screen and `preview shot` to save it.
7. Look again: edit the project, then run `revised-sdk preview restart` (no separate `build`). It builds, installs the package into the running preview and restarts Opera, because Opera caches images and a changed PNG only shows after a restart. The same screen comes back, with the same station or tab.

### Publishing

The template comes with `.github/workflows/build.yml`. On every push it builds `revised-sdk` from source, then runs `lint` and `build`; CI has no stock baseline, so diffs are applied only by your local `lint`. A tag `v<version>` on `main`, or `dev/v<version>` on `develop` for a prerelease, attaches `<name>-<version>.rvp` and its sha256 to a GitHub release; the tag must match `version` in `mod.yaml`. Set `REVISED_SDK_REF` in the workflow to a commit for reproducible builds.

The template's `.gitattributes` turns off line-ending conversion. Some stock CSS files have CRLF line endings and a diff against them must keep them; a checkout that converts line endings breaks those diffs and `tools/render.sh`.

The template is under MIT No Attribution, so your skin can use any license. Choose one before you publish, and list third-party art (icon sets, fonts) with its license in the project.

### Preview against the stock GUI

- `preview up --stock [dir]` runs the stock GUI from the baseline (default: the volume `baseline import` recorded, else the directory `baseline check` recorded) with stub sockets, then builds the project and installs it, so your changes show on the stock screens. The baseline is mounted read-only. The copy of the GUI lives in the container, and every `up` starts from a fresh copy.
- `preview ctx <uiaId> <ctxtId>` opens a stock screen, for example `preview ctx system Entertainment` or `preview ctx fmradio StationList`. Ids are letters, digits or `_`.
- The stub backend is a model of one fictitious, parked vehicle, so the stock screens behave as they do in the car. Selecting a Home tile opens Applications, Communication, Entertainment or Settings (Navigation opens the map screen, drawn as a labelled placeholder because the preview has no native map layer). The Entertainment menu opens FM radio, AM radio, USB audio, Bluetooth audio, the auxiliary input, CD, DAB and the wireless CarPlay list. It shows the wireless CarPlay row but not the USB CarPlay or Android Auto rows, because the stock GUI treats those and USB audio as mutually exclusive and showing them would hide USB audio. `preview key left` and `right` move the Home drum (it starts on Communication) and `preview key enter` opens the item in focus. `preview key back` returns to the previous screen and `preview key home` to Home. In the live view, click the screen once so Opera takes the keyboard focus; then `H` also goes Home. Screens opened with `preview ctx` also return with Back. A key sent the instant the screen changes can be lost while the new screen is still drawing: wait for the new screen (`preview eval 'framework.getCurrCtxtId()'`), and send the key again if it was dropped. The transport controls (play, pause, resume, stop, next track, previous track, the hold of previous and next, whose end moves the position, and on the disc, rewind and fast forward) of the audio screens answer only while their source is the active audio source: a screen opened by a bare `preview ctx <uiaId> <ctxtId>` has no source selected, so its buttons do nothing and look broken. Select the source from the Entertainment menu instead, as the car does.
- `preview restart` builds the project, installs the package into the running preview and starts a new Opera process, because Opera caches images. It never reloads the page, and the screen you were on comes back. It needs a package project (it builds and reads the package name from `mod.yaml`), so it fails from a directory that is not one.
- The trigger console on `http://127.0.0.1:8761/` drives the simulator from a browser. It lists every screen and every event of every app the model has: a screen button opens that screen, an event button sends that event with the JSON payload next to it, and the quick triggers at the top raise the external events a car would raise and the stock GUI cannot reach by itself, such as reverse gear or an incoming call. The header shows the open screen. A box at the bottom sends a raw MMUI frame. The console is published on loopback only, as the rest of the preview is.
- `preview up --vnc [--vnc-port n]` adds a live view on `vnc://127.0.0.1:5900`. The VNC server has no password and is published on loopback only, but other containers on the same engine network can reach it.

#### Running the simulator

The simulator is the car's head unit on your desk: the stock GUI, in the same Opera 12.10 the car runs, against a
model of a parked vehicle instead of the car's own backend. Your package is installed into it, so a skin or an app
looks and behaves as it will on the unit, with no unit present.

The stock GUI is not shipped with the SDK: it comes from your own baseline (`baseline import` from an update file,
or `baseline check` against a directory). Record it once; `--stock` then finds it.

```sh
revised-sdk preview up --accept-opera-license --stock --vnc
```

That builds the project, starts the fake unit and a headless Opera, installs the package and prints three
addresses:

- the page, `http://127.0.0.1:8750/jci/gui/index.html`, to open in your own Opera if you want the GUI in a browser;
- the live view, `vnc://127.0.0.1:5900`, the screen itself, in any VNC client, with mouse and keyboard (no password,
  loopback only);
- the trigger console, `http://127.0.0.1:8761/`, described below.

**Working in it.**

- `preview key up down left right enter back home` sends the car's knob and hardware keys. In the live view, click
  the screen once so Opera takes the keyboard, and the same keys work there, with `H` for Home.
- `preview ctx <uiaId> <ctxtId>` opens any stock screen directly, including those no menu reaches.
- `preview shot <file.png>` saves a screenshot inside the project; `preview eval '<js>'` runs JavaScript in the
  page and prints the result; `preview logs [n]` shows the last log lines.
- `preview restart` rebuilds the project, installs it and starts a new Opera, because Opera caches images: a changed
  PNG shows only after it. The screen you were on comes back, and the page is never reloaded.
- `preview down` stops everything.

Keep one preview at a time: it publishes fixed loopback ports, so a second one cannot start while the first holds
them.

#### What the simulator covers

The simulator ships a model for each stock app listed below. Each model answers the GUI's own events from the snapshot, the same way the car does, and keeps a change for the life of the preview.

**Fully emulated.** The screens, controls and changes work, and a change shows again when you leave the screen and come back.

- Radio and media: FM and AM radio (now playing, tuning, seek, presets, the FM station list), USB audio (track list, play, pause, next, previous), Bluetooth audio (now playing, shuffle, repeat, scan, folder browsing), CD (a data disc with folders, track and folder lists, repeat and shuffle), DAB (now playing, seek, band, link and traffic announcement settings) and the auxiliary input (its connection status). Favorites has the radio tab: store and delete presets, and a preset tunes the radio.
- Settings: the Display, Clock, Devices, System, Safety, Sound and Vehicle tabs, with working controls (sliders, toggles, lists, the time zone list), and the Wi-Fi network list and mode switch reached from Devices. The HUD tab opens, but no model draws its screen, so it shows the stock empty state.
- Data apps: contacts, text messages and email (lists and detail screens), recent calls and the dial pad, eco energy, the intelligent drive master, driver identification, scheduled maintenance, vehicle data transfer, the warning guide and the engine oil level gauge.
- The Home, Applications, Entertainment and Communication menus, with the status bar, the unread counters and the active call item.

**Emulated as far as the first screen of a deep flow.** The app opens and its first screen is drawn from the snapshot; the steps after it are not modelled.

- Favorites: the edit screens (replace, move and rename) and the delete confirmation. Storing, deleting and tuning a preset work.
- Phone calls: a call is answered at once and the call screen works (mute, end, a second call, merging, switching and the DTMF keypad). There is no ringing, no connecting state and no remote party.
- Bluetooth pairing: the device list and the Discoverable screen with a made-up passkey. Pairing never completes.
- CarPlay: the device list and the per-device screen, and the remove confirmation. Android Auto: the first-use consent screen.
- Wi-Fi (the list and mode switch above are fully emulated; the steps after choosing a network are not): choosing a network opens its Connect or Disconnect screen, and a remembered network opens its delete confirmation. The confirmations themselves, the password keyboard and the connection do not run.
- System update, reached from Settings (About and the music database row): the first screens and the installed versions. Nothing is searched or installed.
- Replying to a text message or an email, and the Mobile 911, diagnostics, tutorial, HD traffic and backup camera apps: the first screen only. Mobile 911, diagnostics, tutorial and backup camera have no menu entry, so they open only through `preview ctx`.

The rule behind the second category: dialogs and confirmations, connect and error notices, the on-screen keyboard, pairing completion, call progress, and composing or sending a message stop at the first screen. A button that would start one of them does nothing here. This is the model's limit, not a bug in your project.

**Deliberately not emulated.** Eight stock apps are out of scope: `aharadio`, `pandora`, `stitcher`, `xmdata`, `xmaudio`, `satradio`, `tv` and `dvd`. Their source rows in the menus show as disabled, and their screens show the stock empty state.

**Native surfaces are not rendered.** The navigation map, the reverse camera and the TV picture are drawn by the car's native layer, not by the HTML GUI, and the simulator has no such layer. Where a screen's stock context declares a native surface, the preview paints a labelled placeholder behind the GUI instead: the kind of surface, the line "native surface, not rendered in the preview", and the surface name. The status bar and the screen's own controls stay on top and keep working. Projection (CarPlay and Android Auto) declares no native surface; the stock GUI marks its screen as a transparent screen without controls, and the preview paints a "Projection" placeholder for it the same way. The system start and exit logos get no placeholder, because they are short transition animations. Navigation from Home opens the map placeholder; `preview ctx emnavi Compass` shows the compass.

Every screen the GUI can show is reachable with `preview ctx`, but a screen of an app not listed above shows its stock empty state.

#### The snapshot

The model answers from a fixed snapshot of a fictitious vehicle: the radio bands and stations, a USB device with twelve tracks, the settings values and the clock, and the data the other apps show (a paired phone, contacts and messages, Wi-Fi networks, a disc, DAB services and the like). The snapshot is made up. It holds no data from any real unit.

- The radio bands use the North American grid the GUI starts with: FM in steps of 0.2 MHz up to 107.9 MHz, AM 530 to 1710 kHz in steps of 10 kHz. The snapshot's FM band starts at 87.5 MHz, where the stock North American band starts at 87.7 MHz. A European unit has other bands (FM 87.5 to 108.0 MHz in steps of 0.1 MHz, AM 531 to 1602 kHz in steps of 9 kHz); the simulator does not model them.
- The simulator shows every variant of a screen the stock code can render. It does not copy a particular car, so a Settings tab, a menu item or a toggle that a real unit hides because of its region or equipment shows up here.
- A change you make in the GUI (a station, a slider, a toggle) is kept for the life of the preview and shown again when you leave the screen and come back. It is fictitious: nothing is saved, and `preview up` or `preview down` starts again from the snapshot. Nothing reaches a unit.

#### Known limit of the automated check

The end-to-end script drives Home, Applications, Entertainment, Settings, Back and Home with knob keys, and asserts the focus or the screen after each key. The lists below Home (the radio station list, the USB track list, the Settings tab bar) are reached with the GUI's own events sent through `preview eval`, because the script does not know where focus sits on those screens after they open. Knob and touch use of those screens is checked by hand in the live view.

#### The trigger console

`preview up` publishes a page on `http://127.0.0.1:8761/` that drives the simulator from a browser. It is the
simulator's own backend with a front end on it, not a separate program: the same process that answers the GUI's
events serves the console, so what you fire there and what you click on the screen act on one model and one
screen. The GUI needs no change and never knows the difference.

**What it is for.** The car raises events the GUI itself cannot raise: reverse gear, an incoming call, a collision.
The stock GUI has no button for those, and some screens have no menu entry at all. The console is the car side of
that conversation, so you can put the screen you are skinning in front of you without the car.

**The page.**

- The header shows the open screen (`<uiaId>/<ctxtId>`), refreshed every two seconds, and says when no GUI is
  connected. The filter box next to it narrows the list to the apps, screens or events whose names match.
- **Quick triggers** are the external events: reverse gear, the parking sensors, an incoming call, the collision
  notice, Home and Back.
- Then one section per app, with every screen and every event the simulator has for it. A **screen** button opens
  that screen. An **event** button sends that event; the field next to it holds its payload, as JSON, and may be
  left empty. The payload is the object the GUI itself would send, so `{"phoneNumber": "555-0142"}` is a number for
  a call and `{"volume": 20}` a volume for a slider; an event whose handler reads nothing ignores whatever you type.
- The box at the bottom sends a raw MMUI frame, for a message no event of the model produces.
- **Volume knob and mute** is the amplifier, which is the car and not the GUI: the buttons send the message the
  car sends and the screen answers with its own notification. The source selector picks which volume the knob
  turns (the audio volume, the in-call volume, the guidance volume, which stops at 62, the ringtone, and the TV,
  disc and auxiliary volumes), the slider and the two buttons move the level between 0 and 63, and the mute button
  switches the mute overlay. The level is the knob's, so it is the console's and not the model's: a reloaded page
  starts again at 32, and nothing on the screen remembers it either, because the stock GUI only shows the
  notification.

**Driving it from a script.** The same four routes answer `curl`, which is how the CLI itself opens a screen:

```sh
curl 127.0.0.1:8761/catalog                                      # every app, screen and event, as JSON
curl 127.0.0.1:8761/top                                          # the open screen, and whether a GUI is connected
curl -X POST 127.0.0.1:8761/ctx/backupparking/BUCAndPSMDisplay   # open a screen
curl -X POST 127.0.0.1:8761/ev -d '{"uia":"phone","id":"CallRecent","payload":{"phoneNumber":"555-0142"}}'
curl -X POST 127.0.0.1:8761/send -d '{"msgType":"msg","msgId":"StatusPhoneCall","uiaId":"system","params":{"payload":{"phoneCallStatus":"ActiveCall"}}}'
```

**What to expect.**

- The catalog is built from the model when the preview starts, so it lists what this simulator actually has, and
  an app with no model has no section.
- A screen button opens the screen the way `preview ctx` does, not the way a menu does: a screen whose template
  needs its parent list gets the parent first, and the screen you came from stays on the Back stack.
- An event acts on the model, not on the open screen. Firing one for an app whose screen is closed changes that
  app's state and leaves the screen where it is, which is what the car does. Events of the audio transport answer
  only for the source that is active.
- Everything is fictitious and lives in the preview: `preview down` and the next `preview up` start again from the
  snapshot, and nothing reaches a unit.
- The console is published on loopback only, like the rest of the preview. It takes no authentication and drives
  the screen, so do not forward its port.
