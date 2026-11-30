// Phone app module: dial pad, recent calls list, and a call that stays at the dialing screen.
//
// Contract ids (names only), read from the stock phone app:
//   phone  PbConnectStatus   payload { connStatus: "connected", deviceId }       once per GUI page (connect); the lists need it
//   phone  DbGreyOut         payload { ContactsDb, CallHistoryDb }               false lets the list fetch; the default is greyed out
//   phone  ActiveCallInfo    payload.activeCallInfoMsg { type: "Connecting", callId, cmuorphone, mute: "on" | "off", phoneNumber, isActive }
//   system StatusPhoneCall   payload { phoneCallStatus }                         "Connecting" or "ActiveCall" adds the Active Call menu item
//   screens  DialPad, RecentCalls (payload { recentTab: 1 | 2 }), ActiveCall
//   events   DialpadUpdateNumericField   payload { phoneNumber }                 the digits typed so far
//   events   CallDialpadNumber                                                   calls the typed digits
//   events   CallRecent, SystemRedial    payload { phoneNumber }                 call a number from a list row or the redial button
//   events   SelectRecentCallsToggle     payload { recentTab }                   the tab switch; routes.json re-enters RecentCalls in place
//   events   SelectMuteCall, SelectEndCall                                       controls on the call screen
//   events   SelectCMUAudio                                                       audio route button; flips cmuorphone of ActiveCallInfo between "Vehicle" and "Handset"
//   dbapi    pb/OpenCallHistoryDb, pb/GetCallHistory, pb/CloseCallHistoryDb
//            GetCallHistory params { deviceId, limit, offset, category: "LastAll" | "Missed" | "Dialled", sort }
//            reply { eCode, count, totalCount, offset, callHistories: [{ id, displayName, number, category, timestamp }] }
// state.phone: deviceId, calls (newest first), number (the dial pad digits), call (null or { callId, number, type, mute, audio: "Vehicle" | "Handset" }), recentTab.
// The pb contact calls (GetContactByMatchedNumber and the others) belong to the contacts module.
//
// Deep flows stop at their first screen. A call goes to ActiveCall in "Connecting" and no further: it never connects, rings,
// times out or ends by itself. These controls are inert: SelectAddCall, SelectDtmfShow, SelectDtmfHide, SelectKeypadDigit.
// Control panel buttons left unmapped: SelectComMenu (the target screen is chosen by the native MMUI; no stock GUI source names it),
// SelectMergeCall (it exists only on the two-call layouts ActiveCall1, ActiveCall2 and ActiveCallMerged, which are not shown because
// this module holds one call) and SelectSwitchCall (present but disabled on the one-call ActiveCall layout).
// Not emulated: incoming calls, call waiting, conference, disambiguation and confirmation screens, DTMF screens, the redial
// lookup of the last dialled number, and CHAutoStatus. Without a state change the Missed and All tabs show the same fixed history.
//
// Variants. The call screen has one layout per call state (Connecting is shown; ActiveCall, ActiveCall1, ActiveCall2,
// ActiveCallMerged and the DTMF variants are not shown).

var NUMBER = /^[0-9*#+-]{1,30}$/;
var CATEGORY = { LastAll: null, Missed: "Missed", Dialled: "Dialled" };
var BAD = { eCode: 1 };

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "phone", params: { payload: payload } }; }
function status(type) { return { msgType: "msg", msgId: "StatusPhoneCall", uiaId: "system", params: { payload: { phoneCallStatus: type } } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v >= 0; }
function known(s, p) { return p && p.deviceId === s.phone.deviceId; }

function callInfo(call) {
  return msg("ActiveCallInfo", { activeCallInfoMsg: { type: call.type, callId: call.callId, cmuorphone: call.audio || "Vehicle", mute: call.mute, phoneNumber: call.number, isActive: true } });
}

// Starts a call at the dialing screen. Other modules call this too (a number on a contact). One call at a time.
function startCall(s, number) {
  if (s.phone.call || typeof number !== "string" || !NUMBER.test(number)) return {};
  s.phone.call = { callId: 1, number: number, type: "Connecting", mute: "off" };
  s.phone.number = "";
  return { frames: [status("Connecting")], go: "phone/ActiveCall" };
}

// the phone numbers the contact of that name holds (the sender of a message), or none
function numbersOf(s, name) {
  var c = s.contacts.contacts.filter(function (x) { return x.displayName === name; })[0];
  return c ? c.numbers.map(function (n) { return n.number; }) : [];
}

function history(s, p) {
  if (!known(s, p) || !whole(p.limit) || !whole(p.offset) || !CATEGORY.hasOwnProperty(p.category)) return BAD;
  var want = CATEGORY[p.category], list = s.phone.calls.filter(function (c) { return want === null || c.category === want; })
    .sort(function (a, b) { return b.timestamp - a.timestamp; }), page = list.slice(p.offset, p.offset + p.limit);
  return { eCode: 0, count: page.length, totalCount: list.length, offset: p.offset, callHistories: page };
}

var phone = {
  ctx: {
    ActiveCall: function (s) { return s.phone.call ? [callInfo(s.phone.call)] : []; }
  },
  payload: {
    RecentCalls: function (s) { return { recentTab: s.phone.recentTab }; }
  },
  events: {
    DialpadUpdateNumericField: function (s, p) {
      if (typeof p.phoneNumber === "string" && (p.phoneNumber === "" || NUMBER.test(p.phoneNumber))) s.phone.number = p.phoneNumber;
      return {};
    },
    CallDialpadNumber: function (s) { return startCall(s, s.phone.number); },
    CallRecent: function (s, p) { return startCall(s, p.phoneNumber); },
    SystemRedial: function (s, p) { return startCall(s, p.phoneNumber); },
    SelectRecentCallsToggle: function (s, p) {
      if (p.recentTab === 1 || p.recentTab === 2) s.phone.recentTab = p.recentTab;
      return {};
    },
    SelectMuteCall: function (s) {
      var c = s.phone.call;
      if (!c) return {};
      c.mute = c.mute === "on" ? "off" : "on";
      return { frames: [callInfo(c)] };
    },
    // the audio route button moves the call between the car and the handset; the GUI sets its button from the answer
    SelectCMUAudio: function (s) {
      var c = s.phone.call;
      if (!c) return {};
      c.audio = c.audio === "Handset" ? "Vehicle" : "Handset";
      return { frames: [callInfo(c)] };
    },
    SelectEndCall: function (s) {
      if (!s.phone.call) return {};
      s.phone.call = null;
      return { frames: [status("NoCall")], go: "back" };
    }
  },
  dbapi: {
    "pb/OpenCallHistoryDb": function (s, p) { return known(s, p) ? { eCode: 0 } : BAD; },
    "pb/CloseCallHistoryDb": function (s, p) { return known(s, p) ? { eCode: 0 } : BAD; },
    "pb/GetCallHistory": history
  },
  after: {
    connect: function (s) {
      return [msg("PbConnectStatus", { connStatus: "connected", deviceId: s.phone.deviceId }), msg("DbGreyOut", { ContactsDb: false, CallHistoryDb: false })];
    }
  }
};

module.exports = { apps: { phone: phone }, startCall: startCall, numbersOf: numbersOf };
