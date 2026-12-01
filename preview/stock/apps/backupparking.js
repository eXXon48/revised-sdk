// Backup camera and parking sensor app module: the stock no-signal notice and its mini view button. No camera image is drawn.
// The notice declares the native surface as its visible surface, so the native layer paints it. The Opera layer adds only the
// ScreenSettings2Ctrl chrome (adjust disabled, tabs invisible, one secondary button with empty labels) and sets no text. The
// two corner buttons are the complete Opera-side state. The preview paints a labelled "Reverse camera" placeholder behind it
// (preview/stub/preview/surfaces.js); the camera image itself is not drawn.
//
// Contract ids (names only), read from the stock backupparking app (its _contextTable, _messageTable and event senders):
//   screens  NoVideoSignalNotification (the shown screen), BackupCameraDisplay, ParkingSensorDisplay, BUCAndPSMDisplay, VideoSettings,
//            and the TVM variants of the display screens
//   msgs     MiniViewStatus payload { miniViewPSD }   miniViewOn | miniViewOff | noPS; sets the secondary button open or closed
//   events   SelectVideoSettings, the slider events of VideoSettings, AdjustAvailable (sent by the screen when it is ready)
//            MiniViewOn   sent when the secondary button has finished opening (the screen animates the open itself)
//            MiniViewOff  sent when the open secondary button is pressed; the screen waits for MiniViewStatus miniViewOff, then closes it
// Entry: no menu reaches this app. It opens on the control port (jump target backupparking/NoVideoSignalNotification).
// state.backupparking: miniView (true while the mini view is open).
//
// Decision. The reverse camera is a native surface the preview does not render, so the screen is the labelled placeholder plus the
// one thing Opera draws, the mini view button. The mini view is that button's state: MiniViewOn and MiniViewOff are a pair over
// state.backupparking.miniView and each is answered with MiniViewStatus (miniViewOn, miniViewOff), which is what the stock screen
// needs to close the button after MiniViewOff. Both stay on the screen they came from, which is leaveable with Back or Home like
// any other. The mini view starts closed and the state is sent on connect.
// Variants. The display screens draw the native camera surface. The static stand-in is the stock no-signal state
// (R19 and R20), and the display screens, VideoSettings and the TVM variants are not reachable: they have nothing to draw
// without the surface, and the labelled placeholder from surfaces.js is the only picture they get when opened with `preview ctx`.
// Inert: SelectVideoSettings, the slider events and AdjustAvailable: no GUI-driven change, so there is no state to change.
// Rejected: MiniViewOn and MiniViewOff from a screen that has no mini view button. A repeat of the state already set changes nothing but
// is still answered with MiniViewStatus, because the screen waits for it after MiniViewOff.

var SCREENS = ["backupparking/NoVideoSignalNotification", "backupparking/BUCAndPSMDisplay"];

function status(on) {
  return { msgType: "msg", msgId: "MiniViewStatus", uiaId: "backupparking", params: { payload: { miniViewPSD: on ? "miniViewOn" : "miniViewOff" } } };
}
function set(on) {
  return function (s, p, top) {
    var c = s.backupparking;
    if (!c || typeof c.miniView !== "boolean" || SCREENS.indexOf(top) < 0) return {};
    c.miniView = on;
    return { frames: [status(on)] };
  };
}

module.exports = {
  screens: ["NoVideoSignalNotification", "BUCAndPSMDisplay"],
  events: { MiniViewOn: set(true), MiniViewOff: set(false) },
  after: {
    connect: function (s) { return s.backupparking && typeof s.backupparking.miniView === "boolean" ? [status(s.backupparking.miniView)] : []; }
  }
};
