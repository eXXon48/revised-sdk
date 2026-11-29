// Warning guide app module: the list of active warnings and the detail of the selected one.
//
// Contract ids (names only), read from the stock warnguide app (its _contextTable, _messageTable and list callbacks):
//   warnguide  WarningStatus    payload { WarningList { Warning_count, Warning_Values: [int] } }   the handler fails without WarningList
//   warnguide  SelectedWarning  payload { WarningID }                                              the warning the detail shows
//   screens  WarningList, WarningDetail, HighPriorityAlert
//   events   SelectWarning      payload { WarningID }    list row; opens WarningDetail
// Entry: system SelectWarnGuide (Applications list), in routes.json. state.warnguide: warnings (ids), selected (id or null).
// The warning ids used here have a text in the stock app; ids that have none are not put in the fixture.
//
// after.connect: both msgs fill page-wide caches, so they are sent once per page on connect. SelectedWarning is sent only
// while a warning is selected, so the detail shows the same warning after a reconnect.
// R3: the WarningList template loads from its parent screen, state.system.parents.warnguide (Applications).
//
// Variants. HighPriorityAlert is a dialog the MMUI raises by itself; no GUI control opens it, so it is not reachable.
// Inert: none among the shown screens. Rejected: a WarningID that is not an integer in state.warnguide.warnings leaves the
// state and the screen as they were. The only GUI-driven change is the selected warning.

function msg(id, payload) { return { msgType: "msg", msgId: id, uiaId: "warnguide", params: { payload: payload } }; }
function ints(a) { return Array.isArray(a) && a.every(function (v) { return typeof v === "number" && v % 1 === 0; }); }

module.exports = {
  events: {
    SelectWarning: function (s, p) {
      var w = s.warnguide, id = p && p.WarningID;
      if (typeof id !== "number" || id % 1 !== 0 || !ints(w.warnings) || w.warnings.indexOf(id) < 0) return {};
      w.selected = id;
      return { frames: [msg("SelectedWarning", { WarningID: id })], go: "warnguide/WarningDetail" };
    }
  },
  after: {
    connect: function (s) {
      var w = s.warnguide, out = [];
      if (!w || !ints(w.warnings)) return out;
      out.push(msg("WarningStatus", { WarningList: { Warning_count: w.warnings.length, Warning_Values: w.warnings.slice() } }));
      if (typeof w.selected === "number") out.push(msg("SelectedWarning", { WarningID: w.selected }));
      return out;
    }
  }
};
