// Diagnostics app module: the first screen only. Nothing is diagnosed.
//
// Contract ids (names only), read from the stock diag app (its _contextTable and event senders):
//   screens  Diagnostics (test template)
//   events   DiagLoaded (sent by the screen when it is ready), and the test requests the diagnostic menu sends
// Entry: no menu reaches this app. It opens on the control port (jump target diag/Diagnostics). No state section, no data msg.
//
// Decision. No msg is sent on connect: the first screen takes no data.
// Variants. The test pages the diagnostic menu opens next are native or need a running diagnosis; they are not reachable.
// Inert: every event of this app (DiagLoaded and the test requests). No GUI-driven change, so there is no state to change.

module.exports = {};
