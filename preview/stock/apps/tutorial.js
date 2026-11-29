// Tutorial app module: the static tutorial screens.
//
// Contract ids (names only), read from the stock tutorial app (its _contextTable):
//   screens  TutorialSelection, Tutorial1, Tutorial2, Tutorial3, Tutorial4
// Entry: no menu reaches this app. It opens on the control port (jump target tutorial/TutorialSelection). No state section, no data msg.
//
// Decision. No msg is sent on connect: the screens are static.
// Variants. None shown beyond the screens listed; the selection list is the first screen.
// Inert: the screens send no events. Tutorial1 to Tutorial4 are opened from the selection list in the stock app; the simulator
// has no route for the list rows, so they are not reached from any control. No GUI-driven change, so there is no state to change.

module.exports = {};
