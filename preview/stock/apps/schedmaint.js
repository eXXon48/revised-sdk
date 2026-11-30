// Scheduled maintenance app module: the maintenance list, the three detail screens and the oil interval list.
//
// Contract ids (names only), read from the stock schedmaint app (its _contextTable, _messageTable and event senders):
//   schedmaint  MaintenanceListData          payload { MaintenanceList { Disp_distance, Oil_setting_disp, DistIncr_scale, DistIncr_scale_mile,
//                                            TimeIncr_scale, DistanceDue_KM, DistanceDue_MILE, TimeDue, SchedMaintsetDistDefault,
//                                            SchedMntSetTimeDefault, TireRotationSetDistDefault, OilSetDistDefault, ScdMaintSetting,
//                                            TireRotationSetting, OilChangeSetting, Unit } }
//   schedmaint  SchedMaintCMUModelType       payload { schedMaintCMUModelType { ModelType, CMUModel } }
//   schedmaint  OilLife                      payload { oillife { oillifeValue, oillifeCountDown } }     oillifeValue is a multiple of 10 up to 100
//   schedmaint  SchedMaintDistRemaining      payload { schedmaintdistance { Distance, Unit } }
//   schedmaint  TireRotationDistRemaining    payload { tirerotationdistance { Distance, Unit } }
//   schedmaint  OilMaintenanceDistanceChange payload { distance { Distance, Unit } }
//   schedmaint  SchedMaintTimeRemaining      payload { schedmaintTime }              days; the list shows months from 30 days up
//   schedmaint  SchedMaintSetting            payload { schedmaintsetting }      On | Off | Manual
//   schedmaint  TireRotationSetting          payload { tirerotationsetting }    On | Off
//   schedmaint  OilMaintSetting              payload { oilmaintsetting }        Flexible | Fixed | On | Off
//   schedmaint  OilChangeSettingDynamic      payload { oilchangesettingdynamic } AutoAndManual | Auto_Only | Manual_Only | Auto_disabledAndManual | All_disabled
//   screens  MaintenanceList, ScheduledMaintenanceDetail, TireRotationDetail, OilChangeDetail, SettingInterval (list),
//            ConfirmReset, ConfirmOff (dialogs)
//   events   SelectScheduledMaintenance, SelectTireRotation, SelectOilChange, SelectReset      list rows and the reset button (routes.json)
//            SetSchedMaintOnOff { schedMaint }, SetTireRotationOnOff { tireRotation }          On opens nothing; Off opens ConfirmOff
//   common   Global.GoBack is the Back button of both dialogs; Global.Yes is the Reset button of ConfirmReset and the Turn Off button of ConfirmOff
//            SetDistanceValue { DistanceValue }        the same id in the three details; the open detail says which distance
//            SelectSettingInterval { settingValue }    Setting opens SettingInterval
//            SetOilChange { oilChange }                the interval list rows
// Entry: system SelectSchedMaint (Applications list), in routes.json. state.schedmaint: unit (MILE | KM), oilDisp, scheduled
// { setting, distance, duration }, tire { setting, distance }, oil { setting, distance, life, lifeCountdown }, view.
// state.schedmaint.view is a transient field: the open screen, written by the screen handlers, because an event handler does not
// see the screen. It is null outside the three details.
// Distance steps: miles 250 from 500 to 99750, kilometers 500 from 1000 to 99500.
//
// after.connect: the stock handlers keep every value in a page-wide cache and the list and details read it when drawn, so all
// msgs go once per page on connect. If the stored values are not valid, nothing is sent.
// R3: the MaintenanceList template loads from its parent screen, state.system.parents.schedmaint (Applications).
//
// Variants. The list rows depend on the market (Disp_distance, Oil_setting_disp) and on the model type; the rich side is shown
// (distance, time and oil rows, flexible oil change). The other markets and models are not shown. The Manual mode of the
// scheduled maintenance is not shown.
// Dialog buttons (ruling R29): every button of ConfirmReset and ConfirmOff closes the dialog. Back (Global.GoBack) and Reset
// (Global.Yes) of ConfirmReset only dismiss: nothing is reset. Back of ConfirmOff only dismisses. Turn Off (Global.Yes of ConfirmOff)
// also changes state: it writes Off to the setting whose switch opened the dialog, as SetSchedMaintOnOff, SetTireRotationOnOff and
// SetOilChange write it elsewhere, and echoes it. The dialog does not know which switch opened it, so the open detail (state.schedmaint.view)
// says which setting it is. Global.Yes is shared by all apps; it acts only while ConfirmOff is open.
// Inert (deep flows, ruling R15): SetTimeValue, SelectRetry, and the retry, flexible and fixed oil dialogs (ResetRetry, OffRetry,
// OilChangeFlexible, FlexibleRetry, ConfirmFixed, FixedRetry), which no control opens. SchMntSettingStatus, SchedMaintDue and
// SettingMessage are not sent.
// Rejected: a distance outside the step and range of the unit or without an open detail, and any mode outside its set, leave the
// state as it was.

var LIMITS = { MILE: { step: 250, min: 500, max: 99750 }, KM: { step: 500, min: 1000, max: 99500 } };
var DETAIL = { ScheduledMaintenanceDetail: "scheduled", TireRotationDetail: "tire", OilChangeDetail: "oil" };
var DIST_MSG = { scheduled: ["SchedMaintDistRemaining", "schedmaintdistance"], tire: ["TireRotationDistRemaining", "tirerotationdistance"], oil: ["OilMaintenanceDistanceChange", "distance"] };
var OIL_DISP = ["AutoAndManual", "Auto_Only", "Manual_Only", "Auto_disabledAndManual", "All_disabled"];

function msg(id, payload) { return { msgType: "msg", msgId: id, uiaId: "schedmaint", params: { payload: payload } }; }
function num(v) { return typeof v === "number" && isFinite(v); }
function dist(c, v) { var l = LIMITS[c.unit]; return !!l && num(v) && v >= l.min && v <= l.max && (v - l.min) % l.step === 0; }

function distMsg(c, key) {
  var m = DIST_MSG[key], p = {};
  p[m[1]] = { Distance: c[key].distance, Unit: c.unit };
  return msg(m[0], p);
}
function setting(c, key) {
  if (key === "scheduled") return msg("SchedMaintSetting", { schedmaintsetting: c.scheduled.setting });
  if (key === "tire") return msg("TireRotationSetting", { tirerotationsetting: c.tire.setting });
  return msg("OilMaintSetting", { oilmaintsetting: c.oil.setting });
}
function onOff(key, field) {
  return function (s, p) {
    var v = p && p[field];
    if (v !== "On" && v !== "Off") return {};
    if (v === "Off") return { go: "schedmaint/ConfirmOff" };
    s.schedmaint[key].setting = v;
    return { frames: [setting(s.schedmaint, key)] };
  };
}
// Global.Yes while ConfirmOff is open: switch off the setting that the open detail stands for. {} anywhere else, so the route table closes the dialog.
function confirmOff(s, p, top) {
  var c = s.schedmaint, key = c && DETAIL[c.view];
  if (top !== "schedmaint/ConfirmOff" || !key) return {};
  c[key].setting = "Off";
  return { frames: [setting(c, key)], go: "back" };
}
function screen(name) { return function (s) { s.schedmaint.view = name; return []; }; }

function valid(c) {
  return !!c && !!LIMITS[c.unit] && OIL_DISP.indexOf(c.oilDisp) >= 0 && !!c.scheduled && !!c.tire && !!c.oil &&
    ["On", "Off", "Manual"].indexOf(c.scheduled.setting) >= 0 && ["On", "Off"].indexOf(c.tire.setting) >= 0 &&
    ["Flexible", "Fixed", "On", "Off"].indexOf(c.oil.setting) >= 0 &&
    dist(c, c.scheduled.distance) && dist(c, c.tire.distance) && dist(c, c.oil.distance) &&
    num(c.scheduled.duration) && num(c.oil.life) && num(c.oil.lifeCountdown);
}

var app = {
  ctx: {
    MaintenanceList: screen(null),
    ScheduledMaintenanceDetail: screen("ScheduledMaintenanceDetail"),
    TireRotationDetail: screen("TireRotationDetail"),
    OilChangeDetail: screen("OilChangeDetail")
  },
  events: {
    SetSchedMaintOnOff: onOff("scheduled", "schedMaint"),
    SetTireRotationOnOff: onOff("tire", "tireRotation"),
    SetDistanceValue: function (s, p) {
      var c = s.schedmaint, key = DETAIL[c.view], v = p && p.DistanceValue;
      if (!key || !dist(c, v)) return {};
      c[key].distance = v;
      return { frames: [distMsg(c, key)] };
    },
    SelectSettingInterval: function (s, p) { return p && p.settingValue === "Setting" ? { go: "schedmaint/SettingInterval" } : {}; },
    SetOilChange: function (s, p) {
      var v = p && p.oilChange;
      if (v === "Off") return { go: "schedmaint/ConfirmOff" };
      if (v !== "Flexible" && v !== "Fixed") return {};
      s.schedmaint.oil.setting = v;
      return { frames: [setting(s.schedmaint, "oil")], go: "back" };
    }
  },
  after: {
    connect: function (s) {
      var c = s.schedmaint;
      if (!valid(c)) return [];
      return [
        msg("MaintenanceListData", { MaintenanceList: { Disp_distance: true, Oil_setting_disp: c.oilDisp, DistIncr_scale: 500, DistIncr_scale_mile: 250,
          TimeIncr_scale: 1, DistanceDue_KM: 500, DistanceDue_MILE: 250, TimeDue: 30, SchedMaintsetDistDefault: c.scheduled.distance,
          SchedMntSetTimeDefault: c.scheduled.duration, TireRotationSetDistDefault: c.tire.distance, OilSetDistDefault: c.oil.distance,
          ScdMaintSetting: c.scheduled.setting, TireRotationSetting: c.tire.setting, OilChangeSetting: c.oil.setting, Unit: c.unit } }),
        msg("SchedMaintCMUModelType", { schedMaintCMUModelType: { ModelType: 1, CMUModel: 1 } }),
        msg("OilLife", { oillife: { oillifeValue: c.oil.life, oillifeCountDown: c.oil.lifeCountdown } }),
        distMsg(c, "scheduled"), distMsg(c, "tire"), distMsg(c, "oil"),
        msg("SchedMaintTimeRemaining", { schedmaintTime: c.scheduled.duration }),
        setting(c, "scheduled"), setting(c, "tire"), setting(c, "oil"),
        msg("OilChangeSettingDynamic", { oilchangesettingdynamic: c.oilDisp })
      ];
    }
  }
};

module.exports = { apps: { schedmaint: app, common: { events: { "Global.Yes": confirmOff } } } };
