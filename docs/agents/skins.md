## Skins

A skin is a package with `category: Skins` and no app. It changes stock HMI files through `changes:` in `mod.yaml`. Start from the template: `revised-sdk new skin myskin`. It replaces the screen background (`/jci/gui/common/images/background.png`, a whole-file PNG) and, with a three-way diff of `/jci/gui/common/controls/List2/css/List2Ctrl.css`, changes the colour of the first text line of `style01` list items only. Other list styles keep their colour: for example, the FM station rows use `style06` and stay white. Each list style has its own rule in that file, so each style you want to change needs its own hunk in the diff.

### Ownership and switching

A package owns the stock files it replaces whole-file. Installing a skin that replaces a file another installed package also replaces whole-file is a switch: the store uninstalls the other package and installs the new one in one step, and its confirm pane shows `Replaces: <title>` first. A whole-file change and a `three-way` diff on the same file from different packages conflict: the install is refused and names the other package. `three-way` diffs from different packages stack when they apply. When the last package that changes a file is uninstalled, the stock file is restored.

### PNG size

A whole-file PNG must have the exact pixel size of the stock PNG it replaces (lint rule `png-size`). Get the size from the published list:

```sh
revised-sdk baseline png-size /jci/gui/common/images/background.png     # prints: 800 480
```

### CSS is a diff, never a full file

Change a stock CSS file with a `three-way` unified diff, never with a whole-file copy. The diff carries only your changed lines and the few context lines the unified format needs to place them. Context lines are short fragments of the stock file, never the whole file. A full copy of a stock file is stock content, and a package never carries stock content. A diff also applies on top of the stock file the unit has, so it keeps working next to other changes. Lint checks the lines the diff adds against the CSS rules and, with a local baseline, applies the diff to the stock file (`diff-apply`).

Without a recorded baseline, `lint` and `build` do not apply diffs: they only warn (`no-baseline`), and a diff that does not fit the stock file is found only when the package is installed. Record a baseline with `baseline check` and run `lint` and `build` with it before you publish.

### Asset workflow

1. Measure: `revised-sdk baseline png-size <live>` for each PNG you replace.
2. Draw: keep the art as SVG in `src/`, at that size (`width`, `height` and `viewBox`).
3. Render: `sh tools/render.sh` in the SDK image (it has `rsvg-convert`) writes the PNG at the stock size.
4. Check: `revised-sdk lint`. With a baseline recorded by `baseline check`, lint also applies every diff.
5. Build: `revised-sdk build`.
6. Look: `revised-sdk preview up --accept-opera-license --stock`, then `preview ctx` to open a screen and `preview shot` to save it.
7. Look again: edit the project, then run `revised-sdk preview restart` (no separate `build`). It builds, installs the package into the running preview and restarts Opera, because Opera caches images and a changed PNG only shows after a restart. The same screen comes back, with the same station or tab.

### Preview against the stock GUI

- `preview up --stock [dir]` runs the stock GUI from the baseline directory (default: the one `baseline check` recorded) with stub sockets, then builds the project and installs it, so your changes show on the stock screens. The baseline is mounted read-only. The copy of the GUI lives in the container, and every `up` starts from a fresh copy.
- `preview ctx <uiaId> <ctxtId>` opens a stock screen, for example `preview ctx system Entertainment` or `preview ctx fmradio StationList`. Ids are letters, digits or `_`.
- The stub backend is a model of one fictitious, parked vehicle (the snapshot, below), so the stock screens behave as they do in the car. Selecting a Home tile opens Applications, Communication, Entertainment or Settings (Navigation opens the compass screen the stock GUI shows when no map is available). The Entertainment menu opens FM radio, AM radio, USB audio, Bluetooth audio, the auxiliary input, CD, DAB and the wireless CarPlay list. It shows the wireless CarPlay row but not the USB CarPlay or Android Auto rows, because the stock GUI treats those and USB audio as mutually exclusive and showing them would hide USB audio. `preview key left` and `right` move the Home drum (it starts on Communication) and `preview key enter` opens the item in focus. `preview key back` returns to the previous screen and `preview key home` to Home. In the live view, click the screen once so Opera takes the keyboard focus; then `H` also goes Home. Screens opened with `preview ctx` also return with Back. A key sent the instant the screen changes can be lost while the new screen is still drawing: wait for the new screen (`preview eval 'framework.getCurrCtxtId()'`), and send the key again if it was dropped.
- Known limit of the automated check: the end-to-end script drives Home, Applications, Entertainment, Settings, Back and Home with knob keys, and asserts the focus or the screen after each key. The lists below Home (the radio station list, the USB track list, the Settings tab bar) are reached with the GUI's own events sent through `preview eval`, because the script does not know where focus sits on those screens after they open. Knob and touch use of those screens is checked by hand in the live view.
- `preview restart` builds the project, installs the package into the running preview and starts a new Opera process, because Opera caches images. It never reloads the page, and the screen you were on comes back. It needs a package project (it builds and reads the package name from `mod.yaml`), so it fails from a directory that is not one.
- `preview up --vnc [--vnc-port n]` adds a live view on `vnc://127.0.0.1:5900`. The VNC server has no password and is published on loopback only, but other containers on the same engine network can reach it.

#### What the simulator covers

The simulator ships a model for each stock app listed below. Each model answers the GUI's own events from the snapshot, the same way the car does, and keeps a change for the life of the preview.

**Fully emulated.** The screens, controls and changes work, and a change shows again when you leave the screen and come back.

- Radio and media: FM and AM radio (now playing, tuning, seek, presets, the FM station list), USB audio (track list, play, pause, next, previous), Bluetooth audio (now playing, shuffle, repeat, scan, folder browsing), CD (a data disc with folders, track and folder lists, repeat and shuffle), DAB (now playing, seek, band, link and traffic announcement settings) and the auxiliary input (its connection status). Favorites has the radio tab: store and delete presets, and a preset tunes the radio.
- Settings: the Display, Clock, Devices, System, Safety, Sound and Vehicle tabs, with working controls (sliders, toggles, lists, the time zone list), and the Wi-Fi network list and mode switch reached from Devices. The HUD tab opens, but no model draws its screen, so it shows the stock empty state.
- Data apps: contacts, text messages and email (lists and detail screens), recent calls and the dial pad, eco energy, the intelligent drive master, driver identification, scheduled maintenance, vehicle data transfer, the warning guide and the engine oil level gauge.
- The Home, Applications, Entertainment and Communication menus, with the status bar, the unread counters and the active call item.

**Emulated as far as the first screen of a deep flow.** The app opens and its first screen is drawn from the snapshot; the steps after it are not modelled.

- Favorites: the edit screens (replace, move and rename) and the delete confirmation. Storing, deleting and tuning a preset work.
- Phone calls: a call opens the call screen in the connecting state and stays there. It never connects, rings or ends.
- Bluetooth pairing: the device list and the Discoverable screen with a made-up passkey. Pairing never completes.
- CarPlay: the device list and the per-device screen, and the remove confirmation. Android Auto: the first-use consent screen.
- Wi-Fi (the list and mode switch above are fully emulated; the steps after choosing a network are not): choosing a network opens its Connect or Disconnect screen, and a remembered network opens its delete confirmation. The confirmations themselves, the password keyboard and the connection do not run.
- System update, reached from Settings (About and the music database row): the first screens and the installed versions. Nothing is searched or installed.
- Replying to a text message or an email, and the Mobile 911, diagnostics, tutorial, HD traffic and backup camera apps: the first screen only. Mobile 911, diagnostics, tutorial and backup camera have no menu entry, so they open only through `preview ctx`.

The rule behind the second category: dialogs and confirmations, connect and error notices, the on-screen keyboard, pairing completion, call progress, and composing or sending a message stop at the first screen. A button that would start one of them does nothing here. This is the model's limit, not a bug in your project.

**Deliberately not emulated.** Eight stock apps are out of scope: `aharadio`, `pandora`, `stitcher`, `xmdata`, `xmaudio`, `satradio`, `tv` and `dvd`. Their source rows in the menus show as disabled, and their screens show the stock empty state.

**Native surfaces are not rendered.** The navigation map, the reverse camera and the TV picture are drawn by the car's native layer, not by the HTML GUI, and the simulator has no such layer. Where a screen's stock context declares a native surface, the preview paints a labelled placeholder behind the GUI instead: the kind of surface, the line "native surface, not rendered in the preview", and the surface name. The status bar and the screen's own controls stay on top and keep working. Projection (CarPlay and Android Auto) declares no native surface in the stock GUI, so it shows what the stock app draws itself: a near-blank screen with its corner buttons, or the device list. Navigation from Home opens the map placeholder; `preview ctx emnavi Compass` shows the compass.

Every screen the GUI can show is reachable with `preview ctx`, but a screen of an app not listed above shows its stock empty state.

#### The snapshot

The model answers from a fixed snapshot of a fictitious vehicle: the radio bands and stations, a USB device with twelve tracks, the settings values and the clock, and the data the other apps show (a paired phone, contacts and messages, Wi-Fi networks, a disc, DAB services and the like). The snapshot is made up. It holds no data from any real unit.

- The radio bands use the North American grid the GUI starts with: FM in steps of 0.2 MHz up to 107.9 MHz, AM 530 to 1710 kHz in steps of 10 kHz. The snapshot's FM band starts at 87.5 MHz, where the stock North American band starts at 87.7 MHz. A European unit has other bands (FM 87.5 to 108.0 MHz in steps of 0.1 MHz, AM 531 to 1602 kHz in steps of 9 kHz); the simulator does not model them.
- The simulator shows every variant of a screen the stock code can render. It does not copy a particular car, so a Settings tab, a menu item or a toggle that a real unit hides because of its region or equipment shows up here.
- A change you make in the GUI (a station, a slider, a toggle) is kept for the life of the preview and shown again when you leave the screen and come back. It is fictitious: nothing is saved, and `preview up` or `preview down` starts again from the snapshot. Nothing reaches a unit.
