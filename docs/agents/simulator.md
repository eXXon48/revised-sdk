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
