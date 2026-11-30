// Driver identification app module: the driver menu with five driver slots and the on/off switch.
//
// Contract ids (names only), read from the stock driverid app (its _contextTable, _messageTable and list callbacks):
//   driverid  DriverList               payload { di_drv_list { drvCount, drvList: [{ drvNickname }] } }    five rows; an empty name keeps the default label
//   driverid  CurrentDriverDataAsync   payload { di_curr_drv_async { drvId (0..5), drvName_exist, drvNickname } }
//   driverid  Setting                  payload { di_sett }     ON | OFF
//   screens  DriverMenu (list), Keyboard, Nickname (duplicate-name dialog)
//   events   SelectDriverID { driverID }              1..5, driver row
//            SelectDriverIDOnOff { driverIDOnOff }    ON | OFF
//            SelectEditNickname                       opens Keyboard (routes.json)
//            NickNameData { nickname }                keyboard result
// Entry: system SelectDriverIdentification (Applications list), in routes.json. state.driverid: enabled, current (1..5), drivers (five names).
//
// after.connect: the stock handlers keep the list, the current driver and the setting in page-wide caches and the menu reads them
// when drawn, so the msgs go once per page on connect. A stored value outside its set is not sent.
// R3: the DriverMenu template loads from its parent screen, state.system.parents.driverid (Applications).
//
// Variants. The Nickname dialog appears only for a duplicate name and is not reachable; its OK button is common Global.Yes, which closes any
// dialog (routes.json, ruling R29). Driver 0 (no driver identified) is not shown.
// Inert (deep flows, ruling R15): NickNameData and the Keyboard screen beyond its first view, so a nickname is never stored.
// Rejected: a driver outside 1..5 and a switch value other than ON or OFF leave the state as it was.

function msg(id, payload) { return { msgType: "msg", msgId: id, uiaId: "driverid", params: { payload: payload } }; }
function names(c) { return Array.isArray(c.drivers) && c.drivers.length === 5 && c.drivers.every(function (n) { return typeof n === "string"; }); }
function slot(v) { return typeof v === "number" && v % 1 === 0 && v >= 1 && v <= 5; }
function current(c) {
  var n = c.drivers[c.current - 1];
  return msg("CurrentDriverDataAsync", { di_curr_drv_async: { drvId: c.current, drvName_exist: n.length > 0, drvNickname: n } });
}
function setting(c) { return msg("Setting", { di_sett: c.enabled ? "ON" : "OFF" }); }

module.exports = {
  events: {
    SelectDriverID: function (s, p) {
      var c = s.driverid, v = p && p.driverID;
      if (!slot(v) || !names(c)) return {};
      c.current = v;
      return { frames: [current(c)] };
    },
    SelectDriverIDOnOff: function (s, p) {
      var v = p && p.driverIDOnOff;
      if (v !== "ON" && v !== "OFF") return {};
      s.driverid.enabled = v === "ON";
      return { frames: [setting(s.driverid)] };
    }
  },
  after: {
    connect: function (s) {
      var c = s.driverid, out = [];
      if (!c || !names(c)) return out;
      out.push(msg("DriverList", { di_drv_list: { drvCount: 5, drvList: c.drivers.map(function (n) { return { drvNickname: n }; }) } }));
      if (slot(c.current)) out.push(current(c));
      if (typeof c.enabled === "boolean") out.push(setting(c));
      return out;
    }
  }
};
