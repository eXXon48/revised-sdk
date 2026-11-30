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
// them (the tab events in routes.json). The HUD tab routes to vehsettings/HUDTab, which vehsettings.js draws.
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
// Communication settings (screens CommunicationSettings, ContactsSortOrder, PresetMessages, CommunicationSettingsReset). The stock Communication
// menu item Settings sends system/SelectSettings, which system.js turns into CommunicationSettings while that menu is open. Rows (stock order):
// Bluetooth (SelectBluetooth, routes.json), incoming call notifications, download call text, SMS notifications, download call email, email
// notifications, download call history, download contacts, ringtone, phone volume, VR volume, contacts sort order (SelectContactsSortOrder),
// preset messages (SelectPresetMessages), the 911 row (only while the availability msg says Available) and Reset (ResetComSettingsConf).
//   GUI event (payload field)                   -> state msg (payload field)                              values
//   SetIncomingCallNotify (incomingCallNotify)  -> IncomingCallNotification (incomingCallNotify)          On | Off
//   SetSMSNotify (evData)                       -> SMSNotify (evData)                                      On | Off
//   SetEmailNotify (emailNotify)                -> EmailNotify (emailNotify)                               On | Off
//   SetAutoDownloadCallHistory (autoDownloadCallHistory) -> AutoDownloadCallHistory (same field)           On | Off
//   SetAutoDownloadContacts (autoDownloadContacts)       -> AutoDownloadContacts (same field)              On | Off
//   SetAutoDownloadText (autoDownloadText)      -> AutoDownloadText (SetAutoDownloadText: the stock msg names its field so) On | Off
//   SetAutoDownloadEmail (autoDownloadEmail)    -> AutoDownloadEmail (autoDownloadEmail)                   On | Off
//   SetRingtone (ringtone)                      -> RingToneType (ringtone)                                 Fixed | Inband | Off
//   SetMobileEmergencyNumber (mobileEmergencyNumberEnable) -> MobileEmergencyNumber (same field)           On | Off
//   SetContactsSortOrder (contactsSortOrder)    -> ContactsSortOrder (contactsSortOrder)                   FIRSTNameThenLastName | LASTNameThenFirstName
//   SetCallVolume (callVolume, promptString)    -> HandsfreeVolumeSetting (volumeHandsfreePhone)           1 .. 63
//   SetVoiceGuidanceRingVolume (volume, promptString) -> RingtoneAndVRVolumeSetting (volumeRingtoneAndVR)  1 .. 63
// Gates the rows read: PhoneVolumeControl (phoneVolumeControl) and VR_RingtoneVolumeControl (VR_RingtoneVolumeControl), Enabled | Disabled, enable
// the two volume rows; MobilePhone911SettingAvailableUnavailable (mobilePhone911Setting) Available shows the 911 row; the email rows need the
// email service to be connected, which email.js reports on connect. The stock tab greys the SMS and email notification rows while the matching
// download is Off, from the msg handlers, so the msgs also go out again whenever CommunicationSettings opens.
// SetMobileEmergencyNumber is an On/Off switch in the stock app (not a text entry), so it is a plain change event. The stock list sends the
// promptString with the volumes to play a sample; the simulator plays none.
// Picks (the stock app names none of these): Yes on CommunicationSettingsReset puts every setting above back to COMM_DEFAULTS (the unit decides
// its own defaults; the preset message list and the gates are not touched) and goes Back; No closes the dialog. The Progress and Error dialogs
// are never shown. The sort order list stays on its screen after a pick; Back leaves.
// Preset messages. state.presetMessages is the car-wide list that the message screens of sms and email offer (msg.js answers it) and that this
// app edits. PresetMessages (a list, filled by the appsdk call msg/GetPresetMessageList with type 1) and ComposeMessage (the keyboard) are
// the screens. The CommunicationSettings row SelectPresetMessages opens PresetMessages. The list is requested only once the app holds an appsdk
// connection, which CommunicationSettings opens when it is ready, so a direct jump to PresetMessages (preview ctx) must follow one to
// CommunicationSettings, or the list stays empty.
//   events   SelectPresetMessageFromList { messageIndex }   a list row (1 = first); opens ComposeMessage, whose field the GUI fills from
//                                                           the row it holds. The index is kept in state.presetEditing.
//            SaveMessage { messageData { msgIndex, editedMessage } }   the keyboard OK button: the text replaces that preset (at most 140
//                                                           bytes, the keyboard's limit) and Back to PresetMessages, whose ready function
//                                                           asks for the list again and shows the new text, here and on the message screens
//            EditMessage                                    sent by the stock app with no payload and by no control it builds; answered by
//                                                           opening ComposeMessage for the preset last selected, if any
// Rejected: an index outside the list, and a text that is not a string of 1 to 140 bytes. The PresetMessagesList and SaveMessageStatus msgs
// are not sent: the first fills a cache the list does not read, and the second is only logged.

var dialogs = require("../dialogs");
var settings = require("../settings"), msg = settings.msg, frames = settings.framesOf("syssettings");
var oneOf = settings.oneOf, int = settings.int, ONOFF = settings.oneOf(settings.ONOFF);

// Validators. Allowed values are the ones the stock GUI sends for each event;
// the brightness and contrast range is the stock slider range (-5..5, step 1);
// the time zone is an index into the 101-entry stock zone list.

// GUI event -> [state msg id, GUI payload field, state payload field, validator]
var CHANGES = {
  SetDayNightAuto: ["DayNightMode", "displayDayNightAuto", "dayNightSetting", oneOf(["Auto", "Day", "Night"])],
  SetBrightness: ["Brightness", "brightnessValue", "brightnessSetting", int(-5, 5)],
  SetContrast: ["Contrast", "ContrastValue", "ContrastSetting", int(-5, 5)],
  SetToolTips: ["ToolTips", "toolTips", "toolTips", ONOFF],
  Set_VR_Example: ["Get_VR_Example", "evData", "evData", ONOFF],
  SetUnitsTemperature: ["Temperature", "unitsTemperature", "temperatureUnits", oneOf(["Celsius", "Fahrenheit"])],
  SetUnitsDistance: ["Distance", "unitsDistance", "distanceUnits", oneOf(["Miles", "Kilometers"])],
  SetGpsSync: ["GPSSync", "enableGpsSync", "enableGpsSync", ONOFF],
  SetTimeFormat: ["TimeFormat", "formatTime", "timeFormat", oneOf(["hrs12", "hrs24"])],
  SetDaylightSavingTime: ["DayLightSavingsTime", "enable", "dst", ONOFF],
  SetTimeZone: ["TimeZone", "timeZone", "timeZone", int(0, 100)],
  SetAndroidAuto: ["AndroidAutoSettings", "enable", "enable", ONOFF],
  SetAppleCarPlay: ["AppleCarPlaySettings", "enable", "enable", ONOFF]
};

// the Communication settings; kept apart from CHANGES, which holds the tabs of Settings
var COMM_CHANGES = {
  SetIncomingCallNotify: ["IncomingCallNotification", "incomingCallNotify", "incomingCallNotify", ONOFF],
  SetSMSNotify: ["SMSNotify", "evData", "evData", ONOFF],
  SetEmailNotify: ["EmailNotify", "emailNotify", "emailNotify", ONOFF],
  SetAutoDownloadCallHistory: ["AutoDownloadCallHistory", "autoDownloadCallHistory", "autoDownloadCallHistory", ONOFF],
  SetAutoDownloadContacts: ["AutoDownloadContacts", "autoDownloadContacts", "autoDownloadContacts", ONOFF],
  SetAutoDownloadText: ["AutoDownloadText", "autoDownloadText", "SetAutoDownloadText", ONOFF],
  SetAutoDownloadEmail: ["AutoDownloadEmail", "autoDownloadEmail", "autoDownloadEmail", ONOFF],
  SetRingtone: ["RingToneType", "ringtone", "ringtone", oneOf(["Fixed", "Inband", "Off"])],
  SetMobileEmergencyNumber: ["MobileEmergencyNumber", "mobileEmergencyNumberEnable", "mobileEmergencyNumberEnable", ONOFF],
  SetContactsSortOrder: ["ContactsSortOrder", "contactsSortOrder", "contactsSortOrder", oneOf(["FIRSTNameThenLastName", "LASTNameThenFirstName"])],
  SetCallVolume: ["HandsfreeVolumeSetting", "callVolume", "volumeHandsfreePhone", int(1, 63)],
  SetVoiceGuidanceRingVolume: ["RingtoneAndVRVolumeSetting", "volume", "volumeRingtoneAndVR", int(1, 63)]
};
// the simulator's defaults for the reset dialog: msg id -> payload
var COMM_DEFAULTS = {
  IncomingCallNotification: { incomingCallNotify: "On" }, SMSNotify: { evData: "On" }, EmailNotify: { emailNotify: "On" },
  AutoDownloadCallHistory: { autoDownloadCallHistory: "On" }, AutoDownloadContacts: { autoDownloadContacts: "On" },
  AutoDownloadText: { SetAutoDownloadText: "On" }, AutoDownloadEmail: { autoDownloadEmail: "On" }, RingToneType: { ringtone: "Inband" },
  MobileEmergencyNumber: { mobileEmergencyNumberEnable: "Off" }, ContactsSortOrder: { contactsSortOrder: "FIRSTNameThenLastName" },
  HandsfreeVolumeSetting: { volumeHandsfreePhone: 32 }, RingtoneAndVRVolumeSetting: { volumeRingtoneAndVR: 32 }
};
var COMM = Object.keys(COMM_DEFAULTS).concat(["PhoneVolumeControl", "VR_RingtoneVolumeControl", "MobilePhone911SettingAvailableUnavailable"]);

var events = {};
settings.bindChanges("syssettings", COMM_CHANGES, events);
dialogs.onYes("syssettings/CommunicationSettingsReset", function (s) {
  var ids = Object.keys(COMM_DEFAULTS);
  ids.forEach(function (id) { s.syssettings[id] = Object.assign({}, COMM_DEFAULTS[id]); });
  return { frames: frames(s, ids), go: "back" };
});
function index(s, v) { return typeof v === "number" && v % 1 === 0 && v >= 1 && v <= s.presetMessages.length; }
settings.bindChanges("syssettings", CHANGES, events);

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
  "AppleWirelessCarPlayAvailable", "AppleCarPlayConnection", "AppleCarPlaySettings", "TimeZone", "LanguageSupported"].concat(COMM);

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
    CommunicationSettings: function (s) { return frames(s, COMM); },
    ContactsSortOrder: function (s) { return frames(s, ["ContactsSortOrder"]); },
    ChangeLanguage: function (s) { return frames(s, ["LanguagesList"]); },
    SelectTimeZone: function (s) { return frames(s, ["TimeZone"]); }
  },
  // "connect" repeats them for a GUI page that reconnects onto a Settings screen: the rows and the HUD tab are built from these
  after: { SelectSettings: preload, connect: preload },
  events: events,
  changes: CHANGES,
  comm: { changes: COMM_CHANGES, defaults: COMM_DEFAULTS }
};
