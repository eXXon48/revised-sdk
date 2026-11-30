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

**Native surfaces are not rendered.** The navigation map, the reverse camera and the TV picture are drawn by the car's native layer, not by the HTML GUI, and the simulator has no such layer. Where a screen's stock context declares a native surface, the preview paints a labelled placeholder behind the GUI instead: the kind of surface, the line "native surface, not rendered in the preview", and the surface name. The status bar and the screen's own controls stay on top and keep working. Projection (CarPlay and Android Auto) declares no native surface; the stock GUI marks its screen as a transparent screen without controls, and the preview paints a "Projection" placeholder for it the same way. The system start and exit logos get no placeholder, because they are short transition animations. Navigation from Home opens the map placeholder; `preview ctx emnavi Compass` shows the compass.

Every screen the GUI can show is reachable with `preview ctx`, but a screen of an app not listed above shows its stock empty state.

#### The snapshot

The model answers from a fixed snapshot of a fictitious vehicle: the radio bands and stations, a USB device with twelve tracks, the settings values and the clock, and the data the other apps show (a paired phone, contacts and messages, Wi-Fi networks, a disc, DAB services and the like). The snapshot is made up. It holds no data from any real unit.

- The radio bands use the North American grid the GUI starts with: FM in steps of 0.2 MHz up to 107.9 MHz, AM 530 to 1710 kHz in steps of 10 kHz. The snapshot's FM band starts at 87.5 MHz, where the stock North American band starts at 87.7 MHz. A European unit has other bands (FM 87.5 to 108.0 MHz in steps of 0.1 MHz, AM 531 to 1602 kHz in steps of 9 kHz); the simulator does not model them.
- The simulator shows every variant of a screen the stock code can render. It does not copy a particular car, so a Settings tab, a menu item or a toggle that a real unit hides because of its region or equipment shows up here.
- A change you make in the GUI (a station, a slider, a toggle) is kept for the life of the preview and shown again when you leave the screen and come back. It is fictitious: nothing is saved, and `preview up` or `preview down` starts again from the snapshot. Nothing reaches a unit.

#### Known limit of the automated check

The end-to-end script drives Home, Applications, Entertainment, Settings, Back and Home with knob keys, and asserts the focus or the screen after each key. The lists below Home (the radio station list, the USB track list, the Settings tab bar) are reached with the GUI's own events sent through `preview eval`, because the script does not know where focus sits on those screens after they open. Knob and touch use of those screens is checked by hand in the live view.
