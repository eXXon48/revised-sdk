// System settings app module: every Settings tab with fictitious changes. A change from the GUI is
// written to state.syssettings and echoed, so the screen shows the new value and re-enables the control.
//
// Contract ids (names only), read from the stock syssettings app (its _messageTable and list callbacks):
//   state.syssettings is keyed by msg id; each value is that msg's payload.
//   GUI event (payload field)              -> state msg (payload field)
//   SetDayNightAuto (displayDayNightAuto)  -> DayNightMode (dayNightSetting)     Auto | Day | Night
//   SetBrightness (brightnessValue)        -> Brightness (brightnessSetting)     -5 .. 5
//   SetContrast (ContrastValue)            -> Contrast (ContrastSetting)         -5 .. 5
//   SetToolTips (toolTips)                 -> ToolTips (toolTips)                On | Off
//   Set_VR_Example (evData)                -> Get_VR_Example (evData)            On | Off
//   SetUnitsTemperature (unitsTemperature) -> Temperature (temperatureUnits)     Fahrenheit | Celsius
//   SetUnitsDistance (unitsDistance)       -> Distance (distanceUnits)           Miles | Kilometers
//   SetGpsSync (enableGpsSync)             -> GPSSync (enableGpsSync)            On | Off
//   SetTimeFormat (formatTime)             -> TimeFormat (timeFormat)            hrs12 | hrs24
//   SetDaylightSavingTime (enable)         -> DayLightSavingsTime (dst)          On | Off
//   SetTimeZone (timeZone)                 -> TimeZone (timeZone)                index into the time zone list
//   SetAndroidAuto (enable)                -> AndroidAutoSettings (enable)       On | Off
//   SetAppleCarPlay (enable)               -> AppleCarPlaySettings (enable)      On | Off
// Other msgs a tab reads: AndroidAutoAvailable, AndroidAutoConnection, AppleCarPlayAvailable,
//   AppleCarPlayConnection, AppleWirelessCarPlayAvailable (payload.enable), TemperatureUnit_Installed,
//   DistanceUnit_Installed (payload.evData), LanguageSupported (payload.languageName { languageID,
//   vrSupport, ttsSupport }), LanguagesList (payload.languageList [{ languageID, vrSupport, ttsSupport }]).
//   vehsettings Hud_Installed (payload.evData) is read by the vehsettings app.
// Languages. The ChangeLanguage rows are built only when both msgs are cached: LanguagesList (sent when ChangeLanguage opens) and
// LanguageSupported, the current language, whose id must be in that list; the row with that id is the checked one. LanguageSupported is
// car-wide state and the System tab builds its Language row label from it when the tab opens, so it goes out with the preload
// (Settings select and connect), before any tab. The SystemTab ctx still repeats it.
//
// Variants. The simulator shows every variant the stock code can render, so each gate is set to the value
// that reveals the most. Gate -> what it reveals -> value in the snapshot:
//   vehsettings HudInstalled (from Hud_Installed evData)  HUD tab (AD-Disp)                       1, installed
//   GUI region (framework.localize)                       System: VR examples; Clock: daylight saving.
//                                                         Not sent: the stock default is Region_NorthAmerica.
//   TemperatureUnit_Installed evData                      System: Temperature                     1
//   DistanceUnit_Installed evData                         System: Distance                        1
//   AppleCarPlayAvailable, AndroidAutoAvailable enable    Devices: CarPlay and Android Auto rows  On
//   AppleWirelessCarPlayAvailable enable                  Devices: Network Management row (the CarPlay row
//                                                         becomes a submenu instead of a toggle)  On
//   AndroidAutoConnection, AppleCarPlayConnection enable  Devices: rows enabled                  On
//   GPSSync enableGpsSync                                 Clock: Adjust Time, time zone and daylight saving
//                                                         enabled                                 Off
//   VehicleConfigData evData (set by the system module)   Old keeps Warning Guidance and Maintenance in Applications
//   Not sent, so the items stay enabled: DisplayOverTemperature, NaviStatus, Global.AtSpeed.
// The Safety and Vehicle tabs are modelled by vehsettings.js and the Sound tab by audiosettings.js; this module only routes to
// them (the tab events in routes.json). The HUD tab routes to vehsettings/HUDTab, which no module draws.
// Adjust Time: SelectSetClock opens SetClock (routes.json). Its hour, minute and AM/PM buttons change the time inside the GUI and the
// GUI then sends SetTime { u32TimestampSec } (the Back button sends Global.GoBack). The event gets no handler: the stock app waits for no
// answer and shows the time it just set. No time msg is sent, so the screen starts at the browser clock.
// About list: SelectVersion opens sysupdate/SoftwareInfo and SelectAgreementsAndDisclaimers opens syssettings/AgreementsDisclaimers
// (both in routes.json). The agreements screen is a static scroll text and needs no msg. Its OK button only logs in the stock app and
// sends no event, so it dismisses nothing; the Back chevron leaves the screen.
// Screens the rows open (routes.json): DisplayTab Reset opens DisplaySettingsReset (DisplaySettingsResetConf), the System tab rows Language,
// Language row and Factory reset open ChangeLanguage, LanguageConf (SelectLanguageConf, payload { languageID }) and FactoryResetConfirm, and
// the wireless CarPlay row of the Devices tab (SelectAppleCarPlay) opens carplay DeviceList. The status bar clock long press followed by a
// Home long press sends SelectDiagnostics, which opens diag Diagnostics. The stock app names no screen for the last two; the simulator picks
// them. The three dialogs (No and Yes are common Global.No and Global.Yes) close and change nothing, so no value is reset, no language
// is set and no factory reset happens (ruling R29).
// Preset messages. state.presetMessages is the car-wide list that the message screens of sms and email offer (msg.js answers it) and that this
// app edits. PresetMessages (a list, filled by the appsdk call msg/GetPresetMessageList with type 1) and ComposeMessage (the keyboard) are
// the screens. Only a CommunicationSettings row opens PresetMessages (SelectPresetMessages), and no screen of the simulator draws that
// Communication settings screen yet, so both screens are reached with a direct jump (preview ctx). The list is requested only once the app
// holds an appsdk connection, which CommunicationSettings opens when it is ready: jump to CommunicationSettings first, then to
// PresetMessages, or the list stays empty.
//   events   SelectPresetMessageFromList { messageIndex }   a list row (1 = first); opens ComposeMessage, whose field the GUI fills from
//                                                           the row it holds. The index is kept in state.presetEditing.
//            SaveMessage { messageData { msgIndex, editedMessage } }   the keyboard OK button: the text replaces that preset (at most 140
//                                                           bytes, the keyboard's limit) and Back to PresetMessages, whose ready function
//                                                           asks for the list again and shows the new text, here and on the message screens
//            EditMessage                                    sent by the stock app with no payload and by no control it builds; answered by
//                                                           opening ComposeMessage for the preset last selected, if any
// Rejected: an index outside the list, and a text that is not a string of 1 to 140 bytes. The PresetMessagesList and SaveMessageStatus msgs
// are not sent: the first fills a cache the list does not read, and the second is only logged.

function msg(uiaId, msgId, payload) {
  return { msgType: "msg", msgId: msgId, uiaId: uiaId, params: { payload: payload } };
}
function frames(s, ids) {
  return ids.filter(function (id) { return s.syssettings[id]; }).map(function (id) { return msg("syssettings", id, s.syssettings[id]); });
}

// Validators. Allowed values are the ones the stock GUI sends for each event;
// the brightness and contrast range is the stock slider range (-5..5, step 1);
// the time zone is an index into the 101-entry stock zone list.
function oneOf() { var a = Array.prototype.slice.call(arguments); return function (v) { return a.indexOf(v) >= 0; }; }
function int(min, max) { return function (v) { return typeof v === "number" && v % 1 === 0 && v >= min && v <= max; }; }
var ONOFF = oneOf("On", "Off");

// GUI event -> [state msg id, GUI payload field, state payload field, validator]
var CHANGES = {
  SetDayNightAuto: ["DayNightMode", "displayDayNightAuto", "dayNightSetting", oneOf("Auto", "Day", "Night")],
  SetBrightness: ["Brightness", "brightnessValue", "brightnessSetting", int(-5, 5)],
  SetContrast: ["Contrast", "ContrastValue", "ContrastSetting", int(-5, 5)],
  SetToolTips: ["ToolTips", "toolTips", "toolTips", ONOFF],
  Set_VR_Example: ["Get_VR_Example", "evData", "evData", ONOFF],
  SetUnitsTemperature: ["Temperature", "unitsTemperature", "temperatureUnits", oneOf("Celsius", "Fahrenheit")],
  SetUnitsDistance: ["Distance", "unitsDistance", "distanceUnits", oneOf("Miles", "Kilometers")],
  SetGpsSync: ["GPSSync", "enableGpsSync", "enableGpsSync", ONOFF],
  SetTimeFormat: ["TimeFormat", "formatTime", "timeFormat", oneOf("hrs12", "hrs24")],
  SetDaylightSavingTime: ["DayLightSavingsTime", "enable", "dst", ONOFF],
  SetTimeZone: ["TimeZone", "timeZone", "timeZone", int(0, 100)],
  SetAndroidAuto: ["AndroidAutoSettings", "enable", "enable", ONOFF],
  SetAppleCarPlay: ["AppleCarPlaySettings", "enable", "enable", ONOFF]
};

var events = {};
function index(s, v) { return typeof v === "number" && v % 1 === 0 && v >= 1 && v <= s.presetMessages.length; }
Object.keys(CHANGES).forEach(function (id) {
  var c = CHANGES[id];
  events[id] = function (s, p) {
    if (!p || typeof p !== "object" || !c[3](p[c[1]])) return {};   // reject, keep state
    var pl = Object.assign({}, s.syssettings[c[0]]);
    pl[c[2]] = p[c[1]];
    s.syssettings[c[0]] = pl;
    return { frames: frames(s, [c[0]]) };
  };
});

events.SelectPresetMessageFromList = function (s, p) {
  if (!p || !index(s, p.messageIndex)) return {};
  s.presetEditing = p.messageIndex;
  return { go: "syssettings/ComposeMessage" };
};
events.EditMessage = function (s) { return index(s, s.presetEditing) ? { go: "syssettings/ComposeMessage" } : {}; };
events.SaveMessage = function (s, p) {
  var d = p && p.messageData, text = d && d.editedMessage;
  if (!d || !index(s, d.msgIndex) || typeof text !== "string" || !text || Buffer.byteLength(text, "utf8") > 140) return {};
  s.presetMessages[d.msgIndex - 1] = text;
  return { go: "back" };
};

// These msgs go out with the Settings select, before the tab data frames. The Devices tab builds its rows when it
// opens, and the Clock tab reads the time zone when it builds its rows; a value sent afterwards only updates what
// already exists. Hud_Installed goes with them so that loading the vehicle apps cannot hide the HUD tab.
var PRELOAD = ["AndroidAutoAvailable", "AndroidAutoConnection", "AndroidAutoSettings", "AppleCarPlayAvailable",
  "AppleWirelessCarPlayAvailable", "AppleCarPlayConnection", "AppleCarPlaySettings", "TimeZone", "LanguageSupported"];

function preload(s) {
  return [msg("vehsettings", "Hud_Installed", { evData: s.vehicle.hudInstalled })].concat(frames(s, PRELOAD));
}

module.exports = {
  ctx: {
    DisplayTab: function (s) { return frames(s, ["DayNightMode", "Brightness", "Contrast"]); },
    ClockTab: function (s) { return frames(s, ["GPSSync", "TimeFormat", "TimeZone", "DayLightSavingsTime"]); },
    SystemTab: function (s) {
      return frames(s, ["TemperatureUnit_Installed", "DistanceUnit_Installed", "ToolTips", "Get_VR_Example",
        "Temperature", "Distance", "LanguageSupported"]);
    },
    ChangeLanguage: function (s) { return frames(s, ["LanguagesList"]); },
    SelectTimeZone: function (s) { return frames(s, ["TimeZone"]); }
  },
  // "connect" repeats them for a GUI page that reconnects onto a Settings screen: the rows and the HUD tab are built from these
  after: { SelectSettings: preload, connect: preload },
  events: events,
  changes: CHANGES
};
