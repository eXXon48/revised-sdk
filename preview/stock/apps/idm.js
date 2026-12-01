// Intelligent drive master app module: the simple and training views and the settings list.
//
// Contract ids (names only), read from the stock idm app (its _contextTable, _messageTable and event senders):
//   idm  CurrBarData                      payload { Curr_Bar_Data }     tenths of a score, 0 to 50
//   idm  CurrDriverScore                  payload { CurrScore }
//   idm  AvgDriverScore                   payload { AvgScore }
//   idm  DriverHighScore                  payload { HighScore }
//   idm  AccelTrendzData                  payload { CurrAccel }
//   idm  BreakTrendzData                  payload { CurrBreak }
//   idm  SteerTrendzData                  payload { CurrSteer }
//   idm  Message_TransitionBarScoreData   payload { TransitionBarValues { transBarData { scoreTrans: [int] } } }   tenths of a score, 0 to 50 (the graph limit is 5)
//   idm  DriverNickNameAndId              payload { Driver_Info { drvId, drvName_exist, drvNickname } }
//   idm  CurrStageNumber                  payload { StageNum }          ONE | TWO | THREE | FOUR | FIVE
//   idm  EndScrn                          payload { EndScrnSet }        ON | OFF
//   idm  MeterAmbSetting                  payload { AmbSetting }        ON | OFF | NOT_ADPT
//   idm  EOLEndingScreen                  payload { EolEndScrnSet }     ON | OFF
//   idm  IgnitionStatus                   payload { IgnSts }            ON | OFF
//   screens  Simple, Training, Settings (list), AmbientRetry (dialog)
//   events   SelectSwitchView, SelectSourceMenu, SelectSettings (UMP buttons, routes.json)
//            SetEndingScreenOnOff { endingScreen }  ON | OFF          SetMeterAmbientDisplayOnOff { meterAmbientDisplay }  ON | OFF
// The Settings screen takes its values from the ctxtChg payload { endingScreen, ambMeterDspl }.
// The control panel buttons all send one of these events, except HidePanel, which only folds the panel inside the GUI.
// Entry: system SelectIntelligentDriveMaster (Applications list), in routes.json. state.idm: stage, score, average, bar, bars (10 rows),
// driver { id, name }, endingScreen, ambient, ignition, eolEnding, trend { accel, brake, steer }, view.
// state.idm.view is a transient field: the open view, written by the screen handlers, because an event handler does not see the
// screen. The switch button toggles Simple and Training; entering from the Applications list starts on Simple.
//
// after.connect: the stock handlers keep each value in a page-wide cache and the views read it when drawn, so all msgs go once per
// page on connect; the setting echoes below also change the cache. A value outside its set is not sent. DriverHighScore, StageData and
// DriverAdviceComment are not sent.
// R3: the Settings template loads from its parent screen, state.system.parents.idm (Applications).
//
// Variants. The ending screens (EndingSimple, EndingTraining) appear on ignition off and are not reachable. The Loading and
// IdmPreparing screens are not shown. The ambient setting NOT_ADPT (feature not fitted) is not shown.
// Inert (deep flows): SelectRetry, EndingTimeout, and the AmbientRetry dialog. The dialog opens only when the MMUI reports a
// failed ambient setting, which no control causes. Cancel dismisses it through the common Global.Cancel route; SelectRetry is not mapped.
// Rejected: a setting value other than ON or OFF leaves the state as it was.

var STAGES = ["ONE", "TWO", "THREE", "FOUR", "FIVE"];

function msg(id, payload) { return { msgType: "msg", msgId: id, uiaId: "idm", params: { payload: payload } }; }
function num(v) { return typeof v === "number" && isFinite(v); }
function onOff(v) { return v === "ON" || v === "OFF"; }
function view(name) { return function (s) { s.idm.view = name; return []; }; }

function setter(key, field, id, out) {
  return function (s, p) {
    var v = p && p[field], r = {};
    if (!onOff(v)) return {};
    s.idm[key] = v;
    r[out] = v;
    return { frames: [msg(id, r)] };
  };
}

module.exports = {
  ctx: { Simple: view("Simple"), Training: view("Training"), Settings: view(null) },
  payload: {
    Settings: function (s) { return { endingScreen: s.idm.endingScreen, ambMeterDspl: s.idm.ambient }; }
  },
  events: {
    SelectSwitchView: function (s) { var v = s.idm.view; return v === "Simple" ? { go: "idm/Training", replace: true } : v === "Training" ? { go: "idm/Simple", replace: true } : {}; },
    SetEndingScreenOnOff: setter("endingScreen", "endingScreen", "EndScrn", "EndScrnSet"),
    SetMeterAmbientDisplayOnOff: setter("ambient", "meterAmbientDisplay", "MeterAmbSetting", "AmbSetting")
  },
  after: {
    connect: function (s) {
      var c = s.idm, out = [], d = c && c.driver, t = c && c.trend || {};
      if (!c) return out;
      if (STAGES.indexOf(c.stage) >= 0) out.push(msg("CurrStageNumber", { StageNum: c.stage }));
      if (num(c.score)) out.push(msg("CurrDriverScore", { CurrScore: c.score }));
      if (num(c.average)) out.push(msg("AvgDriverScore", { AvgScore: c.average }));
      if (d && num(d.id) && typeof d.name === "string") out.push(msg("DriverNickNameAndId", { Driver_Info: { drvId: d.id, drvName_exist: d.name.length > 0, drvNickname: d.name } }));
      if (onOff(c.ignition)) out.push(msg("IgnitionStatus", { IgnSts: c.ignition }));
      if (Array.isArray(c.bars) && c.bars.every(num)) out.push(msg("Message_TransitionBarScoreData", { TransitionBarValues: { transBarData: { scoreTrans: c.bars.slice() } } }));
      if (num(c.bar)) out.push(msg("CurrBarData", { Curr_Bar_Data: c.bar }));
      if (num(t.accel)) out.push(msg("AccelTrendzData", { CurrAccel: t.accel }));
      if (num(t.brake)) out.push(msg("BreakTrendzData", { CurrBreak: t.brake }));
      if (num(t.steer)) out.push(msg("SteerTrendzData", { CurrSteer: t.steer }));
      if (onOff(c.endingScreen)) out.push(msg("EndScrn", { EndScrnSet: c.endingScreen }));
      if (onOff(c.ambient)) out.push(msg("MeterAmbSetting", { AmbSetting: c.ambient }));
      if (onOff(c.eolEnding)) out.push(msg("EOLEndingScreen", { EolEndScrnSet: c.eolEnding }));
      return out;
    }
  }
};
