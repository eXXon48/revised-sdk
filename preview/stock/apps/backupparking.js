// Backup camera and parking sensor app module: the stock no-signal notice. No camera image is drawn.
// The notice declares the native surface as its visible surface, so the native layer paints it. The Opera layer adds only the
// ScreenSettings2Ctrl chrome (adjust disabled, tabs invisible, one secondary button with empty labels) and sets no text. The
// two corner buttons are the complete Opera-side state. The preview paints a labelled "Reverse camera" placeholder behind it
// (preview/stub/preview/surfaces.js); the camera image itself is not drawn.
//
// Contract ids (names only), read from the stock backupparking app (its _contextTable and event senders):
//   screens  NoVideoSignalNotification (the shown screen), BackupCameraDisplay, ParkingSensorDisplay, BUCAndPSMDisplay, VideoSettings,
//            and the TVM variants of the display screens
//   events   SelectVideoSettings, the slider events of VideoSettings, AdjustAvailable (sent by the screen when it is ready)
// Entry: no menu reaches this app. It opens on the control port (jump target backupparking/NoVideoSignalNotification).
// No state section, and no data msg is sent.
//
// Decision. No msg is sent on connect: the no-signal screen takes no data.
// Variants. The display screens draw the native camera surface. The static stand-in is the stock no-signal state
// (R19 and R20), and the display screens, VideoSettings and the TVM variants are not reachable: they have nothing to draw
// without the surface, and the labelled placeholder from surfaces.js is the only picture they get when opened with `preview ctx`.
// Inert: every event of this app (SelectVideoSettings, the slider events, AdjustAvailable). No GUI-driven change, so there
// is no state to change.

module.exports = {};
