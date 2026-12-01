// Diagnostics app module: a small test engine over invented trouble codes.
//
// Contract ids (names only), read from the stock diag app (its _contextTable, _messageTable and event senders):
//   diag  TestModeStatus  payload { mode }                    NormalTestMode | JCITestMode | HDCertificationTestMode
//   diag  TestInfo        payload { testInfo: [{ TestID, TestName }], totalNoOfTest, endOfList }   the ids the keypad accepts
//   diag  GUIState        payload { keypadEnabled, keypadButtonsStatus: [{ KeyPadButtonState }], enterEnabled, delEnabled, clearEnabled,
//                         exitText, exitEnabled }              which buttons are live; exitText is EXIT while idle and END while a test runs
//   diag  TestStatus      payload { teststatus }              the status window
//   diag  DataResponse    payload { dataresponse: { response_message }, endOfData }   the data window; endOfData true replaces its text
//   diag  ClearScreen     no payload                          empties both windows and greys Enter
//   screens  Diagnostics (test template)
//   events   DiagLoaded                                       sent by the screen when it is ready
//            ReadDTC          payload { testId }              Enter: runs the test with that id
//            ClearDTC                                         Clear
//            EndTest                                          the exit button while it reads END
//            Deactivation                                     the exit button while it reads EXIT
//            ActivateJCITest, DeactivateJCITest               the long press of the keypad, which switches the test mode
// Entry: the stock status bar (common Common.js) sends syssettings SelectDiagnostics for a long press of the clock followed by a long
// press of Home within 9 s, on any screen; routes.json opens Diagnostics for it. The jump target diag/Diagnostics reaches it too.
// state.diag: mode, running (the id of the running test or null), status and data (what the two windows show), codes ([{ code, text }],
// invented), tests and jciTests ([{ id, name, kind: "codes" | "result", result }]).
//
// Outcomes the simulator picks (the stock GUI names the events, and the diagnosis itself is native, so it names no result):
//   - The engine is a list of tests per mode. ReadDTC runs one test at once: running is set, the status window reads "<name> - Running"
//     and the data window shows the result, the stored trouble codes for a "codes" test or the fixed result line of any other. Nothing is
//     ever timed: a test stays running until EndTest.
//   - While a test runs the keypad, Delete and Clear are off and the exit button reads END; EndTest ends the test ("<name> - Ended") and
//     the data stays. Another ReadDTC then runs a test again.
//   - ClearDTC empties state.diag.codes (only while no test runs), shows "Trouble codes - Cleared" and "No trouble codes stored", and a
//     later "codes" test lists nothing. The codes do not come back by themselves.
//   - Deactivation ends the diagnostic session: the test (if any) ends, the mode is Normal and both windows are empty, and the screen is
//     left for the one below it. The codes are the car's, so they stay. The screen asks for the test list again on its next entry.
//   - ActivateJCITest and DeactivateJCITest are a pair over state.diag.mode: the first needs Normal mode and no running test, the second
//     the JCI mode. Each swaps the test list and empties the windows.
// Rejected: a test id that is not in the list of the mode, ReadDTC or ActivateJCITest while a test runs, EndTest with none, and a long
// press that does not fit the mode leave the state as it was.
// Variants. The HD certification mode and the data window formats of the native tests are not emulated.

var NORMAL = "NormalTestMode", JCI = "JCITestMode";

function msg(id, payload) { return { msgType: "msg", msgId: id, uiaId: "diag", params: { payload: payload } }; }
function tests(d) { return d.mode === JCI ? d.jciTests : d.tests; }
function ok(d) {
  return !!d && Array.isArray(d.codes) && Array.isArray(d.tests) && Array.isArray(d.jciTests) && (d.mode === NORMAL || d.mode === JCI) &&
    (d.running === null || typeof d.running === "number");
}
function test(d, id) { return typeof id === "number" && tests(d).filter(function (t) { return t.id === id; })[0] || null; }
function result(d, t) {
  if (t.kind !== "codes") return t.result;
  return d.codes.length ? d.codes.map(function (c) { return c.code + "  " + c.text; }).join("\n") : "No trouble codes stored";
}

function mode(d) { return msg("TestModeStatus", { mode: d.mode }); }
function info(d) {
  var l = tests(d);
  return msg("TestInfo", { testInfo: l.map(function (t) { return { TestID: t.id, TestName: t.name }; }), totalNoOfTest: l.length, endOfList: true });
}
function gui(d) {
  var run = d.running !== null, keys = [], i;
  for (i = 0; i < 10; i++) keys.push({ KeyPadButtonState: run ? 0 : 1 });
  return msg("GUIState", { keypadEnabled: !run, keypadButtonsStatus: keys, enterEnabled: !run, delEnabled: !run, clearEnabled: !run,
    exitText: run ? "END" : "EXIT", exitEnabled: true });
}
function status(d) { return msg("TestStatus", { teststatus: d.status }); }
function data(d) { return msg("DataResponse", { dataresponse: { response_message: d.data }, endOfData: true }); }

// the whole screen: mode, test list and key state, plus the status and data lines if there are any
function screen(d) {
  var out = [mode(d), info(d), gui(d)];
  if (d.status) out.push(status(d));
  if (d.data) out.push(data(d));
  return out;
}

module.exports = {
  events: {
    ReadDTC: function (s, p) {
      var d = s.diag, t = ok(d) && d.running === null && test(d, p && p.testId);
      if (!t) return {};
      d.running = t.id; d.status = t.name + " - Running"; d.data = result(d, t);
      return { frames: [gui(d), status(d), data(d)] };
    },
    ClearDTC: function (s) {
      var d = s.diag;
      if (!ok(d) || d.running !== null) return {};
      d.codes = []; d.status = "Trouble codes - Cleared"; d.data = "No trouble codes stored";
      return { frames: [status(d), data(d)] };
    },
    EndTest: function (s) {
      var d = s.diag, t = ok(d) && d.running !== null && test(d, d.running);
      if (!t) return {};
      d.running = null; d.status = t.name + " - Ended";
      return { frames: [gui(d), status(d)] };
    },
    Deactivation: function (s) {
      var d = s.diag;
      if (!ok(d)) return {};
      d.running = null; d.mode = NORMAL; d.status = ""; d.data = "";
      return { frames: [mode(d)], go: "back", unwind: ["diag/Diagnostics"] };
    },
    ActivateJCITest: function (s) {
      var d = s.diag;
      if (!ok(d) || d.mode !== NORMAL || d.running !== null) return {};
      d.mode = JCI; d.status = ""; d.data = "";
      return { frames: [msg("ClearScreen", {}), mode(d), info(d), gui(d)] };
    },
    DeactivateJCITest: function (s) {
      var d = s.diag;
      if (!ok(d) || d.mode !== JCI || d.running !== null) return {};
      d.mode = NORMAL; d.status = ""; d.data = "";
      return { frames: [msg("ClearScreen", {}), mode(d), info(d), gui(d)] };
    }
  },
  // the screen keeps what it was told while it is open; a left session (Deactivation) drops the test list, so the whole screen is sent on every entry, as on connect
  ctx: { Diagnostics: function (s) { return ok(s.diag) ? screen(s.diag) : []; } },
  after: { connect: function (s) { return ok(s.diag) ? screen(s.diag) : []; } }
};
