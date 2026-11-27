// System app module: Home, Applications, Entertainment and Communication menus from the vehicle snapshot.
//
// Contract ids (names only), read from the stock system and syssettings apps:
//   system   StatusMenu          payload.statusMenu { appName, appStatus: "Available" }   enables a menu item
//   system   StatusMenuVisible   payload { appName, state: "Visible" }                     shows an item
//   system   StatusMenuUSBAudio  payload.statusMenuUSBAudio { usbAB: "USB_A"|"USB_B", displayName,
//                                                              statusMenu { appStatus } }  enables a USB source
//   system   StatusUpdateAudioSource  payload.statusAudio { audioSource, audioActive: "Play" }  now-playing icon
//   syssettings VehicleConfigData     payload.evData ("Old" | "New")   which apps the Applications list holds
//   syssettings SendCurrentTimeEpoch  payload.u32TimestampSec          status bar clock
// An Entertainment item is enabled by its audioSourceId (FMRadio, AMRadio, USB_A, ...).

// audioSourceId -> appName used by StatusMenu (USB sources use StatusMenuUSBAudio instead)
var SOURCE_APP = { FMRadio: "fmradio", AMRadio: "amradio", BTAudio: "btaudio", AuxIn: "auxin" };
// audioSourceId -> screen shown when the source is selected or resumed
var SOURCE_CTX = { FMRadio: "fmradio/NowPlaying", AMRadio: "amradio/NowPlaying", USB_A: "usbaudio/NowPlaying" };

function msg(uiaId, msgId, payload) {
  return { msgType: "msg", msgId: msgId, uiaId: uiaId, params: { payload: payload } };
}
function available(appName) {
  return msg("system", "StatusMenu", { statusMenu: { appName: appName, appStatus: "Available" } });
}
function audioSource(s) {
  return msg("system", "StatusUpdateAudioSource", { statusAudio: { audioSource: s.system.activeSource, audioActive: "Play" } });
}
function select(source) { return function (s) { s.system.activeSource = source; }; }

var events = {
  SelectEntertainment: function (s) { return { go: SOURCE_CTX[s.system.activeSource] || "system/Entertainment" }; },
  SelectRadioFM: select("FMRadio"),
  SelectRadioAM: select("AMRadio"),
  SelectUSBA: select("USB_A")
};

module.exports = {
  ctx: {
    HomeScreen: function (s) {
      return [msg("syssettings", "SendCurrentTimeEpoch", { u32TimestampSec: s.system.clock }), audioSource(s)];
    },
    Entertainment: function (s) {
      var out = s.system.sources.map(function (id) {
        return /^USB_/.test(id)
          ? msg("system", "StatusMenuUSBAudio", { statusMenuUSBAudio: { usbAB: id, displayName: "", statusMenu: { appName: "usbaudio", appStatus: "Available" } } })
          : available(SOURCE_APP[id] || id);
      });
      return out.concat(audioSource(s));
    },
    Applications: function (s) {
      var v = s.vehicle;
      return [msg("syssettings", "VehicleConfigData", { evData: v.evData })]
        .concat(v.appsVisible.map(function (n) { return msg("system", "StatusMenuVisible", { appName: n, state: "Visible" }); }))
        .concat(v.appsAvailable.map(available));
    },
    Communication: function () { return [available("syssettings")]; }
  },
  events: events
};
