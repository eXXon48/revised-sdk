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
//            NickNameData { nickname }                keyboard result: the new name of the current driver
// Entry: system SelectDriverIdentification (Applications list), in routes.json. state.driverid: enabled, current (1..5), drivers (five names).
//
// after.connect: the stock handlers keep the list, the current driver and the setting in page-wide caches and the menu reads them
// when drawn, so the msgs go once per page on connect. A stored value outside its set is not sent.
// R3: the DriverMenu template loads from its parent screen, state.system.parents.driverid (Applications).
//
// Nickname. The Keyboard screen fills its field from the app's own cache, so it needs no msg. Its OK button checks the name against the other
// drivers inside the GUI, updates the GUI's own copy and sends NickNameData { nickname }; a name that is already taken goes out as an empty
// nickname, which the car answers with the Nickname dialog (its OK button is common Global.Yes, routes.json, ruling R29). Otherwise the answer
// is the new name in state.driverid.drivers for the current driver (DriverList and CurrentDriverDataAsync, as on connect) and Back to
// DriverMenu. The name is at most 8 characters, the keyboard's limit. The keyboard's Cancel button is common Global.GoBack.
// Variants. Driver 0 (no driver identified) is not shown.
// Rejected: a driver outside 1..5, a switch value other than ON or OFF, and a nickname that is not a string of 1 to 8 characters (other
// than the empty duplicate marker) leave the state as it was.

function msg(id, payload) { return { msgType: "msg", msgId: id, uiaId: "driverid", params: { payload: payload } }; }
function names(c) { return Array.isArray(c.drivers) && c.drivers.length === 5 && c.drivers.every(function (n) { return typeof n === "string"; }); }
function slot(v) { return typeof v === "number" && v % 1 === 0 && v >= 1 && v <= 5; }
function list(c) { return msg("DriverList", { di_drv_list: { drvCount: 5, drvList: c.drivers.map(function (n) { return { drvNickname: n }; }) } }); }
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
    NickNameData: function (s, p) {
      var c = s.driverid, v = p && p.nickname;
      if (typeof v !== "string" || !slot(c.current) || !names(c)) return {};
      if (v === "") return { go: "driverid/Nickname" };
      if (v.length > 8) return {};
      c.drivers[c.current - 1] = v;
      return { frames: [list(c), current(c)], go: "back" };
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
      out.push(list(c));
      if (slot(c.current)) out.push(current(c));
      if (typeof c.enabled === "boolean") out.push(setting(c));
      return out;
    }
  }
};
