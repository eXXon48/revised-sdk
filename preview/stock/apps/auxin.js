// Auxiliary input app module: the one AuxInActive screen and the connection status of the jack.
//
// Contract ids (names only), read from the stock auxin app:
//   auxin  Sbn_DeviceStatus   payload { status: "CONNECTED_IDLE" | "DISCONNECTED" }   status bar notice, once per screen
//   screen AuxInActive        now playing screen with the two buttons below
//   events SelectSource, SelectSettings   control panel buttons; both only navigate (routes.json)
// state.auxin.status holds the status. The app has no event that changes it, no list and no range, so there is no
// state write to echo; a status the GUI does not know is not sent.
//
// Variants. The jack is shown as plugged in; the removed status is what the car sends when the cable is pulled.

var STATUS = ["CONNECTED_IDLE", "DISCONNECTED"];

module.exports = {
  ctx: {
    AuxInActive: function (s) {
      if (STATUS.indexOf(s.auxin.status) < 0) return [];
      return [{ msgType: "msg", msgId: "Sbn_DeviceStatus", uiaId: "auxin", params: { payload: { status: s.auxin.status } } }];
    }
  }
};
