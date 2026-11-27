// Model self-test: node preview/stock/selftest.js
var assert = require("assert"), model = require("./model");
var HOME = "system/HomeScreen";
var rules = [
  { "on": "system/SelectApplications", "go": "system/Applications" },
  { "on": "system/SelectSettings", "go": "syssettings/DisplayTab" },
  { "on": "common/Global.IntentSettingsTab", "payload": { "settingsTab": "Clock" }, "go": "syssettings/ClockTab", "replace": true },
  { "on": "common/Global.GoBack", "go": "back" },
  { "on": "common/Global.IntentHome", "go": "home" }
];
function mk() { var M = model.create({}, rules, {}); M.show(HOME); return M; }
function ev(M, uia, id, params) { return M.event({ msgType: "event", uiaId: uia, eventId: id, params: params }); }
function target(f) { return f.uiaId + "/" + f.ctxtId; }
var tab = { payload: { settingsTab: "Clock" } };

var M = mk(), r = ev(M, "system", "SelectApplications");
assert.strictEqual(r.now[0].msgType, "ctxtChg");
assert.strictEqual(target(r.now[0]), "system/Applications");
r = ev(M, "common", "Global.GoBack");
assert.strictEqual(target(r.now[0]), HOME);
console.log("route_pushes_and_back_pops");

M = mk();
assert.strictEqual(ev(M, "common", "Global.GoBack").now.length, 0);
console.log("back_on_empty_stack_is_noop");

M = mk(); ev(M, "system", "SelectApplications"); ev(M, "system", "SelectSettings");
ev(M, "common", "Global.IntentHome");
assert.strictEqual(M.top(), HOME);
assert.strictEqual(ev(M, "common", "Global.GoBack").now.length, 0);
console.log("home_clears_stack");

M = mk(); ev(M, "system", "SelectSettings"); ev(M, "common", "Global.IntentSettingsTab", tab);
assert.strictEqual(M.top(), "syssettings/ClockTab");
assert.strictEqual(target(ev(M, "common", "Global.GoBack").now[0]), HOME);
console.log("replace_swaps_top");

M = mk();
assert.deepStrictEqual(M.event({ uiaId: "x", eventId: "Nope" }), { now: [], later: [] });
console.log("unknown_event_no_frames");

M = mk(); ev(M, "system", "SelectSettings"); ev(M, "common", "Global.IntentSettingsTab", JSON.stringify(tab));
assert.strictEqual(M.top(), "syssettings/ClockTab");
console.log("payload_string_params");

M = mk(); M.show("fmradio/NowPlaying");
assert.strictEqual(target(M.initGui().now[0]), "fmradio/NowPlaying");
assert.strictEqual(target(model.create({}, rules, {}).initGui().now[0]), HOME);
console.log("initgui_shows_top");

M = mk(); r = M.jump("fmradio/NowPlaying");
assert.strictEqual(target(r.now[0]), "fmradio/NowPlaying");
assert.strictEqual(target(ev(M, "common", "Global.GoBack").now[0]), HOME);
console.log("jump_goes_like_a_push");

// app module: handler state change, go override, ctx frames, dbapi/appsdk
var app = {
  ctx: { Main: function (s) { return [{ msgType: "msg", msgId: "N", params: { n: s.n } }]; } },
  events: { Bump: function (s) { s.n++; return { frames: [{ msgType: "msg", msgId: "B" }], go: "fm/Main" }; } },
  dbapi: { "a/m": function (s) { return { n: s.n }; } },
  appsdk: { "svc/m": function (s, p) { if (!p) throw new Error("bad"); return { n: s.n }; } }
};
var st = { n: 1 };
M = model.create(st, [{ on: "fm/Bump", go: "system/Applications" }, { after: "Bump", send: [{ msgType: "msg", msgId: "A" }] },
  { after: "ctx:fm/Main", send: [{ msgType: "msg", msgId: "R" }] }], { fm: app });
r = M.event({ uiaId: "fm", eventId: "Bump" });
assert.strictEqual(st.n, 2);
assert.strictEqual(r.now[0].msgId, "B");
assert.strictEqual(target(r.now[1]), "fm/Main");
assert.strictEqual(r.now[r.now.length - 1].msgId, "A");
assert.deepStrictEqual(r.later.map(function (f) { return f.msgId; }), ["R", "N"]);
assert.deepStrictEqual(M.dbapi({ api: "a", methodName: "m" }), { n: 2 });
assert.strictEqual(M.dbapi({ api: "a", methodName: "zz" }), null);
assert.deepStrictEqual(M.appsdk({ serviceName: "svc", methodName: "m", params: {} }), { msgType: "methodResponse", params: { n: 2 } });
assert.strictEqual(M.appsdk({ serviceName: "svc", methodName: "m" }).msgType, "methodErrorResponse");
assert.strictEqual(M.appsdk({ serviceName: "svc", methodName: "zz" }), null);
console.log("app_module_hooks");

M = model.create({}, [{ on: "fm/Boom", go: "system/Applications" }], { fm: { events: { Boom: function () { throw new Error("x"); } } } });
M.show(HOME);
r = M.event({ uiaId: "fm", eventId: "Boom" });
assert.strictEqual(target(r.now[0]), "system/Applications");   // handler failure: no frames, route still applies
console.log("handler_throw_is_contained");

M = mk(); ev(M, "system", "SelectApplications");   // a reconnect reuses M: initGui shows the pushed top, not Home
assert.strictEqual(target(M.initGui().now[0]), "system/Applications");
console.log("initgui_after_push_shows_top");

// real fixtures + system app module
var fs = require("fs"), path = require("path");
function fix(f) { return JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", f), "utf8")); }
function real() {
  var Mr = model.create(fix("state.json"), fix("routes.json").concat(fix("settings.json"), fix("nav.json")), { system: require("./apps/system") });
  Mr.show(HOME); return Mr;
}
function ids(frames) { return frames.map(function (f) { return f.msgId + ":" + JSON.stringify(f.params.payload); }).join("|"); }

M = real();
var later = M.show("system/Entertainment").later, txt = ids(later);
assert.ok(/StatusMenu:.*"appName":"fmradio"/.test(txt) && /StatusMenu:.*"appName":"amradio"/.test(txt) && /StatusMenuUSBAudio:.*"usbAB":"USB_A"/.test(txt));
console.log("entertainment_enables_fm_am_usb");

later = M.show("system/Applications").later;
assert.strictEqual(later[0].msgId, "VehicleConfigData");
assert.strictEqual(later[0].params.payload.evData, fix("state.json").vehicle.evData);
assert.ok(/"appName":"ecoenergy"/.test(ids(later)));
console.log("applications_full_list");

M = real();
assert.strictEqual(target(ev(M, "system", "SelectEntertainment").now[0]), "fmradio/NowPlaying");
ev(M, "common", "Global.IntentHome"); ev(M, "system", "SelectUSBA"); ev(M, "common", "Global.IntentHome");
assert.strictEqual(target(ev(M, "system", "SelectEntertainment").now[0]), "usbaudio/NowPlaying");
console.log("entertainment_resumes_source");

assert.strictEqual(target(ev(M, "system", "SelectEntertainmentMenu").now[0]), "system/Entertainment");
console.log("entertainment_menu_lists_sources");

M = real(); r = M.jump("netmgmt/NetworkOptionsOffAP");
assert.strictEqual(target(r.now[0]), "syssettings/DevicesTab");
assert.ok(r.later.some(function (f) { return f.msgType === "ctxtChg" && target(f) === "netmgmt/NetworkOptionsOffAP"; }));
assert.strictEqual(M.top(), "netmgmt/NetworkOptionsOffAP");
assert.strictEqual(target(ev(M, "common", "Global.GoBack").now[0]), "syssettings/DevicesTab");
console.log("cold_jump_warms_parent");
console.log("ok");
