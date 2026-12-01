// Phone app module: dial pad, recent calls list, and the screens of a call that is answered at once.
//
// Contract ids (names only), read from the stock phone app:
//   phone  PbConnectStatus   payload { connStatus: "connected" | "noDevice", deviceId }   once per GUI page (connect); the lists need it
//   phone  DbGreyOut         payload { ContactsDb, CallHistoryDb }               false lets the list fetch; the default is greyed out
//                            Both follow the phone link (phonelink.js): noDevice and greyed out when no phone is connected over Bluetooth.
//   phone  ActiveCallInfo    payload.activeCallInfoMsg { type: "ActiveCall", callId, cmuorphone, mute: "on" | "off", phoneNumber, isActive }
//   system StatusPhoneCall   payload { phoneCallStatus }                         "ActiveCall" adds the Active Call menu item
//   screens  DialPad, RecentCalls (payload { recentTab: 1 | 2 }), AddCall, ActiveCall and the others below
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
// Outcomes the simulator picks (the stock GUI source does not name them):
//   - A call is answered at once: it goes to the ActiveCall screen with type "ActiveCall" and never rings, times out or fails. The
//     stock screen disables Add call, DTMF and Mute while a call is "Connecting", so a call that stayed there would leave those
//     controls unreachable.
//   - A second call (dialled while one is up, from the add-call lists, the dial pad, a recent call, a contact or a message) is answered
//     at once as well and becomes the active call; the first is on hold. The screens are ActiveCall1 (call 1 active), ActiveCall2
//     (call 2 active) and ActiveCallMerged, all fed by ConferenceCallInfo payload.conferenceCallInfoMsg { type, phoneNumber1,
//     phoneNumber2, cmuorphone, mute, isActive1, isActive2 }; the Mute and audio buttons act on both calls.
//     state.phone: call2 (null or { callId: 2, number }), active (1 or 2: the call the screen shows as active), merged, dtmf.
//   events   SelectAddCall            opens AddCall (routes.json); its rows send phone SelectContacts, SelectRecentCalls and SelectDialPad
//                                     (routes.json). The call dialled from there unwinds the Back stack to the one-call screen and replaces it.
//   events   SelectSwitchCall         swaps which call is active: ActiveCall1 and ActiveCall2 replace each other. Only on the two-call screens.
//   events   SelectMergeCall          joins both calls: ActiveCallMerged replaces the screen. Add call and swap are disabled there (stock).
//   events   SelectEndCall            ends the active call; with two calls the other becomes the one call (ActiveCall replaces the screen).
//                                     The last call's end leaves every call screen (the call screens, their keypads and AddCall) at once and
//                                     lands on the screen below them: the Back stack is unwound with go "back" and unwind set to that list.
//                                     On the merged screen it ends both. With no call left it goes Back.
//   events   SelectDtmfShow, SelectDtmfHide   open and close the keypad of the open call screen (ActiveCallDTMF, ActiveCall1DTMF,
//                                     ActiveCall2DTMF, ActiveCallMergedDTMF). Hide is Back.
//   events   SelectKeypadDigit        payload { digit }  one of 0-9, * and #. ShowDtmfDigit payload { number } carries every digit sent
//                                     since the keypad was opened, which is what the keypad shows (state.phone.dtmf, at most 40 digits). The
//                                     keypad starts empty each time it opens. No tone is played.
//   events   SelectComMenu            the control panel button that opens the communication menu. The stock GUI source names no target:
//                                     the simulator opens system/Communication (routes.json), where Back returns to the call.
//   system   SelectActiveCall         the status bar's Active Call item opens the screen of the calls now up.
// Not emulated: incoming calls, call waiting, conference management beyond merge, disambiguation and confirmation screens, the redial
// lookup of the last dialled number, and CHAutoStatus. Without a state change the Missed and All tabs show the same fixed history.
//
// Variants. The call screen has one layout per call state: ActiveCall, ActiveCall1, ActiveCall2, ActiveCallMerged and the DTMF variants
// are shown; the Connecting layout is not.
var link = require("../phonelink");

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

var SCREEN = { 0: "phone/ActiveCall", 1: "phone/ActiveCall1", 2: "phone/ActiveCall2" };
var DTMF = { "phone/ActiveCall": "phone/ActiveCallDTMF", "phone/ActiveCall1": "phone/ActiveCall1DTMF", "phone/ActiveCall2": "phone/ActiveCall2DTMF",
  "phone/ActiveCallMerged": "phone/ActiveCallMergedDTMF" };

var CALL_SCREENS = ["phone/ActiveCall", "phone/ActiveCall1", "phone/ActiveCall2", "phone/ActiveCallMerged", "phone/AddCall"]
  .concat(Object.keys(DTMF).map(function (k) { return DTMF[k]; }));

// the call screen for the calls that are up
function callScreen(s) {
  var p = s.phone;
  if (!p.call2) return SCREEN[0];
  return p.merged ? "phone/ActiveCallMerged" : SCREEN[p.active];
}
// what the open call screen is told about the calls: ActiveCallInfo for one call, ConferenceCallInfo for two
function conference(s) {
  var p = s.phone, c = p.call;
  return msg("ConferenceCallInfo", { conferenceCallInfoMsg: { type: "ActiveCall", phoneNumber1: c.number, phoneNumber2: p.call2.number,
    cmuorphone: c.audio || "Vehicle", mute: c.mute, isActive1: p.merged || p.active === 1, isActive2: p.merged || p.active === 2 } });
}
function info(s) { return s.phone.call2 ? conference(s) : callInfo(s.phone.call); }
function digits(s) { return s.phone.dtmf ? [msg("ShowDtmfDigit", { number: s.phone.dtmf })] : []; }

// Starts a call, or a second one while one is up. Other modules call this too (a number on a contact, a message). The call is
// answered at once (see the header). A second call unwinds the Back stack to the one-call screen it was added from.
function startCall(s, number) {
  var p = s.phone;
  if (p.call2 || typeof number !== "string" || !NUMBER.test(number)) return {};
  p.number = "";
  if (p.call) {
    p.call2 = { callId: 2, number: number }; p.active = 2; p.merged = false;
    return { go: SCREEN[2], unwind: SCREEN[0] };
  }
  p.call = { callId: 1, number: number, type: "ActiveCall", mute: "off" };
  return { frames: [status("ActiveCall")], go: SCREEN[0] };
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
    ActiveCall: function (s) { return s.phone.call ? [callInfo(s.phone.call)] : []; },
    ActiveCall1: function (s) { return s.phone.call2 ? [conference(s)] : []; },
    ActiveCall2: function (s) { return s.phone.call2 ? [conference(s)] : []; },
    ActiveCallMerged: function (s) { return s.phone.call2 ? [conference(s)] : []; },
    // the keypad is rebuilt on every entry, so it is told the digits again
    ActiveCallDTMF: digits, ActiveCall1DTMF: digits, ActiveCall2DTMF: digits, ActiveCallMergedDTMF: digits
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
      return { frames: [info(s)] };
    },
    // the audio route button moves the call between the car and the handset; the GUI sets its button from the answer
    SelectCMUAudio: function (s) {
      var c = s.phone.call;
      if (!c) return {};
      c.audio = c.audio === "Handset" ? "Vehicle" : "Handset";
      return { frames: [info(s)] };
    },
    SelectEndCall: function (s) {
      var p = s.phone;
      if (!p.call) return {};
      if (p.call2 && !p.merged) {
        // the active call ends and the other becomes the one call
        if (p.active === 1) p.call.number = p.call2.number;
        p.call2 = null; p.active = 1;
        return { go: SCREEN[0], unwind: CALL_SCREENS };   // the two-call screens and their keypads leave the Back stack
      }
      p.call = null; p.call2 = null; p.active = 1; p.merged = false;
      // the last call ended: leave every call screen at once, whichever of them the keypad or the add-call list put on top
      return { frames: [status("NoCall")], go: "back", unwind: CALL_SCREENS };
    },
    SelectSwitchCall: function (s) {
      if (!s.phone.call2 || s.phone.merged) return {};
      s.phone.active = s.phone.active === 1 ? 2 : 1;
      return { go: callScreen(s), replace: true };
    },
    SelectMergeCall: function (s) {
      if (!s.phone.call2 || s.phone.merged) return {};
      s.phone.merged = true;
      return { go: callScreen(s), replace: true };
    },
    SelectDtmfShow: function (s, p, top) {
      if (!s.phone.call || !DTMF[top]) return {};
      s.phone.dtmf = "";
      return { go: DTMF[top] };
    },
    SelectDtmfHide: function (s, p, top) { return /DTMF$/.test(top || "") ? { go: "back" } : {}; },
    SelectKeypadDigit: function (s, p, top) {
      if (!/DTMF$/.test(top || "") || !p || typeof p.digit !== "string" || !/^[0-9*#]$/.test(p.digit) || (s.phone.dtmf || "").length >= 40) return {};
      s.phone.dtmf = (s.phone.dtmf || "") + p.digit;
      return { frames: digits(s) };
    }
  },
  dbapi: {
    "pb/OpenCallHistoryDb": function (s, p) { return known(s, p) ? { eCode: 0 } : BAD; },
    "pb/CloseCallHistoryDb": function (s, p) { return known(s, p) ? { eCode: 0 } : BAD; },
    "pb/GetCallHistory": history
  },
  after: {
    connect: function (s) {
      return link.dialer(s);
    }
  }
};

// the Active Call item of the status bar opens the screen of the calls that are up
var system = { events: { SelectActiveCall: function (s) { return s.phone.call ? { go: callScreen(s) } : {}; } } };

module.exports = { apps: { phone: phone, system: system }, startCall: startCall, numbersOf: numbersOf };
