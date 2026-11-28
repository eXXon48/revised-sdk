// Audio settings app module: the Sound tab of Settings with fictitious values. A change from the GUI is
// written to state.audiosettings and echoed, so the screen shows the new value.
//
// Contract ids (names only), read from the stock audiosettings app (its _messageTable and list callbacks):
//   state.audiosettings is keyed by msg id; each value is that msg's payload. The only screen is SoundTab.
//   GUI event (payload field)                  -> state msg (payload field)                range / values
//   SetAudioBass (audioBass)                   -> BassSetting (audioBass)                  -6 .. 6
//   SetAudioTreble (audioTreble)               -> TrebleSetting (audioTreble)              -6 .. 6
//   SetAudioFader (audioFader)                 -> FaderSetting (audioFader)                -8 .. 8
//   SetAudioBalance (audioBalance)             -> BalanceSetting (audioBalance)            -8 .. 8
//   SetAudioAutoVolume (audioAutoVolume)       -> AutoVolumeSetting (audioAutoVolume)      0 .. 7
//   SetAudioGuidanceVol (audioGuidanceVol)     -> GuidanceVolSetting (audioGuidanceVol)    0 .. 63
//   SetAudioCenterpoint (audioCenterpoint)     -> CenterPointSetting (audioCenterPoint)    true | false
//   SetAudioAudioPilot (audioAudioPilot)       -> AudioPilotSetting (audioAudioPilot)      true | false
//   SetBeepOnOff (enableBeepOnOff)             -> BeepSettings (enableBeepOnOff)           true | false
// Other msgs the tab reads: BoseAvailable (payload.status 0 | 1), GuidanceVolOnOff (payload.enableOnOff).
//
// Variants. The tab lists Bass, Treble, Fade, Balance, Guidance Volume, Center Point, Audio Pilot and Beep.
// BoseAvailable is 1 (the widest list); the Auto Volume row belongs to the variant without it and is not shown.
// The app caches every msg whatever screen is shown, so they go out with the Settings select and on a reconnect.

function msg(msgId, payload) {
  return { msgType: "msg", msgId: msgId, uiaId: "audiosettings", params: { payload: payload } };
}
function frames(s, ids) {
  return ids.filter(function (id) { return s.audiosettings[id]; }).map(function (id) { return msg(id, s.audiosettings[id]); });
}
function int(min, max) { return function (v) { return typeof v === "number" && v % 1 === 0 && v >= min && v <= max; }; }
function bool(v) { return v === true || v === false; }

// GUI event -> [state msg id, GUI payload field, state payload field, validator]
var CHANGES = {
  SetAudioBass: ["BassSetting", "audioBass", "audioBass", int(-6, 6)],
  SetAudioTreble: ["TrebleSetting", "audioTreble", "audioTreble", int(-6, 6)],
  SetAudioFader: ["FaderSetting", "audioFader", "audioFader", int(-8, 8)],
  SetAudioBalance: ["BalanceSetting", "audioBalance", "audioBalance", int(-8, 8)],
  SetAudioAutoVolume: ["AutoVolumeSetting", "audioAutoVolume", "audioAutoVolume", int(0, 7)],
  SetAudioGuidanceVol: ["GuidanceVolSetting", "audioGuidanceVol", "audioGuidanceVol", int(0, 63)],
  SetAudioCenterpoint: ["CenterPointSetting", "audioCenterpoint", "audioCenterPoint", bool],
  SetAudioAudioPilot: ["AudioPilotSetting", "audioAudioPilot", "audioAudioPilot", bool],
  SetBeepOnOff: ["BeepSettings", "enableBeepOnOff", "enableBeepOnOff", bool]
};

var events = {};
Object.keys(CHANGES).forEach(function (id) {
  var c = CHANGES[id];
  events[id] = function (s, p) {
    if (!p || typeof p !== "object" || !c[3](p[c[1]])) return {};   // reject, keep state
    var pl = Object.assign({}, s.audiosettings[c[0]]);
    pl[c[2]] = p[c[1]];
    s.audiosettings[c[0]] = pl;
    return { frames: frames(s, [c[0]]) };
  };
});

var IDS = ["BoseAvailable", "BassSetting", "TrebleSetting", "FaderSetting", "BalanceSetting", "AutoVolumeSetting",
  "GuidanceVolSetting", "GuidanceVolOnOff", "CenterPointSetting", "AudioPilotSetting", "BeepSettings"];
function all(s) { return frames(s, IDS); }

module.exports = {
  ctx: { SoundTab: all },
  after: { SelectSettings: all, connect: all },
  events: events,
  changes: CHANGES
};
