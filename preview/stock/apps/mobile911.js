// Mobile 911 app module: the collision notice and an emergency call that is answered at once. No call is really placed.
//
// Contract ids (names only), read from the stock mobile911 app (its _contextTable, _messageTable and event senders):
//   screens  CollisionDetectedDialog (Cancel Call sends HangUp), Active911CallConnecting, Active911CallConnected, CallOnMobileDevice,
//            SearchingFor911Phone (Cancel sends common Global.Cancel), PhoneNotFound (OK sends HangUp),
//            NoConnectionUsePhoneAlert (Back sends common Global.GoBack, Retry sends SelectRetry), NoConnectionRetryingAlert
//   msgs     StartElapsedTimeCount, EndElapsedTimeCount (no payload read); TimeIn, ShowPSAPInfoInscription and DisableTransfer: not sent
//   events   HangUp               the red button of every call screen and the button of the notice and of PhoneNotFound
//            BargeIntoCall        Connected only; the screen greys its own button
//            TransferToHandset    Connecting and Connected: moves the call to the phone
//            TransferFromHandset  CallOnMobileDevice: brings it back to the car
//            SelectRetry          Retry of NoConnectionUsePhoneAlert
// Entry: stock reaches this app from the vehicle (a collision detected by the car) and no menu or setting opens it; the Mobile 911 rows
// of Settings only switch the feature (syssettings MobileEmergencyNumber). The simulator keeps the control port as the way in: the jump
// targets mobile911/CollisionDetectedDialog (the notice) and mobile911/Active911CallConnected, mobile911/Active911CallConnecting and
// mobile911/CallOnMobileDevice (a call). The stock Applications list has a fixed set of rows, none of them for this app, so no row opens it.
// state.mobile911: call (null, or { audio: "Vehicle" | "Handset", barged }).
//
// Outcomes the simulator picks (the stock GUI names the events, and the call itself is native, so it names no result):
//   - The call is answered at once, as in the phone app: no countdown, no connecting phase, no timer. Opening a call screen puts the call
//     up if there is none (the screen is the truth) and makes its audio match the screen: Connecting and Connected are the vehicle,
//     CallOnMobileDevice is the handset. Connecting is never shown by a transition, only by the control port.
//   - TransferToHandset puts the call on the handset and CallOnMobileDevice replaces the call screen; TransferFromHandset undoes it with
//     Connected replacing it. A pair over state.mobile911.call.audio, repeatable. BargeIntoCall records call.barged (it has no screen of
//     its own); a repeat changes nothing.
//   - HangUp, from any screen of this app, ends the call (if any) and leaves every screen of the app at once: the Back stack is unwound with
//     go "back" and unwind set to the screens of the app, so the screen below them (or Home) is shown and no screen built from the ended
//     call is left to go back to. Without a call it only closes the notice or the alert, as before.
//   - Leaving a call screen by Back (common Global.GoBack), Home or a Home long press (common Global.IntentHome, Global.IntentHomeLongPress)
//     ends the call: the call exists only on its screens, so leaving one while the call stayed up would strand it. Back unwinds the screens
//     as HangUp does; Home and the long press end the call and then go Home by their own routes. Menu up (common Global.MenuUp) does not
//     leave a call screen, so it does not end the call.
//   - SelectRetry, on NoConnectionUsePhoneAlert, answers the call at once and Connected replaces the alert. The alerts are reached by the
//     control port only: nothing in the simulator fails a call.
//   - StartElapsedTimeCount is sent when a call is put up and EndElapsedTimeCount when it ends. They only start and stop the screen's own
//     counter; the simulator has no clock for the call.
// Not emulated: the collision countdown (TimeIn), the PSAP inscription, the transfer lock (DisableTransfer), and the phone search.

var CALL = ["mobile911/Active911CallConnecting", "mobile911/Active911CallConnected", "mobile911/CallOnMobileDevice"];
var ALL = CALL.concat(["mobile911/CollisionDetectedDialog", "mobile911/SearchingFor911Phone", "mobile911/PhoneNotFound",
  "mobile911/NoConnectionUsePhoneAlert", "mobile911/NoConnectionRetryingAlert"]);

function msg(id) { return { msgType: "msg", msgId: id, uiaId: "mobile911", params: { payload: {} } }; }
function usable(c) { return !!c && (c.call === null || (typeof c.call === "object" && (c.call.audio === "Vehicle" || c.call.audio === "Handset"))); }

// puts the call up with that audio and says whether it had to be started
function answer(s, audio) {
  var made = s.mobile911.call === null;
  if (made) s.mobile911.call = { audio: audio, barged: false }; else s.mobile911.call.audio = audio;
  return made;
}
// the call screen's data: the elapsed counter starts with a call that has just been put up
function ctxOf(audio) {
  return function (s) {
    if (!usable(s.mobile911)) return [];
    return answer(s, audio) ? [msg("StartElapsedTimeCount")] : [];
  };
}
function end(s) {
  var had = s.mobile911.call !== null;
  s.mobile911.call = null;
  return { frames: had ? [msg("EndElapsedTimeCount")] : [], go: "back", unwind: ALL };
}

var mobile911 = {
  screens: ["CollisionDetectedDialog"],
  ctx: { Active911CallConnecting: ctxOf("Vehicle"), Active911CallConnected: ctxOf("Vehicle"), CallOnMobileDevice: ctxOf("Handset") },
  events: {
    HangUp: function (s) { return usable(s.mobile911) ? end(s) : {}; },
    BargeIntoCall: function (s, p, top) {
      if (!usable(s.mobile911) || s.mobile911.call === null || top !== CALL[1]) return {};
      s.mobile911.call.barged = true;
      return {};
    },
    TransferToHandset: function (s, p, top) {
      if (!usable(s.mobile911) || s.mobile911.call === null || (top !== CALL[0] && top !== CALL[1])) return {};
      s.mobile911.call.audio = "Handset";
      return { go: CALL[2], replace: true };
    },
    TransferFromHandset: function (s, p, top) {
      if (!usable(s.mobile911) || s.mobile911.call === null || top !== CALL[2]) return {};
      s.mobile911.call.audio = "Vehicle";
      return { go: CALL[1], replace: true };
    },
    SelectRetry: function (s, p, top) {
      if (!usable(s.mobile911) || top !== "mobile911/NoConnectionUsePhoneAlert") return {};
      return { frames: answer(s, "Vehicle") ? [msg("StartElapsedTimeCount")] : [], go: CALL[1], replace: true };
    }
  }
};

// Home leaves through its route row, so this only ends the call and sends the counter's end
function hangUpAtHome(s, p, top) {
  if (CALL.indexOf(top) < 0 || !usable(s.mobile911)) return {};
  var had = s.mobile911.call !== null;
  s.mobile911.call = null;
  return { frames: had ? [msg("EndElapsedTimeCount")] : [] };
}

var common = {
  events: {
    "Global.GoBack": function (s, p, top) { return CALL.indexOf(top) >= 0 && usable(s.mobile911) ? end(s) : {}; },
    "Global.IntentHome": hangUpAtHome,
    "Global.IntentHomeLongPress": hangUpAtHome
  }
};

module.exports = { apps: { mobile911: mobile911, common: common } };
