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
var APPS = require("./loader").loadApps(path.join(__dirname, "apps"));   // the set the stub ships
function real() {
  var Mr = model.create(fix("state.json"), fix("routes.json"), APPS);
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

// radio: FM and AM share handlers
function stat(frames) {
  var f = frames.filter(function (x) { return x.msgId === "RadioTunerStatus"; })[0];
  return f && f.params.payload.radioTunerStatus;
}
function tune(M, uia, dir, n) { return ev(M, uia, dir, { payload: { stepCount: n || 1 } }); }
M = real(); r = M.show("fmradio/NowPlaying");
assert.strictEqual(stat(r.later).freq, 88.1);
assert.strictEqual(stat(r.later).operationMode, "NORMAL_MODE");
console.log("fm_nowplaying_status");

M = real(); r = M.show("fmradio/StationList").later;
assert.ok(r.some(function (f) { return f.msgId === "StationListStatusInfo"; }));
var list = M.dbapi({ api: "radio", methodName: "FmStationList", params: {} });
assert.strictEqual(list.count, 6);
r = ev(M, "fmradio", "SelectStationName", { payload: { FMStationName: "x", FMStationData: { FMFrequency: list.stationList[2].frequency, FMPiCode: 3 } } });
assert.strictEqual(stat(r.now).freq, 94.7);
assert.strictEqual(M.dbapi({ api: "radio", methodName: "FmStationList" }).stationList[2].frequency, 94.7);
console.log("select_station_tunes");

M = real(); M.show("fmradio/NowPlaying");
r = ev(M, "fmradio", "ForcedSeekNextStart");
assert.strictEqual(stat(r.now).freq, 91.5);
for (var i = 0; i < 4; i++) ev(M, "fmradio", "ForcedSeekNextStart");
assert.strictEqual(stat(ev(M, "fmradio", "ForcedSeekNextStart").now).freq, 88.1);   // last -> first
assert.strictEqual(stat(ev(M, "fmradio", "ForcedSeekPreviousStart").now).freq, 105.5);   // first -> last
console.log("seek_wraps");

M = real(); M.show("fmradio/NowPlaying");
assert.strictEqual(stat(tune(M, "fmradio", "TuneUp", 3).now).freq, 88.7);   // NA step 200
M = model.create(Object.assign(fix("state.json"), { fmradio: Object.assign(fix("state.json").fmradio, { freq: 107900 }) }), [], APPS);
assert.strictEqual(stat(tune(M, "fmradio", "TuneUp").now).freq, 87.5);   // max -> min
assert.strictEqual(stat(tune(M, "fmradio", "TuneDown").now).freq, 107.9);   // min -> max
console.log("tune_wraps");

M = real();
assert.strictEqual(stat(M.show("amradio/NowPlaying").later).freq, 1000);
assert.strictEqual(stat(tune(M, "amradio", "TuneUp", 2).now).freq, 1020);
assert.strictEqual(stat(ev(M, "amradio", "ForcedSeekNextStart").now).freq, 1450);
assert.strictEqual(stat(ev(M, "amradio", "ForcedSeekNextStart").now).freq, 630);   // last -> first
M = model.create(Object.assign(fix("state.json"), { amradio: Object.assign(fix("state.json").amradio, { freq: 1710 }) }), [], APPS);
assert.strictEqual(stat(tune(M, "amradio", "TuneUp").now).freq, 530);   // max -> min
assert.strictEqual(M.dbapi({ api: "radio", methodName: "AmStationList" }), null);
console.log("am_same_handlers");

// usb audio: fixture track list over AppSDK, play, pause, next/previous
function usb(extra) {
  var st = fix("state.json"); Object.assign(st.usbaudio, extra || {});
  var Mu = model.create(st, fix("routes.json"), APPS); ev(Mu, "system", "SelectUSBA");
  return { M: Mu, s: st };
}
function browse(M, offset, count) {
  return M.appsdk({ serviceName: "usbms", methodName: "BrowseContext", reqId: 1, params: { browseContext: { offset: offset, count: count } } });
}
function msgOf(frames, id) { return frames.filter(function (x) { return x.msgId === id; })[0]; }

var u = usb(); r = browse(u.M, 10, 5);
assert.strictEqual(r.msgType, "methodResponse");
assert.strictEqual(r.params.browseContextReply.itemList.length, 2);
assert.strictEqual(r.params.browseContextReply.totalCount, 12);
assert.strictEqual(r.params.browseContextReply.itemList[0].itemName, u.s.usbaudio.tracks[10].title);
assert.strictEqual(u.M.appsdk({ serviceName: "usbms", methodName: "GetAlphabet", reqId: 2, params: {} }).msgType, "methodResponse");
console.log("browse_songs_slice");

u = usb(); r = ev(u.M, "usbaudio", "PlaySongIndex", { payload: { filter: {}, objectId: 3 } });
assert.strictEqual(u.s.usbaudio.playing, 3);
assert.strictEqual(msgOf(r.now, "ObjectInfo").params.payload.title, u.s.usbaudio.tracks[3].title);
assert.ok(msgOf(r.now, "NowPlayingData") && msgOf(r.now, "PlaybackStatus"));
assert.strictEqual(u.M.top(), "usbaudio/NowPlaying");
console.log("play_song_index");

u = usb({ playing: 11 }); r = ev(u.M, "common", "Global.Next");
assert.strictEqual(u.s.usbaudio.playing, 0);
assert.strictEqual(msgOf(r.now, "ObjectInfo").params.payload.title, u.s.usbaudio.tracks[0].title);
ev(u.M, "common", "Global.Previous");
assert.strictEqual(u.s.usbaudio.playing, 11);
console.log("next_wraps");

u = usb(); r = ev(u.M, "common", "Global.Pause");
assert.strictEqual(u.s.usbaudio.state, "Paused");
assert.strictEqual(msgOf(r.now, "PlayerState").params.payload.playerState, "PAUSE");
r = ev(u.M, "common", "Global.Resume");
assert.strictEqual(u.s.usbaudio.state, "Playing");
assert.strictEqual(msgOf(r.now, "PlayerState").params.payload.playerState, "PLAY");
console.log("pause_sets_state");

M = real(); r = ev(M, "common", "Global.Next");
assert.strictEqual(r.now.length, 0);
console.log("transport_only_on_usb");

u = usb(); r = ev(u.M, "usbaudio", "BrowseSongs");
assert.strictEqual(r.now[0].params.payload.path, "AllSongs");
assert.strictEqual(target(r.now[0]), "usbaudio/Songs");
assert.strictEqual(target(ev(u.M, "usbaudio", "SelectRootFolder").now[0]), "usbaudio/USBAudio");
r = u.M.show("usbaudio/NowPlaying").later;
assert.ok(msgOf(r, "DeviceSelected") && msgOf(r, "NowPlayingData") && msgOf(r, "ObjectInfo"));
console.log("usb_screens");

// ids match lower case: the stock GUI sends "Common" and "common"
u = usb(); ev(u.M, "Common", "Global.Pause");
assert.strictEqual(u.s.usbaudio.state, "Paused");
M = mk(); ev(M, "system", "SelectApplications");
assert.strictEqual(target(ev(M, "Common", "Global.GoBack").now[0]), HOME);
console.log("uia_id_case_insensitive");

u = usb(); r = ev(u.M, "usbaudio", "PlaySongIndex", { payload: { objectId: 99 } });
ev(u.M, "usbaudio", "PlaySongIndex", { payload: {} });
assert.strictEqual(u.s.usbaudio.playing, 0);
assert.strictEqual(r.now.length, 0);
assert.strictEqual(msgOf(ev(u.M, "common", "Global.Next").now, "ObjectInfo").params.payload.title, u.s.usbaudio.tracks[1].title);
assert.strictEqual(browse(u.M, -5, 2).params.browseContextReply.itemList[0].itemId, 0);
assert.strictEqual(u.M.appsdk({ serviceName: "usbms", methodName: "BrowseContext", reqId: 1, params: {} }).params.browseContextReply.itemList.length, 0);
u = usb({ tracks: [] }); assert.strictEqual(ev(u.M, "common", "Global.Next").now.length, 0);
console.log("usb_bad_input_keeps_state");

u = usb(); assert.ok(!msgOf(u.M.show("usbaudio/Songs").later, "TimedSbn_ConnectionStatus"));   // sent when the screen first showed
assert.ok(msgOf(u.M.initGui().later, "TimedSbn_ConnectionStatus"));   // the GUI page was reloaded
assert.ok(!msgOf(u.M.show("usbaudio/Songs").later, "TimedSbn_ConnectionStatus"));
console.log("connection_notice_per_gui_page");
// settings: every tab, group frames, fictitious changes echoed
function payloadOfMsg(frames, id) { var f = msgOf(frames, id); return f && f.params.payload; }
function change(M, id, payload) { return ev(M, "syssettings", id, { payload: payload }); }

M = real(); r = M.show("syssettings/DisplayTab").later;
assert.deepStrictEqual(r.map(function (f) { return f.msgId; }), ["DayNightMode", "Brightness", "Contrast"]);
console.log("tab_sends_group");

M = real();
r = change(M, "SetTimeFormat", { formatTime: "hrs12" });
assert.strictEqual(payloadOfMsg(r.now, "TimeFormat").timeFormat, "hrs12");
assert.strictEqual(payloadOfMsg(M.show("syssettings/ClockTab").later, "TimeFormat").timeFormat, "hrs12");
console.log("toggle_echoes");

M = real();
assert.strictEqual(payloadOfMsg(change(M, "SetBrightness", { brightnessValue: 0 }).now, "Brightness").brightnessSetting, 0);
assert.strictEqual(payloadOfMsg(M.show("syssettings/DisplayTab").later, "Brightness").brightnessSetting, 0);
assert.strictEqual(payloadOfMsg(change(M, "SetContrast", { ContrastValue: 3 }).now, "Contrast").ContrastSetting, 3);
assert.strictEqual(payloadOfMsg(change(M, "SetAndroidAuto", { enable: "Off" }).now, "AndroidAutoSettings").enable, "Off");
assert.strictEqual(change(M, "SetBrightness", {}).now.length, 0);   // a change without its field stores nothing
console.log("slider_echoes");

M = real(); r = ev(M, "system", "SelectSettings");
var ix = r.now.map(function (f) { return f.msgType === "ctxtChg" ? "ctxtChg" : f.msgId; });
assert.ok(ix.indexOf("AndroidAutoAvailable") > ix.indexOf("ctxtChg"));
assert.ok(ix.indexOf("AppleCarPlaySettings") > -1 && !r.later.some(function (f) { return f.msgId === "AndroidAutoAvailable"; }));
assert.strictEqual(M.show("syssettings/DevicesTab").later.length, 0);
console.log("devices_sent_on_settings_select");

// the simulator shows every variant: all tabs are routed and the gated tab and items are present
var TABS = { HUD: "vehsettings/HUDTab", Display: "syssettings/DisplayTab", Safety: "vehsettings/SafetyTab", Sound: "audiosettings/SoundTab",
  Clock: "syssettings/ClockTab", Vehicle: "vehsettings/VehicleSettingsTab", Devices: "syssettings/DevicesTab", System: "syssettings/SystemTab" };
M = real();
Object.keys(TABS).forEach(function (n) {
  assert.strictEqual(target(ev(M, "common", "Global.IntentSettingsTab", { payload: { settingsTab: n } }).now[0]), TABS[n]);
});
assert.strictEqual(payloadOfMsg(ev(real(), "system", "SelectSettings").now, "Hud_Installed").evData, 1);
r = M.show("syssettings/SystemTab").later;
assert.ok(payloadOfMsg(r, "Get_VR_Example") && payloadOfMsg(r, "TemperatureUnit_Installed").evData === 1 && payloadOfMsg(r, "DistanceUnit_Installed").evData === 1);
// Safety, Vehicle and Sound: every gate that shows a row is set, and the exclusive variants take the richer side
r = ev(real(), "system", "SelectSettings").now;
["IgnitionStatus", "CanStatus", "VoltageStatus", "Safety_Installed", "SBS_Installed", "AutoDoorLockAT6_Installed", "SpeedAlarm_Installed"].forEach(function (id) {
  assert.strictEqual(payloadOfMsg(r, id).evData, 1, id);
});
assert.strictEqual(payloadOfMsg(r, "TSRMode").evData, "TSR_New");
assert.strictEqual(payloadOfMsg(r, "TSRStatus").evData, "TSR_Enabled");   // without it the speed limit row is disabled
assert.strictEqual(payloadOfMsg(r, "SCBS_Installed").evData, 2);
assert.strictEqual(payloadOfMsg(r, "AutoDoorLockAT_Installed").evData, 0);
assert.strictEqual(payloadOfMsg(r, "BoseAvailable").status, 1);
console.log("all_tabs_and_gated_items_present");

// every change event stores a valid sample and echoes it; bad values change nothing and echo nothing
var SYS = require("./apps/syssettings");
var SAMPLES = { SetDayNightAuto: "Night", SetBrightness: 2, SetContrast: -3, SetToolTips: "Off", Set_VR_Example: "Off",
  SetUnitsTemperature: "Fahrenheit", SetUnitsDistance: "Miles", SetGpsSync: "On", SetTimeFormat: "hrs12",
  SetDaylightSavingTime: "On", SetTimeZone: 12, SetAndroidAuto: "Off", SetAppleCarPlay: "On" };
var BAD = ["x", 99, null, {}, [], true, 1.5, -6, 101, "Auto|Day", "on"];
assert.deepStrictEqual(Object.keys(SYS.changes).sort(), Object.keys(SAMPLES).sort());
Object.keys(SYS.changes).forEach(function (id) {
  var c = SYS.changes[id], st = fix("state.json"), pl = {};
  M = model.create(st, fix("routes.json"), APPS); M.show(HOME);
  pl[c[1]] = SAMPLES[id];
  assert.strictEqual(payloadOfMsg(change(M, id, pl).now, c[0])[c[2]], SAMPLES[id], id);
  assert.strictEqual(st.syssettings[c[0]][c[2]], SAMPLES[id], id);
  BAD.forEach(function (b) {
    var before = JSON.stringify(st.syssettings), bp = {};
    bp[c[1]] = b;
    if (c[3](b)) return;   // a few values are valid for some events (e.g. 99 is not, 1.5 never)
    assert.strictEqual(change(M, id, bp).now.length, 0, id + " " + JSON.stringify(b));
    assert.strictEqual(JSON.stringify(st.syssettings), before, id);
  });
});
console.log("all_changes_echo_and_reject_bad_values");

// a missing or non-object payload is ignored and the handler does not throw
var st6 = fix("state.json"), before6 = JSON.stringify(st6.syssettings);
[null, undefined, "x", 7, []].forEach(function (p) {
  assert.deepStrictEqual(SYS.events.SetBrightness(st6, p), {});
});
M = model.create(st6, fix("routes.json"), APPS); M.show(HOME);
var logged = [], log6 = console.log; console.log = function (m) { logged.push(m); };
["{bad", "7", "null"].forEach(function (p) { assert.strictEqual(M.event({ msgType: "event", uiaId: "syssettings", eventId: "SetBrightness", params: p }).now.length, 0); });
console.log = log6;
assert.strictEqual(logged.length, 0);
assert.strictEqual(JSON.stringify(st6.syssettings), before6);
console.log("null_payload_ignored");
// a restart reconnects the GUI to the same model: the shown screen and the state survive
var stR = fix("state.json");
M = model.create(stR, fix("routes.json"), APPS); M.show(HOME);
ev(M, "system", "SelectEntertainment"); stR.fmradio.freq = 94700;
assert.strictEqual(target(M.initGui().now[0]), "fmradio/NowPlaying");
assert.strictEqual(M.top(), "fmradio/NowPlaying");
assert.strictEqual(stR.fmradio.freq, 94700);
console.log("restart_keeps_screen");

// a GUI page that reconnects onto a Settings screen gets the preload msgs again: they build the Devices rows and the tab bar
M = real(); M.show("syssettings/DevicesTab");
var ids1 = M.connect().now.map(function (f) { return f.msgId; });
["Hud_Installed", "AndroidAutoAvailable", "AppleCarPlayAvailable", "TimeZone"].forEach(function (id) { assert.ok(ids1.indexOf(id) >= 0, id); });
console.log("connect_replays_settings_preload");

// loader: app files that share a uiaId merge, a duplicate key throws, transport goes to the active source
var os = require("os"), loader = require("./loader");
function appsDir(files) {
  var d = fs.mkdtempSync(path.join(os.tmpdir(), "mmui-apps-"));
  Object.keys(files).forEach(function (n) { fs.writeFileSync(path.join(d, n), "module.exports = " + files[n] + ";"); });
  return d;
}
function tr(src, tag) { var t = {}; t[src] = { "Global.Play": "function (s) { s.played = '" + tag + "'; return {}; }" }; return t; }
function mod(o) { return "{ " + Object.keys(o).map(function (k) { return k + ": " + o[k]; }).join(", ") + " }"; }
var merged = loader.loadApps(appsDir({
  "a.js": "{ apps: { common: { events: { A: function () { return {}; } } } } }",
  "b.js": "{ apps: { common: { events: { B: function () { return {}; } } } } }"
}));
assert.deepStrictEqual(Object.keys(merged.common.events).sort(), ["A", "B"]);
assert.throws(function () {
  loader.loadApps(appsDir({ "a.js": "{ apps: { common: { events: { A: function () {} } } } }", "b.js": "{ apps: { common: { events: { A: function () {} } } } }" }));
}, /common.events.A is already defined/);
var two = loader.loadApps(appsDir({
  "bt.js": mod({ transport: "{ BT: { 'Global.Play': function (s) { s.played = 'bt'; return {}; } } }" }),
  "usb.js": mod({ transport: "{ USB_A: { 'Global.Play': function (s) { s.played = 'usb'; return {}; } } }" })
}));
var st2 = { system: { activeSource: "USB_A" } };
two.common.events["Global.Play"](st2); assert.strictEqual(st2.played, "usb");
st2.system.activeSource = "BT"; two.common.events["Global.Play"](st2); assert.strictEqual(st2.played, "bt");
st2.system.activeSource = "FMRadio"; st2.played = null;
assert.deepStrictEqual(two.common.events["Global.Play"](st2), {}); assert.strictEqual(st2.played, null);
assert.throws(function () {
  loader.loadApps(appsDir({ "a.js": mod({ transport: "{ USB_A: { 'Global.Play': function () {} } }" }), "b.js": mod({ transport: "{ USB_A: { 'Global.Play': function () {} } }" }) }));
}, /is already defined/);
console.log("loader_merges_and_rejects_duplicates");

// radio presets: a frequency outside the band or off the step grid is ignored
function fav(M, f) { return ev(M, "fmradio", "SelectFavoritesStation", { payload: { radioData: { frequency: f } } }); }
var stF = fix("state.json");
M = model.create(stF, fix("routes.json"), APPS); M.show("fmradio/NowPlaying");
assert.strictEqual(stat(fav(M, 101.9).now).freq, 101.9);
[120, 80, 88.2, 88.15, "x", null, {}, NaN].forEach(function (b) {
  assert.strictEqual(stat(fav(M, b).now).freq, 101.9, JSON.stringify(b));
  assert.strictEqual(stF.fmradio.freq, 101900);
});
assert.strictEqual(stat(ev(M, "fmradio", "SelectFavoritesStation", {}).now).freq, 101.9);
M = model.create(stF, fix("routes.json"), APPS);
assert.strictEqual(stat(ev(M, "amradio", "SelectFavoritesStation", { payload: { radioData: { frequency: 1005 } } }).now).freq, 1000);
assert.strictEqual(stat(ev(M, "amradio", "SelectFavoritesStation", { payload: { radioData: { frequency: 1010 } } }).now).freq, 1010);
console.log("favorite_station_validated");

// a throwing dbapi or after handler is contained like an event handler
var logged2 = [], log2 = console.log; console.log = function (m) { logged2.push(m); };
M = model.create({}, [], { x: { dbapi: { "a/m": function () { throw new Error("d"); } }, after: { Go: function () { throw new Error("f"); } } } });
assert.strictEqual(M.dbapi({ api: "a", methodName: "m" }), null);
assert.deepStrictEqual(M.event({ uiaId: "y", eventId: "Go" }), { now: [], later: [] });
console.log = log2;
assert.strictEqual(logged2.length, 2);
console.log("dbapi_and_after_throws_are_contained");

// ---- wave A: Safety, Vehicle and Sound tabs, and the network screens ----
var VEH = require("./apps/vehsettings"), AUD = require("./apps/audiosettings");
function sendTo(M, uia, id, payload) { return ev(M, uia, id, { payload: payload }); }
function fids(frames) { return frames.map(function (f) { return f.msgId; }); }
function fresh() { var st = fix("state.json"), Mx = model.create(st, fix("routes.json"), APPS); Mx.show(HOME); return { st: st, M: Mx }; }
var BAD2 = ["x", 99, null, {}, [], true, false, 1.5, -100, "on", "", "SBS_On|SBS_Off"];

// a function payload gets the state when the screen is shown
M = model.create({ n: 7 }, [], { fm: { payload: { Main: function (s) { return { n: s.n }; } } } });
assert.strictEqual(M.show("fm/Main").now[0].params.payload.n, 7);
console.log("screen_payload_may_depend_on_state");
// a throwing payload function is contained: the screen still shows, without a payload
var logP = [], logP0 = console.log; console.log = function (m) { logP.push(m); };
M = model.create({}, [], { fm: { payload: { Main: function () { throw new Error("p"); } } } });
r = M.show("fm/Main");
console.log = logP0;
assert.strictEqual(target(r.now[0]), "fm/Main"); assert.strictEqual(r.now[0].params, undefined); assert.strictEqual(logP.length, 1);
console.log("payload_throw_is_contained");

// the first context of each app sends its msg group, and the Settings select sends the cached ones before it
M = real();
r = fids(M.show("vehsettings/SafetyTab").later);
["GetDA", "GetSBS", "GetSLC", "GetFOW"].forEach(function (id) { assert.ok(r.indexOf(id) >= 0, id); });
assert.ok(r.indexOf("GetHBC") < 0);
r = fids(M.show("vehsettings/VehicleSettingsTab").later);
["GetHBC", "GetHeadlightOffTimer", "GetSpeedAlarm", "GetPrevSpeedAlarm"].forEach(function (id) { assert.ok(r.indexOf(id) >= 0, id); });
assert.ok(r.indexOf("GetDA") < 0);
r = fids(M.show("audiosettings/SoundTab").later);
["BassSetting", "TrebleSetting", "FaderSetting", "BalanceSetting", "GuidanceVolSetting", "CenterPointSetting", "AudioPilotSetting", "BeepSettings"]
  .forEach(function (id) { assert.ok(r.indexOf(id) >= 0, id); });
console.log("wave_a_first_context_sends_group");

function preloaded(frames) {
  var i = fids(frames);
  ["IgnitionStatus", "CanStatus", "VoltageStatus", "TSRMode"].forEach(function (id) { assert.ok(i.indexOf(id) >= 0 && i.indexOf(id) < i.indexOf("Safety_Installed"), id); });
  VEH.groups.installed.forEach(function (id) { assert.ok(i.indexOf(id) >= 0, id); });
  assert.ok(i.indexOf("NewBSM_Support") < i.indexOf("BSM_Installed"));
  assert.ok(i.indexOf("BoseAvailable") >= 0 && i.indexOf("BassSetting") >= 0 && i.indexOf("GetDA") >= 0 && i.indexOf("GetHBC") >= 0);
  assert.strictEqual(i.filter(function (x) { return x === "Hud_Installed"; }).length, 1);   // syssettings sends it; vehsettings must not repeat it
}
preloaded(ev(real(), "system", "SelectSettings").now);
M = real(); M.show("vehsettings/SafetyTab");
preloaded(M.connect().now);
console.log("wave_a_preload_on_select_and_connect");

// every vehsettings change: each valid value is stored and echoed, shows again on re-entry; others change nothing
var STV = fix("state.json");
assert.deepStrictEqual(Object.keys(VEH.changes).sort().filter(function (id) { return !VEH.events[id]; }), []);
Object.keys(VEH.changes).forEach(function (id) {
  var c = VEH.changes[id], f = fresh(), tab = VEH.groups.safety.indexOf(c[0]) >= 0 ? "vehsettings/SafetyTab" : "vehsettings/VehicleSettingsTab", pl;
  assert.ok(VEH.vocab[c[0]].length >= 2, id);
  VEH.vocab[c[0]].forEach(function (v) {
    pl = {}; pl[c[1]] = v;
    assert.strictEqual(payloadOfMsg(sendTo(f.M, "vehsettings", id, pl).now, c[0])[c[2]], v, id + " " + v);
    assert.strictEqual(f.st.vehsettings[c[0]][c[2]], v, id);
    assert.strictEqual(payloadOfMsg(f.M.show(tab).later, c[0])[c[2]], v, id + " re-enter");
  });
  var before = JSON.stringify(f.st.vehsettings);
  BAD2.concat([undefined]).forEach(function (b) {
    pl = {}; pl[c[1]] = b;
    assert.strictEqual(sendTo(f.M, "vehsettings", id, pl).now.length, 0, id + " " + JSON.stringify(b));
  });
  assert.strictEqual(sendTo(f.M, "vehsettings", id, {}).now.length, 0, id + " missing field");
  assert.strictEqual(sendTo(f.M, "vehsettings", id, { other: VEH.vocab[c[0]][0] }).now.length, 0, id + " wrong field");
  assert.strictEqual(JSON.stringify(f.st.vehsettings), before, id);
});
// a value of another list is not valid here; the parking sensor uses its own field
M = fresh().M;
assert.strictEqual(sendTo(M, "vehsettings", "SetDA", { evData: "SBS_On" }).now.length, 0);
assert.strictEqual(sendTo(M, "vehsettings", "SetHeadlightOffTimer", { evData: "CHL_30_SEC" }).now.length, 0);
assert.strictEqual(sendTo(M, "vehsettings", "SetParkingSensor", { evData: "Off" }).now.length, 0);
assert.strictEqual(payloadOfMsg(sendTo(M, "vehsettings", "SetParkingSensor", { parkingSensorSetting: "Off" }).now, "GetParkingSensor").parkingSensorSetting, "Off");
assert.strictEqual(payloadOfMsg(sendTo(M, "vehsettings", "SetHeadlightOffTimer", { evData: "HOT_30_Sec" }).now, "GetHeadlightOffTimer").evData, "HOT_30_Sec");
assert.strictEqual(payloadOfMsg(sendTo(M, "vehsettings", "SetLASSoundVol", { evData: "LDWS_Vol_Low" }).now, "GetLDWSBuzzerVolume").evData, "LDWS_Vol_Low");
["SetVehicleNothing", "SetDA2"].forEach(function (id) { assert.strictEqual(sendTo(M, "vehsettings", id, { evData: "DA_On" }).now.length, 0); });
[null, undefined, "x", 7, []].forEach(function (p) { assert.deepStrictEqual(VEH.events.SetDA(STV, p), {}); });
console.log("vehsettings_changes_echo_and_reject_bad_values");

// speed alarm: range edges, off keeps the last speed, on restores it, the slider is dead while off
var f = fresh(); M = f.M;
function speed(v) { return sendTo(M, "vehsettings", "SetSpeedAlarm", { evData: v }); }
function sa() { return f.st.vehsettings.GetSpeedAlarm.evData; }
[20, 250].forEach(function (v) { assert.strictEqual(payloadOfMsg(speed(v).now, "GetSpeedAlarm").evData, v); });
[19, 251, 1, 0, 1.5, "120", null, {}, NaN].forEach(function (v) { assert.strictEqual(speed(v).now.length, 0, String(v)); assert.strictEqual(sa(), 250); });
assert.strictEqual(payloadOfMsg(speed(120).now, "GetPrevSpeedAlarm").evData, 120);
r = sendTo(M, "vehsettings", "SetSpeedAlarmOnOff", { evData: "SpeedAlarm_Off" }).now;
assert.strictEqual(payloadOfMsg(r, "GetSpeedAlarm").evData, 1);
assert.strictEqual(payloadOfMsg(r, "GetPrevSpeedAlarm").evData, 120);
assert.strictEqual(speed(90).now.length, 0); assert.strictEqual(sa(), 1);
["x", "SpeedAlarm_on", null, 1, {}].forEach(function (v) { assert.strictEqual(sendTo(M, "vehsettings", "SetSpeedAlarmOnOff", { evData: v }).now.length, 0); });
assert.strictEqual(sa(), 1);
assert.strictEqual(payloadOfMsg(sendTo(M, "vehsettings", "SetSpeedAlarmOnOff", { evData: "SpeedAlarm_On" }).now, "GetSpeedAlarm").evData, 120);
assert.strictEqual(payloadOfMsg(M.show("vehsettings/SpeedAlarm").later, "GetSpeedAlarm").evData, 120);
console.log("speed_alarm_edges_and_off_on");

// navigation: the tab rows open their screens and Back returns to the tab
M = real(); ev(M, "system", "SelectSettings"); sendTo(M, "common", "Global.IntentSettingsTab", { settingsTab: "Safety" });
var NAV = { SelectDRSS: "DRSS", GoSBS: "SBS", GoFOW: "FOW", SelectBSMSystem: "BSMSystem", GoLAS: "LAS", GoMRCC: "MRCC", SelectLaneDepartureWarning: "LDWS" };
Object.keys(NAV).forEach(function (id) {
  assert.strictEqual(target(ev(M, "vehsettings", id).now[0]), "vehsettings/" + NAV[id], id);
  assert.strictEqual(target(ev(M, "common", "Global.GoBack").now[0]), "vehsettings/SafetyTab", id);
});
sendTo(M, "common", "Global.IntentSettingsTab", { settingsTab: "Vehicle" });
assert.strictEqual(target(ev(M, "vehsettings", "GoDoorLock").now[0]), "vehsettings/DoorLock");
assert.strictEqual(target(ev(M, "vehsettings", "GoLighting").now[0]), "vehsettings/Lighting");
assert.strictEqual(target(ev(M, "vehsettings", "SelectSpeedAlarm").now[0]), "vehsettings/SpeedAlarm");
// the speed limit row follows the HudType msg: a HUD type opens the HUD screen, any other value the plain one
["WHUD_color", "CHUD_color", "CHUD_mono", "none"].forEach(function (type) {
  var fs2 = fresh(); fs2.st.vehsettings.HudType = { evData: type }; fs2.M.show("vehsettings/SafetyTab");
  assert.strictEqual(target(ev(fs2.M, "vehsettings", "SelectSpeedLimitInfo").now[0]), "vehsettings/" + (type === "none" ? "SLI" : "SLI_WHUD"), type);
  assert.strictEqual(target(ev(fs2.M, "common", "Global.GoBack").now[0]), "vehsettings/SafetyTab");
});
assert.strictEqual(payloadOfMsg(ev(real(), "system", "SelectSettings").now, "HudType").evData, "WHUD_color");
console.log("vehsettings_rows_open_their_screens");

// audiosettings: stored, echoed, edges and bad values
var EDGE = { SetAudioBass: [-6, 6], SetAudioTreble: [-6, 6], SetAudioFader: [-8, 8], SetAudioBalance: [-8, 8], SetAudioAutoVolume: [0, 7], SetAudioGuidanceVol: [0, 63] };
assert.deepStrictEqual(Object.keys(AUD.changes).sort(), Object.keys(EDGE).concat(["SetAudioCenterpoint", "SetAudioAudioPilot", "SetBeepOnOff"]).sort());
Object.keys(AUD.changes).forEach(function (id) {
  var c = AUD.changes[id], f2 = fresh(), pl, ok = EDGE[id] ? EDGE[id].concat([EDGE[id][0] + 1]) : [true, false];
  ok.forEach(function (v) {
    pl = {}; pl[c[1]] = v;
    assert.strictEqual(payloadOfMsg(sendTo(f2.M, "audiosettings", id, pl).now, c[0])[c[2]], v, id + " " + v);
    assert.strictEqual(f2.st.audiosettings[c[0]][c[2]], v, id);
    assert.strictEqual(payloadOfMsg(f2.M.show("audiosettings/SoundTab").later, c[0])[c[2]], v, id + " re-enter");
  });
  var before = JSON.stringify(f2.st.audiosettings), bad = EDGE[id] ? [EDGE[id][0] - 1, EDGE[id][1] + 1, 1.5, "1", true, null, {}, [], NaN] : [1, 0, "true", null, {}, [], "x"];
  bad.concat([undefined]).forEach(function (b) {
    pl = {}; pl[c[1]] = b;
    assert.strictEqual(sendTo(f2.M, "audiosettings", id, pl).now.length, 0, id + " " + JSON.stringify(b));
  });
  assert.strictEqual(sendTo(f2.M, "audiosettings", id, {}).now.length, 0, id + " missing field");
  assert.strictEqual(JSON.stringify(f2.st.audiosettings), before, id);
});
[null, undefined, "x", 7, []].forEach(function (p) { assert.deepStrictEqual(AUD.events.SetAudioBass(fix("state.json"), p), {}); });
console.log("audiosettings_changes_edges_and_bad_values");

// netmgmt is reached from the Devices tab (its parent screen); the lists arrive after the screen is up
function net() { var f3 = fresh(); f3.M.show("syssettings/DevicesTab"); return f3; }
var NET = net(); M = NET.M;
r = ev(M, "syssettings", "SelectNetworkManagement");
assert.strictEqual(target(r.now[0]), "netmgmt/NetworkOptionsOffAP");
assert.ok(fids(r.now).indexOf("ScannedNetworksList") < 0 && fids(r.later).indexOf("ScannedNetworksList") >= 0 && fids(r.later).indexOf("WifiMode") >= 0);
assert.ok(!r.now.concat(r.later).some(function (f) { return /List2Ctrl/.test(JSON.stringify(f)); }));   // ruling R3: the parent loads the list control
var scanned = payloadOfMsg(r.later, "ScannedNetworksList");
assert.ok(scanned.list.length === scanned.size && scanned.size >= 3);
assert.ok(scanned.list.some(function (n) { return n.connectionState === 1; }));
assert.ok(fids(M.show("netmgmt/OtherNetwork").later).indexOf("HiddenNetworkInfo") >= 0);
assert.ok(payloadOfMsg(M.show("netmgmt/DeleteNetwork").later, "RememberedNetworksList").list.length >= 1);
console.log("netmgmt_reached_from_devices_with_lists_after_screen");

// the mode: valid values are stored and echoed and the screen follows; others change nothing and go nowhere
NET = net(); M = NET.M; ev(M, "syssettings", "SelectNetworkManagement");
function wmode(v) { return sendTo(M, "netmgmt", "SelectWifiMode", { wifiMode: v }); }
r = wmode(1);
assert.strictEqual(payloadOfMsg(r.now, "WifiMode").mode, 1);
assert.strictEqual(M.top(), "netmgmt/NetworkOptionsStation");
assert.strictEqual(payloadOfMsg(M.show("netmgmt/NetworkOptionsStation").later, "WifiMode").mode, 1);
assert.strictEqual(target(ev(M, "common", "Global.GoBack").now[0]), "syssettings/DevicesTab");   // the mode swaps the top screen
ev(M, "syssettings", "SelectNetworkManagement");
[0, 2].forEach(function (v) { assert.strictEqual(payloadOfMsg(wmode(v).now, "WifiMode").mode, v); assert.strictEqual(M.top(), "netmgmt/NetworkOptionsOffAP"); });
var keep = JSON.stringify(NET.st.netmgmt);
[3, -1, "1", null, {}, [], 1.5, true, undefined].forEach(function (v) {
  assert.strictEqual(wmode(v).now.length, 0, String(v));
  assert.strictEqual(M.top(), "netmgmt/NetworkOptionsOffAP");
});
assert.strictEqual(sendTo(M, "netmgmt", "SelectWifiMode", {}).now.length, 0);
assert.strictEqual(JSON.stringify(NET.st.netmgmt), keep);
assert.strictEqual(payloadOfMsg(sendTo(M, "netmgmt", "SetWifiConnection", { offOn: 1 }).now, "WifiMode").mode, 1);
assert.strictEqual(payloadOfMsg(sendTo(M, "netmgmt", "SetWifiConnection", { offOn: 0 }).now, "WifiStatus").onOffState, 0);
[2, -1, "1", null, {}].forEach(function (v) { assert.strictEqual(sendTo(M, "netmgmt", "SetWifiConnection", { offOn: v }).now.length, 0); });
console.log("netmgmt_mode_edges_and_screen_follows");

// choosing a network opens Connect or Disconnect with its name; remembered networks open the delete confirmation
NET = net(); M = NET.M; ev(M, "syssettings", "SelectNetworkManagement");
var list = NET.st.netmgmt.ScannedNetworksList.list, on = list.filter(function (n) { return n.connectionState === 1; })[0], off = list.filter(function (n) { return n.connectionState !== 1; })[0];
function pick(n) { return sendTo(M, "netmgmt", "SelectNetwork", { wifiNetwork: { ssid: n.name, bssid: n.bssid, netId: n.id, connState: n.connectionState, secType: n.securityType, stateFlags: n.stateFlags } }); }
r = pick(off);
assert.strictEqual(target(r.now[0]), "netmgmt/Connect"); assert.strictEqual(r.now[0].params.payload.networkName, off.name);
ev(M, "common", "Global.GoBack");
r = pick(on);
assert.strictEqual(target(r.now[0]), "netmgmt/Disconnect"); assert.strictEqual(r.now[0].params.payload.networkName, on.name);
ev(M, "common", "Global.GoBack");
keep = JSON.stringify(NET.st.netmgmt);
[null, {}, { wifiNetwork: null }, { wifiNetwork: {} }, { wifiNetwork: { ssid: 5 } }, { wifiNetwork: { ssid: "" } }, "x"].forEach(function (p) {
  assert.strictEqual(sendTo(M, "netmgmt", "SelectNetwork", p).now.length, 0, JSON.stringify(p));
  assert.strictEqual(M.top(), "netmgmt/NetworkOptionsOffAP");
});
assert.strictEqual(JSON.stringify(NET.st.netmgmt), keep);
var rem = NET.st.netmgmt.RememberedNetworksList.list[0];
r = sendTo(M, "netmgmt", "SelectRememberedNetwork", { netId: rem.id, name: rem.name });
assert.strictEqual(target(r.now[0]), "netmgmt/DeleteConfirmation"); assert.strictEqual(r.now[0].params.payload.networkName, rem.name);
ev(M, "common", "Global.GoBack");
assert.strictEqual(sendTo(M, "netmgmt", "SelectRememberedNetwork", { netId: 1 }).now.length, 0);
// security type: the five stock values are stored and shown again; others are ignored
[0, 2, 4, 8, 12].forEach(function (v) {
  assert.strictEqual(payloadOfMsg(sendTo(M, "netmgmt", "SelectSecurityType", { securityType: v }).now, "HiddenNetworkInfo").securityType, v);
});
assert.strictEqual(payloadOfMsg(M.show("netmgmt/OtherNetwork").later, "HiddenNetworkInfo").securityType, 12);
[1, 3, 13, -1, "8", null, {}].forEach(function (v) { assert.strictEqual(sendTo(M, "netmgmt", "SelectSecurityType", { securityType: v }).now.length, 0); });
assert.strictEqual(M.show("netmgmt/SecurityOptions").now[0].params.payload.currentSecurityType, 12);
console.log("netmgmt_choices_open_screens_with_payload");

console.log("ok");
