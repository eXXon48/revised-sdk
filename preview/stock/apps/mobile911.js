// Mobile 911 app module: the collision notice. No call is placed.
//
// Contract ids (names only), read from the stock mobile911 app (its _contextTable and _messageTable):
//   screens  CollisionDetectedDialog (the shown screen), Active911CallConnecting, Active911CallConnected, CallOnMobileDevice,
//            SearchingFor911Phone, PhoneNotFound, NoConnectionUsePhoneAlert, NoConnectionRetryingAlert
//   msgs     TimeIn, ShowPSAPInfoInscription and the call state msgs; not sent
// Entry: no menu reaches this app. It opens on the control port (jump target mobile911/CollisionDetectedDialog). No state section.
//
// Decision. No msg is sent on connect: the call state msgs start countdown timers or describe a live call, and no call exists.
// Variants. The screens of a call in progress, the phone search and the connection alerts need a call or a phone; they are not
// reachable.
// Dialog button (ruling R29): Cancel Call of CollisionDetectedDialog (HangUp) closes the dialog and nothing else (routes.json): no call is
// placed or ended. The other events of this app (TransferToHandset and the call events) are inert: no GUI-driven change, so there is
// no state to change.

module.exports = {};
