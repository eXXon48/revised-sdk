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
