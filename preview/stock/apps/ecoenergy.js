// Eco energy app module: fuel consumption, control status and effectiveness views, and the settings list.
//
// Contract ids (names only), read from the stock ecoenergy app (its _contextTable, _messageTable and event senders):
//   ecoenergy  IgnitionStatus             payload { IgnSts }    ON | OFF; the sync row of Settings is greyed out until it is ON
//   ecoenergy  CurrEquippedFeature        payload { CurrFeature }    ISTOP_IELOOP | IELOOP | ISTOP_MHYBRID | MHYBRID | ISTOP | NONE
//   ecoenergy  CurrAvgDriveFuelEco        payload { CurrentAvgFuelEco { CurdrvAvlFuel { Drv1AvlFuelE }, CurdrvAvlFuel_unit } }
//   ecoenergy  CumulativeAvgFuelEconomy   payload { CumulativeAvgFuelEco { cumlEff_unit, cntrlstat_fuelEff { cumlAvgEfficiency } } }
//   ecoenergy  CurrDrvEcoPerInstBarGraph  payload { CurrDrvFuelEco_BarGraph { EEM_CurDrvAvgFuelEco: [{ Drv1AvlFuelE }] } }   the first 10 rows are drawn
//   ecoenergy  CumFuelResetEcoGraphData   payload { CumFuelResetEcoGraph { EEM_cumAvgFuelEffAfterReset: [{ cumlAvgEfficiency }] } }
//   ecoenergy  iStopModeCntrlStatus       payload { iStop_ModeStatus }   TIME | ERROR | STATUS | NONE
//   ecoenergy  iStopStatCntrlStatus       payload { iStop_StatCntrlStatus { gasolinedieselStandby { enginetypeStandy }, batterystandby { batteryStandby },
//                                         heaterstandby { heaterControlStandby }, istopStatus { istpStatus } } }   TRUE | FALSE | DISPLAY_OFF
//   ecoenergy  iELoopCntrlStatus          payload { iELoop_CntrlStatus { capacitor, motor_generator, CapToElc_B_Actl } }   LVL_0..LVL_6, NO | LEVEL1..LEVEL10
//   ecoenergy  iStopTimeCntrlStatus       payload { iStop_TimeStatus { iStop_timeIG, iStopTotalTime } }
//   ecoenergy  iStopEffectiveRate         payload { iStop_EffectiveRate { iStop_effective_rate } }
//   ecoenergy  iStopEffectiveTimeData     payload { iStop_EffectiveTime { effectiveness_iStop_time { iStop_timeIG, iStopTotalTime },
//                                         effectiveness_TotStpTime { tot_time_veh_stopped } } }
//   ecoenergy  iELoopEffectiveRate        payload { iELoop_EffectiveRate { iEloopEffectiveRate } }
//   ecoenergy  iELoopEffectiveData        payload { iEloop_EffectiveData { effectiveness_RgnPwrTotal { RgnPwrTotal },
//                                         effectiveness_ElecLoadTotal { ElecLoadTotal }, RegnPowr_unit, ElecLoad_unit } }
//   ecoenergy  CO2Reduction               payload { CO2_Reduction { reduction_CO2 } }
//   ecoenergy  TreeData                   payload { LeavesIcon_growth, TreeGrowth { TreeIcon_growth } }
//   ecoenergy  TotalSavedDistance         payload { DistanceSaved { TotSvdDistance, TotSvdDistance_unit } }
//   screens  FuelConsumption, ControlStatus, Effectiveness, Settings (list), ResetConfirm (dialog)
//   events   SelectSwitchView, SelectSourceMenu, SelectSettings (UMP buttons, routes.json), ResetConfirm (the Reset button; opens ResetConfirm)
//            SetEndingScreenOnOff { endingScreen }  ON | OFF          SetSyncOnOff { syncOnOff }  1 = off, 2 = on (the checkbox)
// The Settings screen takes its values from the ctxtChg payload { settingsEnableDisable, endingScreen, sync }.
// Fuel values are tenths of the unit; the unit is KMPERLIT, L100KM, USMILESPERGAL or UKMILESPERGAL.
// The control panel buttons all send one of these events, except HidePanel, which only folds the panel inside the GUI.
// Entry: system SelectEcoEnergy (Applications list), in routes.json. state.ecoenergy: feature, unit, endingScreen, sync, current, cumulative,
// drive (20 rows), history (10 rows), istop, ieloop, effect, view.
// state.ecoenergy.view is a transient field: the open view, written by the screen handlers, because an event handler does not see
// the screen. The switch button cycles FuelConsumption, ControlStatus, Effectiveness. The order is the simulator's choice: it is not
// visible in the GUI sources. Entering from the Applications list starts on FuelConsumption.
//
// after.connect: the stock handlers keep each value in a page-wide cache and every view reads it when drawn, so all msgs go once
// per page on connect. A value outside its set is not sent.
// R3: the Settings template loads from its parent screen, state.system.parents.ecoenergy (Applications).
//
// Variants. The feature set decides the views: the shown side is ISTOP_IELOOP (control status and effectiveness for both features).
// The hybrid views (EnergyFlow, HEVFuelConsumption, EndingHEV), the iStop modes TIME and ERROR, the ending screens
// (EndingFuelConsumption, EndingEffectiveness) and the Loading and EcoPreparing screens are not shown. FuelType is not sent.
// Dialog buttons (ruling R29): both buttons of ResetConfirm close the dialog and nothing else. Back is common Global.Cancel and Confirm is
// SelectReset (routes.json), so the cumulative history is never reset and the state does not change.
// Inert (deep flows, ruling R15): SelectRetry, and the ResetRetry and SettingsRetry dialogs, which no control opens.
// The two setting events write state and return no frames. The stock app updates its own cache when the control is pressed, and
// the only echo msg (SetSyncStatusAndTripA) encodes "ON" as 0, unlike the event (2 = on), so no echo is sent: a mapping would be invented.
// Rejected: an ending screen value other than ON or OFF and a sync value other than 1 or 2 leave the state as it was.

var FEATURES = ["ISTOP_IELOOP", "IELOOP", "ISTOP_MHYBRID", "MHYBRID", "ISTOP", "NONE"];
var UNITS = ["KMPERLIT", "L100KM", "USMILESPERGAL", "UKMILESPERGAL"];
var NEXT = { FuelConsumption: "ControlStatus", ControlStatus: "Effectiveness", Effectiveness: "FuelConsumption" };
var TRI = ["TRUE", "FALSE", "DISPLAY_OFF"];

function msg(id, payload) { return { msgType: "msg", msgId: id, uiaId: "ecoenergy", params: { payload: payload } }; }
function num(v) { return typeof v === "number" && isFinite(v); }
function rows(a, n, key) { return Array.isArray(a) && a.length >= n && a.every(function (v) { return num(v); }) && a.map(function (v) { var r = {}; r[key] = v; return r; }); }
function view(name) { return function (s) { s.ecoenergy.view = name; return []; }; }

function frames(c) {
  var out = [], d = rows(c.drive, 20, "Drv1AvlFuelE"), h = rows(c.history, 10, "cumlAvgEfficiency"), i = c.istop || {}, e = c.ieloop || {}, f = c.effect || {};
  if (c.ignition === "ON" || c.ignition === "OFF") out.push(msg("IgnitionStatus", { IgnSts: c.ignition }));
  if (FEATURES.indexOf(c.feature) >= 0) out.push(msg("CurrEquippedFeature", { CurrFeature: c.feature }));
  if (UNITS.indexOf(c.unit) < 0) return out;
  if (num(c.current)) out.push(msg("CurrAvgDriveFuelEco", { CurrentAvgFuelEco: { CurdrvAvlFuel: { Drv1AvlFuelE: c.current }, CurdrvAvlFuel_unit: c.unit } }));
  if (num(c.cumulative)) out.push(msg("CumulativeAvgFuelEconomy", { CumulativeAvgFuelEco: { cumlEff_unit: c.unit, cntrlstat_fuelEff: { cumlAvgEfficiency: c.cumulative } } }));
  if (d) out.push(msg("CurrDrvEcoPerInstBarGraph", { CurrDrvFuelEco_BarGraph: { EEM_CurDrvAvgFuelEco: d } }));
  if (h) out.push(msg("CumFuelResetEcoGraphData", { CumFuelResetEcoGraph: { EEM_cumAvgFuelEffAfterReset: h } }));
  if (["TIME", "ERROR", "STATUS", "NONE"].indexOf(i.mode) >= 0) out.push(msg("iStopModeCntrlStatus", { iStop_ModeStatus: i.mode }));
  if ([i.engine, i.battery, i.heater, i.status].every(function (v) { return TRI.indexOf(v) >= 0; })) {
    out.push(msg("iStopStatCntrlStatus", { iStop_StatCntrlStatus: { gasolinedieselStandby: { enginetypeStandy: i.engine }, batterystandby: { batteryStandby: i.battery },
      heaterstandby: { heaterControlStandby: i.heater }, istopStatus: { istpStatus: i.status } } }));
  }
  if (/^LVL_[0-6]$/.test(e.capacitor) && /^(NO|LEVEL([1-9]|10))$/.test(e.generator) && num(e.load)) {
    out.push(msg("iELoopCntrlStatus", { iELoop_CntrlStatus: { capacitor: e.capacitor, motor_generator: e.generator, CapToElc_B_Actl: e.load } }));
  }
  if (num(i.timeIG) && num(i.totalTime)) out.push(msg("iStopTimeCntrlStatus", { iStop_TimeStatus: { iStop_timeIG: i.timeIG, iStopTotalTime: i.totalTime } }));
  if (num(i.rate)) out.push(msg("iStopEffectiveRate", { iStop_EffectiveRate: { iStop_effective_rate: i.rate } }));
  if (num(i.timeIG) && num(i.totalTime) && num(i.stoppedTime)) {
    out.push(msg("iStopEffectiveTimeData", { iStop_EffectiveTime: { effectiveness_iStop_time: { iStop_timeIG: i.timeIG, iStopTotalTime: i.totalTime },
      effectiveness_TotStpTime: { tot_time_veh_stopped: i.stoppedTime } } }));
  }
  if (num(e.rate)) out.push(msg("iELoopEffectiveRate", { iELoop_EffectiveRate: { iEloopEffectiveRate: e.rate } }));
  if (num(f.co2)) out.push(msg("CO2Reduction", { CO2_Reduction: { reduction_CO2: f.co2 } }));
  if (num(f.leaves) && num(f.tree)) out.push(msg("TreeData", { LeavesIcon_growth: f.leaves, TreeGrowth: { TreeIcon_growth: f.tree } }));
  if (num(f.saved) && typeof f.savedUnit === "string") out.push(msg("TotalSavedDistance", { DistanceSaved: { TotSvdDistance: f.saved, TotSvdDistance_unit: f.savedUnit } }));
  if (num(e.regen) && num(e.elec) && typeof e.energyUnit === "string") {
    out.push(msg("iELoopEffectiveData", { iEloop_EffectiveData: { effectiveness_RgnPwrTotal: { RgnPwrTotal: e.regen }, effectiveness_ElecLoadTotal: { ElecLoadTotal: e.elec },
      RegnPowr_unit: e.energyUnit, ElecLoad_unit: e.energyUnit } }));
  }
  return out;
}

module.exports = {
  ctx: { FuelConsumption: view("FuelConsumption"), ControlStatus: view("ControlStatus"), Effectiveness: view("Effectiveness"), Settings: view(null) },
  payload: {
    Settings: function (s) { return { settingsEnableDisable: "ENABLED", endingScreen: s.ecoenergy.endingScreen, sync: s.ecoenergy.sync }; }
  },
  events: {
    SelectSwitchView: function (s) { var n = NEXT[s.ecoenergy.view]; return n ? { go: "ecoenergy/" + n } : {}; },
    SetEndingScreenOnOff: function (s, p) {
      var v = p && p.endingScreen;
      if (v === "ON" || v === "OFF") s.ecoenergy.endingScreen = v;
      return {};
    },
    SetSyncOnOff: function (s, p) {
      var v = p && p.syncOnOff;
      if (v === 1 || v === 2) s.ecoenergy.sync = v;
      return {};
    }
  },
  after: { connect: function (s) { return s.ecoenergy ? frames(s.ecoenergy) : []; } }
};
