// System app module: Home, Applications, Entertainment and Communication menus from the vehicle snapshot.
//
// Contract ids (names only), read from the stock system and syssettings apps:
//   system   StatusMenu          payload.statusMenu { appName, appStatus: "Available" }   enables a menu item
//   system   StatusMenuVisible   payload { appName, state: "Visible" }                     shows an item
//   system   StatusMenuBTAudio   payload { appStatus: "Available", deviceName }          names the phone on the Bluetooth item
//   system   StatusMenuUSBAudio  payload.statusMenuUSBAudio { usbAB: "USB_A"|"USB_B", displayName,
//                                                              statusMenu { appStatus } }  enables a USB source
//   system   StatusUpdateAudioSource  payload.statusAudio { audioSource, audioActive: "Play" }  now-playing icon
//   syssettings VehicleConfigData     payload.evData ("Old" | "New")   which apps the Applications list holds
//   syssettings SendCurrentTimeEpoch  payload.u32TimestampSec          status bar clock
//   system   StatusUpdateNotifications  payload.messageCounts { countEmail, countSMS }          unread counters on the Communication menu
//   system   StatusUpdateMissedCallCount payload { missedCallCount }
//   system   StatusPhoneCall         payload { phoneCallStatus }      "ActiveCall" shows the Active Call item; the simulator answers at once and never sends "Connecting"
// The Vehicle Status Monitor item opens a sub-list with the engine oil level item (routes.json); it takes the Applications messages.
// The Communication menu enables contacts, phone, sms and email and shows sms and email. The Notifications item shows the sum of both counters and opens NotificationList.
// NotificationList (routes.json) lists the unread messages: its ready function asks the msg service (msg.js, GetNewMessagesList) and reads the rows
// from the reply, so the list is always current. A row sends
//   events   SelectMessageEmail, SelectMessageSMS   payload { messageId }   the id of the message in the email or sms list. The message is
//            marked read and opened on its detail screen (email/EmailMessageDetail, sms/SMSMessageDetail), as an inbox row does, so Back
//            returns to the list without it and the Communication menu shows the lower counter. An id that is not a message is ignored.
// Not emulated: the retry dialog (NotificationListRetry), which only a failed list request opens, and the missed call row
// (SelectMissedCall), which the msg service never lists.
// Display off. The two Display tab rows of Settings send SelectDisplayOff and SelectDisplayClock (their stock labels are TurnDisplayOff and
// TurnDisplayOffShowClock); both open the one stock off
// screen, system/DisplayOff (template OffScreenTmplt, with its clock always shown). Any touch or key on that screen makes the stock GUI send
// DisplayOffGUIActivity, and the handler below leaves it with Back. It acts only on that screen and does nothing anywhere else. The simulator
// takes a click on the page as the touch. IdleStandby and WaitForEnding (no exit) are never shown.
// Communication menu: its Settings item sends SelectSettings, the same event as the Home Settings coin. The stock Communication menu is the
// place that opens the Communication settings screen, so there the event opens syssettings/CommunicationSettings; from anywhere else it
// opens the Display tab (routes.json).
// An Entertainment item is enabled by its audioSourceId (FMRadio, AMRadio, USB_A, ...).
// Home long press. The status bar Home button sends common Global.IntentHomeLongPress for a long press (when no clock long press came before it,
// which would open Diagnostics instead). The stock GUI names no outcome. The simulator picks: it does what a short press does and goes Home with
// a clean Back stack (routes.json), so the press can be repeated from any screen and Back has nothing to return to.

// audioSourceId -> appName used by StatusMenu (USB sources use StatusMenuUSBAudio instead)
var SOURCE_APP = { FMRadio: "fmradio", AMRadio: "amradio", BTAudio: "btaudio", AuxIn: "auxin", CD: "cd", DAB: "dab" };
// audioSourceId -> screen shown when the source is selected or resumed
var SOURCE_CTX = {
  FMRadio: "fmradio/NowPlaying", AMRadio: "amradio/NowPlaying", USB_A: "usbaudio/NowPlaying",
  BTAudio: "btaudio/NowPlayingAVRCP14", AuxIn: "auxin/AuxInActive", CD: "cd/NowPlaying", DAB: "dab/NowPlaying"
};
// these two Entertainment items start hidden in the list; StatusMenuVisible shows them
var HIDDEN_UNTIL_SHOWN = { CD: "cd", DAB: "dab" };

function msg(uiaId, msgId, payload) {
  return { msgType: "msg", msgId: msgId, uiaId: uiaId, params: { payload: payload } };
}
function available(appName) {
  return msg("system", "StatusMenu", { statusMenu: { appName: appName, appStatus: "Available" } });
}
function audioSource(s) {
  return msg("system", "StatusUpdateAudioSource", { statusAudio: { audioSource: s.system.activeSource, audioActive: "Play" } });
}
function unread(list) { return list.filter(function (m) { return m.status === 1; }).length; }
function select(source) { return function (s) { s.system.activeSource = source; }; }

// open one unread-list row: mark the message read and show it where the app's own inbox row would
function open(key, screen) {
  return function (s, p) {
    var id = p && p.messageId, m = typeof id === "number" && s[key].messages.filter(function (x) { return x.id === id; })[0];
    if (!m) return {};
    m.status = 0;
    s[key].selected = m.id;
    return { go: screen };
  };
}

var events = {
  SelectMessageEmail: open("email", "email/EmailMessageDetail"),
  SelectMessageSMS: open("sms", "sms/SMSMessageDetail"),
  SelectEntertainment: function (s) { return { go: SOURCE_CTX[s.system.activeSource] || "system/Entertainment" }; },
  SelectRadioFM: select("FMRadio"),
  SelectRadioAM: select("AMRadio"),
  SelectUSBA: select("USB_A"),
  SelectBTAudio: select("BTAudio"),
  SelectAuxIn: select("AuxIn"),
  SelectCD: select("CD"),
  SelectDAB: select("DAB"),
  DisplayOffGUIActivity: function (s, p, top) { return top === "system/DisplayOff" ? { go: "back" } : {}; },
  SelectSettings: function (s, p, top) { return top === "system/Communication" ? { go: "syssettings/CommunicationSettings" } : {}; }
};

// the Applications list and the Vehicle Status Monitor sub-list (it holds the engine oil level item) draw from the same messages
function applications(s) {
  var v = s.vehicle;
  return [msg("syssettings", "VehicleConfigData", { evData: v.evData })]
    .concat(v.appsVisible.map(function (n) { return msg("system", "StatusMenuVisible", { appName: n, state: "Visible" }); }))
    .concat(v.appsAvailable.map(available));
}

module.exports = {
  ctx: {
    HomeScreen: function (s) {
      return [msg("syssettings", "SendCurrentTimeEpoch", { u32TimestampSec: s.system.clock }), audioSource(s)];
    },
    Entertainment: function (s) {
      var out = [];
      s.system.sources.forEach(function (id) {
        if (/^USB_/.test(id)) {
          out.push(msg("system", "StatusMenuUSBAudio", { statusMenuUSBAudio: { usbAB: id, displayName: "", statusMenu: { appName: "usbaudio", appStatus: "Available" } } }));
          return;
        }
        if (HIDDEN_UNTIL_SHOWN[id]) out.push(msg("system", "StatusMenuVisible", { appName: HIDDEN_UNTIL_SHOWN[id], state: "Visible" }));
        out.push(available(SOURCE_APP[id] || id));
        // the Bluetooth item names the paired phone
        if (id === "BTAudio") out.push(msg("system", "StatusMenuBTAudio", { appStatus: "Available", deviceName: s.btaudio.deviceName }));
      });
      // the wireless CarPlay item; the USB CarPlay and Android Auto items swap with the USB item and are not shown
      out.push(msg("system", "StatusMenuVisibleCarPlayWifi", { appName: "carplay", state: "Visible" }));
      return out.concat(audioSource(s));
    },
    Applications: applications,
    VehicleStatusMonitor: applications,
    Communication: function (s) {
      var out = ["syssettings", "favorites", "contacts", "phone", "sms", "email"].map(available);
      out.push(msg("system", "StatusMenuVisible", { appName: "email", state: "Visible" }), msg("system", "StatusMenuVisible", { appName: "sms", state: "Visible" }));
      out.push(msg("system", "StatusUpdateNotifications", { messageCounts: { countEmail: unread(s.email.messages), countSMS: unread(s.sms.messages) } }));
      out.push(msg("system", "StatusUpdateMissedCallCount", { missedCallCount: s.phone.calls.filter(function (c) { return c.category === "Missed"; }).length }));
      if (s.phone.call) out.push(msg("system", "StatusPhoneCall", { phoneCallStatus: s.phone.call.type }));
      return out;
    }
  },
  events: events
};
