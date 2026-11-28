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

console.log("ok");
