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
// else, so Yes resets no value. The Progress and Error variants are not reached.
// Not emulated: the HUD tab (belongs to the display work).
//
// Variants. The simulator shows the richer side of each gate. Rows that the stock code builds only for one
// side of a mutually exclusive pair are shown for the side named here: BSMSystem (not the BSM buzzer volume list),
// SBS with SCBS in its J36IPM form (SCBS_Installed 4 with SBS_Installed 1: the stock Safety tab then draws one combined row that opens
// SBS_SCBS_J36IPM, and hides the SBS and plain SCBS rows), AT6 door lock list, SLI_WHUD (the HUD speed limit screen, not the plain SLI one).
// Sides not shown: SCBS_Installed 2 (the combined SBS/SCBS row opens SBS_SCBS, whose events SetSCBS and SetSBSDistance are
// mapped below but no row reaches that screen here) and SCBS_Installed 4 or 5 without SBS_Installed 1 (a lone SCBS row, not drawn). That row
// sends SetSCBS_J36IPM with no payload, so it is not a change event: it is a menu row, and routes.json opens SBS_SCBS_J36IPM for it (the stock
// app names no screen; that is the only screen of the SCBS J36IPM settings). The row is not drawn, so a click cannot reach it; the screen is also
// opened by GoSBS_SCBS_J36IPM (routes.json) and by `preview ctx`.
// The stock GUI sends one event for the speed limit row; the screen follows the HudType msg (WHUD_color, CHUD_color
// or CHUD_mono open SLI_WHUD, anything else SLI). The snapshot sends WHUD_color. Hud_Installed, which the syssettings
// module sends with the Settings select, is a different flag: it shows the HUD tab.

function msg(msgId, payload) {
  return { msgType: "msg", msgId: msgId, uiaId: "vehsettings", params: { payload: payload } };
}
function frames(s, ids) {
  return ids.filter(function (id) { return s.vehsettings[id]; }).map(function (id) { return msg(id, s.vehsettings[id]); });
}
function oneOf(a) { return function (v) { return a.indexOf(v) >= 0; }; }
function int(min, max) { return function (v) { return typeof v === "number" && v % 1 === 0 && v >= min && v <= max; }; }
function words(prefix, names) { return names.map(function (n) { return prefix + n; }); }

var ONOFF = ["On", "Off"];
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
Object.keys(CHANGES).forEach(function (id) {
  var c = CHANGES[id];
  events[id] = function (s, p) {
    if (!p || typeof p !== "object" || !c[3](p[c[1]])) return {};   // reject, keep state
    var pl = Object.assign({}, s.vehsettings[c[0]]);
    pl[c[2]] = p[c[1]];
    s.vehsettings[c[0]] = pl;
    return { frames: frames(s, [c[0]]) };
  };
});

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

var GATES = ["IgnitionStatus", "CanStatus", "VoltageStatus", "TSRMode", "TSRStatus", "HudType"];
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

var ctx = {};
SAFETY_CTX.forEach(function (c) { ctx[c] = function (s) { return frames(s, SAFETY); }; });
VEHICLE_CTX.forEach(function (c) { ctx[c] = function (s) { return frames(s, VEHICLE); }; });

// The flags, gates and values are cached by the app whatever screen is shown, and the tabs build their rows from them,
// so they go out with the Settings select and again when the GUI page reconnects.
function preload(s) { return frames(s, GATES.concat(INSTALLED, SAFETY, VEHICLE)); }

module.exports = {
  ctx: ctx,
  after: { SelectSettings: preload, connect: preload },
  events: events,
  changes: CHANGES,
  vocab: VOCAB,
  groups: { safety: SAFETY, vehicle: VEHICLE, installed: INSTALLED, gates: GATES }
};
