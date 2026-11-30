// Vehicle settings app module: the Safety and Vehicle tabs of Settings with fictitious values. A change
// from the GUI is written to state.vehsettings and echoed, so the screen shows the new value.
//
// Contract ids (names only), read from the stock vehsettings app (its _messageTable and list callbacks):
//   state.vehsettings is keyed by msg id; each value is that msg's payload (evData unless noted below).
//   Screens (ctxtId): SafetyTab and VehicleSettingsTab are the tabs; the other Safety screens are DRSS, LAS,
//   LASSound, LASTiming, LDWS, LDWSTiming, SLI, SLI_WHUD, SLSign, SLCaution, CautionSpeed, SBS, SBS_SCBS,
//   SBS_SCBS_J36IPM, RVMVolume, Camera360View, BSMVolume, BSMSystem, MRCC, FOW; the other Vehicle screens are
//   SpeedAlarm, IntLightingBrightness, HeadlightOffTimer, CHLT, AutoHeadlightOn, IntLightTimeoutDoorClosed,
//   IntLightTimeoutDoorOpen, DoorLock, DoorLockMode, KeylessLockBeepVol, DoorRelockTime, UnlockMode,
//   TurnSettings, Lighting. The reset dialogs (<Name>Reset, Progress, Error) open on their first screen only.
//   Gates sent first: IgnitionStatus, CanStatus, VoltageStatus (evData 1) enable the rows; TSRMode
//   (evData TSR_New) and TSRStatus (evData TSR_Enabled) show and enable the speed limit row; HudType (evData WHUD_color) picks its screen. NewBSM_Support goes before BSM_Installed.
//   Installed flags (evData 1, except ParkingSensor_Installed: parkingSensorConfig "Installed"; AutoDoorLockAT_Installed and AutoDoorLockMT_Installed 0, because the
//   AT6 door lock list wins; SCBS_Installed 4 with SBS_Installed 1 gives the combined SBS_SCBS_J36IPM row): see INSTALLED below.
//   GUI event -> state msg: each Set<Name> event echoes its Get<Name> msg (the table EVENTS below names the pairs);
//   the field is evData, except SetParkingSensor / GetParkingSensor (parkingSensorSetting).
//   Speed alarm: SetSpeedAlarmOnOff (evData SpeedAlarm_On | SpeedAlarm_Off) and SetSpeedAlarm (evData, a speed)
//   write GetSpeedAlarm (evData 1 = off) and GetPrevSpeedAlarm (evData).
// Dialog buttons (ruling R29): No and Yes of each reset dialog (common Global.No and Global.Yes, routes.json) close the dialog and nothing
// else, so Yes resets no value. The Progress and Error variants are not reached. The two HUD reset dialogs are the exception, see the HUD tab.
//
// The HUD tab (screens HUDTab, HUDTabJ78, HUDTabJ36, HUDDisplayInformation, HUDDisplayInformationJ36, HUDStreetInformation, HUDNavigation,
// and the dialogs HUDReset and HUDDisplayInfoReset). Stock facts, from the stock vehsettings app:
//   state msgs (evData)   HUDHeight, HUDBrightness, HUDCalibration (integers), HUDDisplay, HUDNavigation, HUDBrightnessControl (1 or 2: HUDDisplay
//                         1 = on, 2 = off; HUDNavigation 1 = on, 2 = off; HUDBrightnessControl 1 = Auto, 2 = Manual), GetHUDRotation
//                         (Level_minus_3 .. Level_plus_3, Level_Default), GetHUDStreet (Street_Always | Street_On_Demand | Street_Off),
//                         GetHUDNavigation (Navigation_Off | Navigation_Maneuver | Navigation_LaneGuidance | Navigation_Streetname),
//                         and the gates Hud_ControlAllowed (evData 1) and NAVIEquipped (evData "On", the navigation SD card).
//   events (payload evData)  SetHudHeight -13..13, SetHudCalibration -2..2, SetHudBrightness -20..20, SetHudBrightnessControl 1|2,
//                         SetHudNavigation 1|2, SetHudOpenClose 1|2, SetHUDRotation, SetHUDStreet and SelectHUDNavigation (the values above).
//                         SelectHUDNavigation is the tick list row of the navigation screen; it writes GetHUDNavigation like the others.
//   events (no payload)   SelectDisplayInformation, SelectDisplayInformationJ36, SelectHUDStreet, SelectHUDNavigationScreen and
//                         SelectDisplayReset open a screen (routes.json); GoHUDReset opens the HUDReset dialog.
//   Rows are enabled while VoltageStatus is 1, Hud_ControlAllowed is 1 and HUDDisplay is 1; the navigation row also needs NAVIEquipped "On".
//   The tab builds its rows from the cached msgs in its ready function, so the msgs go out with the Settings select and again from every
//   HUD screen. The stock brightness row is the manual slider (HUDBrightness) when HUDBrightnessControl is 2, the calibration slider otherwise.
// The simulator shows the HUD tab whatever the vehicle fixture says (the syssettings Hud_Installed gate is sent as 1) and sends the gates open.
// Picks (the stock code names no value for these, so they are the simulator's, not stock facts):
//   - HUDTab, HUDTabJ78 and HUDTabJ36 all answer. The stock tab strip opens only HUDTab; the other two are reached by `preview ctx`.
//   - Yes on the HUDReset dialog puts every HUD value back to the defaults in HUD_DEFAULTS and goes Back to the tab; Yes on
//     HUDDisplayInfoReset puts back the display information values (navigation switch, street, navigation screen). No closes the dialog.
//     The defaults are the simulator's: the real unit decides its own. The Progress and Error dialogs are never shown.
//   - The tick lists (street, navigation) store and echo the pick and stay on the screen; Back leaves.
//   - The navigation list shows the North America rows (Off, Maneuver, LaneGuidance, Streetname).
//
// Variants. The simulator shows the richer side of each gate. Rows that the stock code builds only for one
// side of a mutually exclusive pair are shown for the side named here: BSMSystem (not the BSM buzzer volume list),
// SBS with SCBS in its J36IPM form (SCBS_Installed 4 with SBS_Installed 1: the stock Safety tab then draws one combined row that opens
// SBS_SCBS_J36IPM, and hides the SBS and plain SCBS rows), AT6 door lock list, SLI_WHUD (the HUD speed limit screen, not the plain SLI one).
// Sides not shown: SCBS_Installed 2 (the combined SBS/SCBS row opens SBS_SCBS, whose events SetSCBS and SetSBSDistance are
// mapped below but no row reaches that screen here) and SCBS_Installed 4 or 5 without SBS_Installed 1 (a lone SCBS row, not drawn). That row
// sends SetSCBS_J36IPM with no payload, so it is not a change event: it is a menu row, and routes.json opens SBS_SCBS_J36IPM for it (the stock
// app names no screen; that is the only screen of the SCBS J36IPM settings). The row is not drawn, so a click cannot reach it; the screen is also
// opened by GoSBS_SCBS_J36IPM (routes.json) and by `preview ctx`. The handler answers with the cached GetSBS_SCBS_J36IPM, so the screen
// shows the current value as it opens; it sets nothing.
// The stock GUI sends one event for the speed limit row; the screen follows the HudType msg (WHUD_color, CHUD_color
// or CHUD_mono open SLI_WHUD, anything else SLI). The snapshot sends WHUD_color. Hud_Installed, which the syssettings
// module sends with the Settings select, is a different flag: it shows the HUD tab.

var dialogs = require("../dialogs");
var settings = require("../settings"), frames = settings.framesOf("vehsettings"), oneOf = settings.oneOf, int = settings.int;
function words(prefix, names) { return names.map(function (n) { return prefix + n; }); }

var ONOFF = settings.ONOFF;
var SIZE = ["Big", "Small", "No_Alarm"];

// msg id -> the values the stock GUI sends and reads, in the order of its lists
var VOCAB = {
  // Safety tab
  GetDA: ["DA_On", "DA_Off"],
  GetParkingSensor: ONOFF,
  GetLASIntervention: ["LAS_Intervention_On", "LAS_Intervention_Off"],
  GetLASAlert: ["LAS_Alert_On", "LAS_Alert_Off"],
  GetTVMAutoViewStart: ONOFF,
  GetTVMVehiclePathLine: ONOFF,
  GetTVMFrontViewDisplay: ONOFF,
  GetSCBS: ["SCBS_On", "SCBS_Off"],
  GetSBS: ["SBS_On", "SBS_Off"],
  GetSBSDistance: words("SBS_Distance_", ["Short", "Long"]),
  GetSBSBuzzerVolume: words("SBS_Vol_", SIZE),
  GetSBS_SCBS_J36IPM: ["SCBS_On", "SCBS_Off"],
  GetSBS_SCBS_DistanceJ36IPM: words("SCBSDistance_", ["Long", "Middle", "Short"]),
  GetDRSS: ["DRSS_On", "DRSS_Off"],
  GetDRSSDistance: words("DRSS_Distance_", ["Long", "Middle", "Short"]),
  GetFOW: ["FOW_On", "FOW_Off"],
  GetFOWDistance: words("FOW_Distance_", ["Short", "Long"]),
  GetFOWBuzzerVolume: words("FOW_Vol_", SIZE),
  GetLDWSBuzzerVolume: words("LDWS_Vol_", ["High", "Med", "Low"]),
  GetBuzzerSetting: words("LDWS_Sound_", ["Rumber", "Vibration", "Buzzer"]),
  GetLDWSTiming: words("LDWS_Timing_", ["Online", "Insideline", "Automaticaly", "Outsideline"]),
  GetLDWSWarning: words("LDWS_Warning_", ["Ofen", "Rare", "Med"]),
  GetRVMBuzzerVolume: words("RVM_Vol_", SIZE),
  GetBSMBuzzerVolume: words("BSM_Vol_", SIZE),
  BSMSystem_Status: ["BSM_On", "BSM_Off"],
  GetMRCCDistanceControl: ["MRCCDistanceControl_On", "MRCCDistanceControl_Off"],
  GetSLC: ["SLC_Off", "SLC_Sign", "SLC_Sign_Buzzer"],
  GetCautionSpeed: ["SLCS_0", "SLCS_5", "SLCS_10", "SLCS_3_mile", "SLCS_5_mile"],
  GetSLS_HUD: ["SLS_HUD_On", "SLS_HUD_Off"],
  GetSLS_Center: ["SLS_Center_On", "SLS_Center_Off"],
  // Vehicle tab
  GetRainSensingWiper: ["RSW_On", "RSW_Off"],
  Get3FlashTurnSignal: ["Three_Flash_On", "Three_Flash_Off"],
  GetTurnSignalIndicatorVolume: words("Turn_Volume_", ["Big", "Small"]),
  GetHBC: ["HBC_On", "HBC_Off"],
  GetAFS: ["AFS_On", "AFS_Off"],
  GetDRL: ["DRL_On", "DRL_Off"],
  GetHeadlightOnWarning: words("HOW_", ["Big", "Small", "Off"]),
  GetLHL: ["LHL_On", "LHL_Off"],
  GetHeadlightOffTimer: ["HOT_120_Sec", "HOT_90_Sec", "HOT_60_Sec", "HOT_30_Sec", "HOT_OFF"],
  GetCHLT: ["CHL_120_SEC", "CHL_90_SEC", "CHL_60_SEC", "CHL_30_SEC", "CHL_OFF"],
  GetAutoHeadlightSensitivity: words("AHS_", ["Extra_High", "High", "Standard", "Low", "Extra_Low"]),
  GetInteriorLightTimeoutDoorOpen: ["ILTDO_60_Min", "ILTDO_30_Min", "ILTDO_10_Min"],
  GetInteriorLightTimeoutDoorClosed: ["ILTDC_60_Sec", "ILTDC_30_Sec", "ILTDC_15_Sec", "ILTDC_7_5_Sec"],
  GetILB: words("ILB_", ["Bright", "Medium", "Dark", "Off"]),
  GetUnlockMode: ["Unlock_AllSeat", "Unlock_DriverSeat"],
  GetAutoDoorLockAT: ["AT5_Lock_OutOfPark", "AT5_Shift_OutOfPark", "AT5_DrivingUnlock_IGN_Off", "AT5_Driving", "AT5_Off"],
  GetAutoDoorLockAT6: ["AT6_Shift_OutOfPark_UnlockInPark", "AT6_Shift_OutOfPark", "AT6_Driving_Unlock_In_Park",
    "AT6_DrivingUnlock_IGN_Off", "AT6_Driving", "AT6_Off"],
  GetAutoDoorLockMT: ["MT_DrivingUnlock_IGN_Off", "MT_Driving", "MT_Off"],
  GetKeylessLockBeepVol: words("KBV_", ["Big", "Middle", "Small", "Off"]),
  GetAutoRelockTimer: words("Door_Relock_", ["90_Sec", "60_Sec", "30_Sec"]),
  GetWalkAwayLock: ["WalkAwayLock_On", "WalkAwayLock_Off"],
  GetHandsFreeLiftgate: ["HandsFreeLiftgate_On", "HandsFreeLiftgate_Off"]
};
// the msg whose payload field is not evData
var FIELD = { GetParkingSensor: "parkingSensorSetting" };

// GUI event -> the state msg it writes and echoes
var EVENTS = {
  SetDA: "GetDA", SetParkingSensor: "GetParkingSensor", SetLASIntervention: "GetLASIntervention", SetLASAlert: "GetLASAlert",
  SetTVMAutoViewStart: "GetTVMAutoViewStart", SetTVMVehiclePathLine: "GetTVMVehiclePathLine", SetTVMFrontViewDisplay: "GetTVMFrontViewDisplay",
  SetSCBS: "GetSCBS", SetSBS: "GetSBS", SetSBSDistance: "GetSBSDistance", SetSBSBuzzerVolume: "GetSBSBuzzerVolume",
  SetSCBSMode_J36IPM: "GetSBS_SCBS_J36IPM", SetSCBSDistance_J36IPM: "GetSBS_SCBS_DistanceJ36IPM",
  SetDRSS: "GetDRSS", SetDRSSDistance: "GetDRSSDistance", SetFOW: "GetFOW", SetFOWDistance: "GetFOWDistance", SetFOWBuzzerVolume: "GetFOWBuzzerVolume",
  SetLDWSBuzzerVolume: "GetLDWSBuzzerVolume", SetLDWSRumbleVolume: "GetLDWSBuzzerVolume", SetLASSoundVol: "GetLDWSBuzzerVolume",
  SetLASSound: "GetBuzzerSetting", SetLDWSTiming: "GetLDWSTiming", SetLDWSWarning: "GetLDWSWarning",
  SetRVMBuzzerVolume: "GetRVMBuzzerVolume", SetBSMBuzzerVolume: "GetBSMBuzzerVolume", SetBSMVolume: "GetBSMBuzzerVolume",
  SetBSMSystem: "BSMSystem_Status", SetMRCCDistanceControl: "GetMRCCDistanceControl",
  SetSLC: "GetSLC", SetCautionSpeed: "GetCautionSpeed", SetSLS_HUD: "GetSLS_HUD", SetSLS_WHUD: "GetSLS_HUD", SetSLS_Center: "GetSLS_Center",
  SetRainSensingWiper: "GetRainSensingWiper", Set3FlashTurnSignal: "Get3FlashTurnSignal", SetTurnSignalIndicatorVolume: "GetTurnSignalIndicatorVolume",
  SetHBC: "GetHBC", SetAFS: "GetAFS", SetDaytimeRunningLights: "GetDRL", SetHeadlightOnWarning: "GetHeadlightOnWarning", SetLHL: "GetLHL",
  SetHeadlightOffTimer: "GetHeadlightOffTimer", SetCHLT: "GetCHLT", SetAutoHeadlightSensitivity: "GetAutoHeadlightSensitivity",
  SetInteriorLightTimeoutDoorOpen: "GetInteriorLightTimeoutDoorOpen", SetInteriorLightTimeoutDoorClosed: "GetInteriorLightTimeoutDoorClosed",
  SetILB: "GetILB", SetUnlockMode: "GetUnlockMode", SetAutoDoorLockAT: "GetAutoDoorLockAT", SetAutoDoorLockAT6: "GetAutoDoorLockAT6",
  SetAutoDoorLockMT: "GetAutoDoorLockMT", SetKeylessLockBeepVol: "GetKeylessLockBeepVol", SetAutoRelockTimer: "GetAutoRelockTimer",
  SetWalkAwayLock: "GetWalkAwayLock", SetHandsFreeLiftgate: "GetHandsFreeLiftgate"
};

// GUI event -> [state msg id, GUI payload field, state payload field, validator]
var CHANGES = {};
Object.keys(EVENTS).forEach(function (id) {
  var m = EVENTS[id], f = FIELD[m] || "evData";
  CHANGES[id] = [m, f, f, oneOf(VOCAB[m])];
});

var events = {};
var HUD_TYPES = ["WHUD_color", "CHUD_color", "CHUD_mono"];
events.SelectSpeedLimitInfo = function (s) {
  return { go: "vehsettings/" + (HUD_TYPES.indexOf((s.vehsettings.HudType || {}).evData) >= 0 ? "SLI_WHUD" : "SLI") };
};
settings.bindChanges("vehsettings", CHANGES, events);

// A lone SCBS row opens its screen (routes.json); the handler sends the value the screen shows.
events.SetSCBS_J36IPM = function (s) { return { frames: frames(s, ["GetSBS_SCBS_J36IPM"]) }; };

// HUD tab. msg id -> the values the stock GUI sends. The change table HUD_CHANGES is kept apart from CHANGES, which holds the Safety and Vehicle tabs.
var HUD_VOCAB = {
  HUDHeight: null, HUDBrightness: null, HUDCalibration: null,
  HUDDisplay: [1, 2], HUDNavigation: [1, 2], HUDBrightnessControl: [1, 2],
  GetHUDRotation: ["Level_minus_3", "Level_minus_2", "Level_minus_1", "Level_Default", "Level_plus_1", "Level_plus_2", "Level_plus_3"],
  GetHUDStreet: ["Street_Always", "Street_On_Demand", "Street_Off"],
  GetHUDNavigation: ["Navigation_Off", "Navigation_Maneuver", "Navigation_LaneGuidance", "Navigation_Streetname"]
};
var HUD_MSGS = Object.keys(HUD_VOCAB);
var HUD_CHANGES = {
  SetHudHeight: ["HUDHeight", "evData", "evData", int(-13, 13)],
  SetHudCalibration: ["HUDCalibration", "evData", "evData", int(-2, 2)],
  SetHudBrightness: ["HUDBrightness", "evData", "evData", int(-20, 20)],
  SetHudBrightnessControl: ["HUDBrightnessControl", "evData", "evData", oneOf(HUD_VOCAB.HUDBrightnessControl)],
  SetHudNavigation: ["HUDNavigation", "evData", "evData", oneOf(HUD_VOCAB.HUDNavigation)],
  SetHudOpenClose: ["HUDDisplay", "evData", "evData", oneOf(HUD_VOCAB.HUDDisplay)],
  SetHUDRotation: ["GetHUDRotation", "evData", "evData", oneOf(HUD_VOCAB.GetHUDRotation)],
  SetHUDStreet: ["GetHUDStreet", "evData", "evData", oneOf(HUD_VOCAB.GetHUDStreet)],
  SelectHUDNavigation: ["GetHUDNavigation", "evData", "evData", oneOf(HUD_VOCAB.GetHUDNavigation)]
};
settings.bindChanges("vehsettings", HUD_CHANGES, events);

// the simulator's defaults for the two reset dialogs
var HUD_DEFAULTS = {
  HUDHeight: 0, HUDBrightness: 0, HUDCalibration: 0, HUDDisplay: 1, HUDNavigation: 1, HUDBrightnessControl: 1,
  GetHUDRotation: "Level_Default", GetHUDStreet: "Street_On_Demand", GetHUDNavigation: "Navigation_Maneuver"
};
var HUD_INFO = ["HUDNavigation", "GetHUDStreet", "GetHUDNavigation"];
function resetHud(ids) {
  return function (s) {
    ids.forEach(function (id) { s.vehsettings[id] = { evData: HUD_DEFAULTS[id] }; });
    return { frames: frames(s, ids), go: "back" };
  };
}
dialogs.onYes("vehsettings/HUDReset", resetHud(HUD_MSGS));
dialogs.onYes("vehsettings/HUDDisplayInfoReset", resetHud(HUD_INFO));

// The speed alarm is a number in km/h or mph (20..250 covers both units) or off (evData 1).
// Off remembers the last speed, On brings it back.
var SPEED_OFF = 1, speed = int(20, 250);
function setSpeed(s, cur, prev) {
  s.vehsettings.GetSpeedAlarm = { evData: cur };
  s.vehsettings.GetPrevSpeedAlarm = { evData: prev };
  return { frames: frames(s, ["GetSpeedAlarm", "GetPrevSpeedAlarm"]) };
}
events.SetSpeedAlarmOnOff = function (s, p) {
  var prev = s.vehsettings.GetPrevSpeedAlarm && s.vehsettings.GetPrevSpeedAlarm.evData;
  if (!p || typeof p !== "object" || !speed(prev)) return {};
  if (p.evData === "SpeedAlarm_On") return setSpeed(s, prev, prev);
  if (p.evData === "SpeedAlarm_Off") return setSpeed(s, SPEED_OFF, prev);
  return {};
};
events.SetSpeedAlarm = function (s, p) {
  var cur = s.vehsettings.GetSpeedAlarm && s.vehsettings.GetSpeedAlarm.evData;
  if (!p || typeof p !== "object" || !speed(p.evData) || cur === SPEED_OFF) return {};   // the slider is disabled while off
  return setSpeed(s, p.evData, p.evData);
};

var GATES = ["IgnitionStatus", "CanStatus", "VoltageStatus", "TSRMode", "TSRStatus", "HudType", "Hud_ControlAllowed", "NAVIEquipped"];
var INSTALLED = ["Safety_Installed", "DRSS_Installed", "FOW_Installed", "RVM_Installed", "NewBSM_Support", "BSM_Installed",
  "LDW_Installed", "LAS_Installed", "MRCC_Installed", "DA_Installed", "ParkingSensor_Installed", "TVM_Installed", "SBS_Installed", "SCBS_Installed",
  "LDWSSound_Installed", "LAS_No_Rumble", "LAS_R79_Alert_Set", "LAS_R79_InterventionTiming_Set",
  "AutoWiper_Installed", "HBC_Installed", "AHBC_Installed", "AFS_Installed", "WalkAway_Installed", "HandsFreeLiftgate_Installed",
  "ThreeFlash_Installed", "UnlockMode_Installed", "HeadlightON_Installed", "CHLT_Installed", "LHL_Installed",
  "AutoDoorLockAT6_Installed", "AutoDoorLockAT_Installed", "AutoDoorLockMT_Installed", "HeadOffTimer_Installed",
  "AutoDoorRelock_Installed", "TurnSignalVolume_Installed", "BuzzerAnswerback_Installed", "LightTimeoutDoorOpen_Installed",
  "LightTimeoutDoorClosed_Installed", "HeadlightAutoSensitivity_Installed", "DRL_Installed", "ILB_Installed", "SpeedAlarm_Installed"];

var ids = Object.keys(VOCAB), cut = ids.indexOf("GetRainSensingWiper");
var SAFETY = ids.slice(0, cut), VEHICLE = ids.slice(cut).concat(["GetSpeedAlarm", "GetPrevSpeedAlarm"]);

var SAFETY_CTX = ["SafetyTab", "DRSS", "LAS", "LASSound", "LASTiming", "LDWS", "LDWSTiming", "SLI", "SLI_WHUD", "SLSign", "SLCaution",
  "CautionSpeed", "SBS", "SBS_SCBS", "SBS_SCBS_J36IPM", "RVMVolume", "Camera360View", "BSMVolume", "BSMSystem", "MRCC", "FOW"];
var VEHICLE_CTX = ["VehicleSettingsTab", "SpeedAlarm", "IntLightingBrightness", "HeadlightOffTimer", "CHLT", "AutoHeadlightOn",
  "IntLightTimeoutDoorClosed", "IntLightTimeoutDoorOpen", "DoorLock", "DoorLockMode", "KeylessLockBeepVol", "DoorRelockTime",
  "UnlockMode", "TurnSettings", "Lighting"];

var HUD_CTX = ["HUDTab", "HUDTabJ78", "HUDTabJ36", "HUDDisplayInformation", "HUDDisplayInformationJ36", "HUDStreetInformation", "HUDNavigation"];

var ctx = {};
HUD_CTX.forEach(function (c) { ctx[c] = function (s) { return frames(s, HUD_MSGS); }; });
SAFETY_CTX.forEach(function (c) { ctx[c] = function (s) { return frames(s, SAFETY); }; });
VEHICLE_CTX.forEach(function (c) { ctx[c] = function (s) { return frames(s, VEHICLE); }; });

// The flags, gates and values are cached by the app whatever screen is shown, and the tabs build their rows from them,
// so they go out with the Settings select and again when the GUI page reconnects.
function preload(s) { return frames(s, GATES.concat(INSTALLED, SAFETY, VEHICLE, HUD_MSGS)); }

module.exports = {
  ctx: ctx,
  after: { SelectSettings: preload, connect: preload },
  events: events,
  changes: CHANGES,
  hud: { changes: HUD_CHANGES, vocab: HUD_VOCAB, defaults: HUD_DEFAULTS },
  vocab: VOCAB,
  groups: { safety: SAFETY, vehicle: VEHICLE, installed: INSTALLED, gates: GATES }
};
