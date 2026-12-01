// Model self-test: node preview/stock/selftest.js
var assert = require("assert"), model = require("./model");
// Look frames up by uiaId plus msgId (plu, ef, cpf). Use pl() by msgId alone only where that id belongs to exactly one app:
// the same id from two apps in one burst resolves to whichever module loads first.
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
// frames by app: pl() further down returns the first match of any app
function plu(frames, uia, id) { var f = frames.filter(function (x) { return x.uiaId === uia && x.msgId === id; })[0]; return f && f.params.payload; }
function cpf(frames, id) { return frames.filter(function (f) { return f.uiaId === "carplay" && f.msgId === id; }).map(function (f) { return f.params.payload; }); }
function ef(frames, uia, id) { return frames.filter(function (f) { return f.uiaId === uia && f.msgId === id; }).map(function (f) { return f.params.payload; }); }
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

// a handler result can replace the top screen or unwind the Back stack to an earlier screen
(function () {
  function back(Mx) { var f = ev(Mx, "common", "Global.GoBack").now[0]; return f && target(f); }
  var Mh = model.create({}, [{ on: "common/Global.GoBack", go: "back" }], { fm: { events: {
    Rep: function () { return { go: "x/B", replace: true }; },
    Unw: function () { return { go: "x/A", unwind: "x/A" }; },   // the anchor is spelled out, even as its own target
    Anchor: function () { return { go: "x/Z", unwind: "x/B" }; },
    Push: function () { return { go: "x/C" }; }
  } } });
  Mh.show("x/A"); ev(Mh, "fm", "Push"); ev(Mh, "fm", "Rep");
  assert.strictEqual(Mh.top(), "x/B");                                // replaced C, not pushed on it
  ev(Mh, "fm", "Push"); assert.strictEqual(Mh.top(), "x/C");          // stack: A, B
  assert.strictEqual(target(ev(Mh, "fm", "Unw").now[0]), "x/A");      // unwound to A
  assert.strictEqual(back(Mh), undefined);                            // nothing left under A
  // the screen is not on the stack: the target is pushed like any other
  Mh.show("x/D"); ev(Mh, "fm", "Unw"); assert.strictEqual(Mh.top(), "x/A"); assert.strictEqual(back(Mh), "x/D");
  // a named anchor: back to that screen, the target in its place
  Mh.show("x/A"); ev(Mh, "fm", "Push"); Mh.show("x/B"); ev(Mh, "fm", "Push");   // stack: A, B
  ev(Mh, "fm", "Anchor"); assert.strictEqual(Mh.top(), "x/Z"); assert.strictEqual(back(Mh), "x/A");   // B was replaced by Z
  Mh.show("x/E"); ev(Mh, "fm", "Anchor"); assert.strictEqual(back(Mh), "x/E");   // anchor not on the stack: pushed
})();
console.log("handler_go_replace_and_unwind");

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

// radio control panel: every button of the NA panel does what the stock app sends it for
(function () {
  var M;
  [["fmradio", 91.5, 88.1], ["amradio", 1450, 1000]].forEach(function (b) {
    var a = b[0];
    M = real(); M.show(a + "/NowPlaying");
    assert.strictEqual(stat(ev(M, a, "SelectSeekNext").now).freq, b[1], a);
    assert.strictEqual(stat(ev(M, a, "SelectSeekPrevious").now).freq, b[2], a);
    // scan is a toggle the app shows from ScanStatus; the screen sends it again after a reload
    assert.deepStrictEqual(ef(ev(M, a, "SelectScan").now, a, "ScanStatus"), [{ ScanOn: true }], a);
    assert.deepStrictEqual(ef(M.show(a + "/NowPlaying").later, a, "ScanStatus"), [{ ScanOn: true }], a);
    assert.deepStrictEqual(ef(ev(M, a, "SelectScan").now, a, "ScanStatus"), [{ ScanOn: false }], a);
    // screens the buttons open
    ["AutoMemory", "Tune"].forEach(function (c) {
      M = real(); M.show(a + "/NowPlaying");
      assert.strictEqual(target(ev(M, a, "Select" + c).now[0]), a + "/" + c, a + " " + c);
    });
    M = real(); M.show(a + "/NowPlaying");
    assert.strictEqual(target(ev(M, a, "SelectSettings").now[0]), "audiosettings/SoundTab", a);
    assert.strictEqual(plu(M.show(a + "/Tune").later, a, "RadioTunerStatus").radioTunerStatus.freq, b[2], a);
  });
  M = real(); M.show("fmradio/NowPlaying");
  assert.strictEqual(target(ev(M, "fmradio", "SelectHDChannels").now[0]), "fmradio/HDChannels");

  // the auto memory list is the station list; Update ends at once
  var al = M.dbapi({ api: "radio", methodName: "FmAutoMemoryList", params: {} });
  assert.strictEqual(al.eCode, 0); assert.strictEqual(al.totalCount, 6);
  assert.deepStrictEqual(al.autoMemoryList[2], { stationName: "Coastal Jazz", frequency: 94.7, piCode: 3 });
  al = M.dbapi({ api: "radio", methodName: "AmAutoMemoryList", params: {} });
  assert.deepStrictEqual([al.totalCount, al.autoMemoryList[1]], [4, { stationName: "Farm Report", frequency: 900, piCode: 12 }]);
  ["fmradio", "amradio"].forEach(function (a) {
    assert.deepStrictEqual(ef(ev(M, a, "UpdateAutoMemory").now, a, "AutoMStatusInfo"), [{ AutoMStatus: "AVAILABLE" }], a);
  });
  M = real(); M.show("amradio/NowPlaying");
  assert.strictEqual(stat(ev(M, "amradio", "SelectStationFrequency", { payload: { AMStationData: { AMFrequency: 900 } } }).now).freq, 900);
  assert.strictEqual(stat(ev(M, "amradio", "SelectStationFrequency", { payload: { AMStationData: { AMFrequency: 905 } } }).now).freq, 900);   // off the grid: ignored

  // AM HD is a toggle the app shows from HdStatusInfo
  assert.deepStrictEqual(ef(ev(M, "amradio", "SelectHD").now, "amradio", "HdStatusInfo"), [{ hdStatus: "HD_ON" }]);
  assert.deepStrictEqual(ef(M.show("amradio/NowPlaying").later, "amradio", "HdStatusInfo"), [{ hdStatus: "HD_ON" }]);
  assert.deepStrictEqual(ef(ev(M, "amradio", "SelectHD").now, "amradio", "HdStatusInfo"), [{ hdStatus: "HD_OFF" }]);
})();
console.log("radio_control_panel");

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

// the left button of the browse screens (leftBtnStyle menuUp) goes up one level: Songs to the root menu, the root menu to the source menu
u = usb(); ev(u.M, "usbaudio", "BrowseSongs");
assert.strictEqual(u.M.top(), "usbaudio/Songs");
assert.strictEqual(target(ev(u.M, "common", "Global.MenuUp").now[0]), "usbaudio/USBAudio");
assert.strictEqual(target(ev(u.M, "common", "Global.MenuUp").now[0]), "system/Entertainment");
u = usb(); assert.strictEqual(u.M.top(), "usbaudio/NowPlaying");
assert.strictEqual(ev(u.M, "common", "Global.MenuUp").now.length, 0);   // the now playing screen has no menu up button
assert.strictEqual(u.M.top(), "usbaudio/NowPlaying");
console.log("usb_menu_up");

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
assert.strictEqual(payloadOfMsg(r, "SCBS_Installed").evData, 4);
assert.strictEqual(payloadOfMsg(r, "AutoDoorLockAT_Installed").evData, 0);
assert.strictEqual(payloadOfMsg(r, "BoseAvailable").status, 1);
console.log("all_tabs_and_gated_items_present");

// every change event stores a valid sample and echoes it; bad values change nothing and echo nothing
var SYS = require("./apps/syssettings");
var SAMPLES = { SetDayNightAuto: "Night", SetBrightness: 2, SetContrast: -3, SetToolTips: "Off", Set_VR_Example: "Off",
  SetUnitsTemperature: "Fahrenheit", SetUnitsDistance: "Miles", SetGpsSync: "On", SetTimeFormat: "hrs12",
  SetDaylightSavingTime: "On", SetTimeZone: 12, SetAndroidAuto: "Off", SetAppleCarPlay: "On" };
// the contract, written out here and not read from the table: GUI event -> [state msg, GUI payload field, state payload field]
var MAPPED = { SetDayNightAuto: ["DayNightMode", "displayDayNightAuto", "dayNightSetting"], SetBrightness: ["Brightness", "brightnessValue", "brightnessSetting"],
  SetContrast: ["Contrast", "ContrastValue", "ContrastSetting"], SetToolTips: ["ToolTips", "toolTips", "toolTips"],
  Set_VR_Example: ["Get_VR_Example", "evData", "evData"], SetUnitsTemperature: ["Temperature", "unitsTemperature", "temperatureUnits"],
  SetUnitsDistance: ["Distance", "unitsDistance", "distanceUnits"], SetGpsSync: ["GPSSync", "enableGpsSync", "enableGpsSync"],
  SetTimeFormat: ["TimeFormat", "formatTime", "timeFormat"], SetDaylightSavingTime: ["DayLightSavingsTime", "enable", "dst"],
  SetTimeZone: ["TimeZone", "timeZone", "timeZone"], SetAndroidAuto: ["AndroidAutoSettings", "enable", "enable"],
  SetAppleCarPlay: ["AppleCarPlaySettings", "enable", "enable"] };
var BAD = ["x", 99, null, {}, [], true, 1.5, -6, 101, "Auto|Day", "on"];
assert.deepStrictEqual(Object.keys(SYS.changes).sort(), Object.keys(SAMPLES).sort());
assert.deepStrictEqual(Object.keys(MAPPED).sort(), Object.keys(SAMPLES).sort());
Object.keys(SYS.changes).forEach(function (id) {
  var c = SYS.changes[id], st = fix("state.json"), pl = {};
  assert.deepStrictEqual(c.slice(0, 3), MAPPED[id], id);
  M = model.create(st, fix("routes.json"), APPS); M.show(HOME);
  pl[MAPPED[id][1]] = SAMPLES[id];
  assert.strictEqual(payloadOfMsg(change(M, id, pl).now, MAPPED[id][0])[MAPPED[id][2]], SAMPLES[id], id);
  assert.strictEqual(st.syssettings[MAPPED[id][0]][MAPPED[id][2]], SAMPLES[id], id);
  // the value shows again when the screen is entered again, or when a GUI page reconnects for the msgs sent with the Settings select
  assert.strictEqual(payloadOfMsg(M.show("syssettings/DisplayTab").later.concat(M.show("syssettings/ClockTab").later, M.show("syssettings/SystemTab").later,
    M.connect().now), MAPPED[id][0])[MAPPED[id][2]], SAMPLES[id], id + " re-enter");
  assert.strictEqual(change(M, id, {}).now.length, 0, id + " missing field");   // a change without its field stores nothing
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
try {
  ["{bad", "7", "null"].forEach(function (p) { assert.strictEqual(M.event({ msgType: "event", uiaId: "syssettings", eventId: "SetBrightness", params: p }).now.length, 0); });
} finally { console.log = log6; }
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
try {
  M = model.create({}, [], { x: { dbapi: { "a/m": function () { throw new Error("d"); } }, after: { Go: function () { throw new Error("f"); } } } });
  assert.strictEqual(M.dbapi({ api: "a", methodName: "m" }), null);
  assert.deepStrictEqual(M.event({ uiaId: "y", eventId: "Go" }), { now: [], later: [] });
} finally { console.log = log2; }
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
try { r = M.show("fm/Main"); } finally { console.log = logP0; }
assert.strictEqual(target(r.now[0]), "fm/Main"); assert.strictEqual(r.now[0].params, undefined); assert.strictEqual(logP.length, 1);
console.log("payload_throw_is_contained");
// a throwing ctx handler is contained too: the screen still shows and the model carries on
var logC = [];
console.log = function (m) { logC.push(m); };
M = model.create({}, [], { fm: { ctx: { Main: function () { throw new Error("c"); } } } });
try { r = M.show("fm/Main"); } finally { console.log = logP0; }
assert.strictEqual(target(r.now[0]), "fm/Main"); assert.strictEqual(logC.length, 1);
assert.ok(/ctx handler failed: fm\/Main: c/.test(logC[0]), logC[0]);
console.log("ctx_throw_is_contained");
// a throwing reset hook is contained: initGui and connect still answer
var logR = [];
console.log = function (m) { logR.push(m); };
M = model.create({}, rules, { x: { reset: function () { throw new Error("r"); } } });
try { r = M.initGui(); M.connect(); } finally { console.log = logP0; }
assert.strictEqual(target(r.now[0]), HOME); assert.strictEqual(logR.length, 2);
assert.ok(/reset hook failed: x: r/.test(logR[0]), logR[0]);
console.log("reset_throw_is_contained");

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
  // ecoenergy and idm send an IgnitionStatus too, so the order is judged on vehsettings' own frames
  var v = fids(frames.filter(function (f) { return f.uiaId === "vehsettings"; }));
  ["IgnitionStatus", "CanStatus", "VoltageStatus", "TSRMode"].forEach(function (id) { assert.ok(v.indexOf(id) >= 0 && v.indexOf(id) < v.indexOf("Safety_Installed"), id); });
  VEH.groups.installed.forEach(function (id) { assert.ok(i.indexOf(id) >= 0, id); });
  assert.ok(i.indexOf("NewBSM_Support") < i.indexOf("BSM_Installed"));
  assert.ok(i.indexOf("BoseAvailable") >= 0 && i.indexOf("BassSetting") >= 0 && i.indexOf("GetDA") >= 0 && i.indexOf("GetHBC") >= 0);
  assert.strictEqual(i.filter(function (x) { return x === "Hud_Installed"; }).length, 1);   // syssettings sends it; vehsettings must not repeat it
}
preloaded(ev(real(), "system", "SelectSettings").now);
M = real(); M.show("vehsettings/SafetyTab");
preloaded(M.connect().now);
// the current language goes out with the preload and is one row of the language list, so the ChangeLanguage builder checks exactly one row
(function () {
  var st = fix("state.json"), ids = st.syssettings.LanguagesList.languageList.map(function (l) { return l.languageID; });
  [ev(real(), "system", "SelectSettings").now, real().connect().now].forEach(function (fr) {
    var cur = plu(fr, "syssettings", "LanguageSupported");
    assert.strictEqual(cur.languageName.languageID, "LANGS_US_ENGLISH");
    assert.strictEqual(ids.filter(function (id) { return id === cur.languageName.languageID; }).length, 1);
  });
})();
console.log("wave_a_preload_on_select_and_connect");

// every vehsettings change: each valid value is stored and echoed, shows again on re-entry; others change nothing
var STV = fix("state.json");
// the state msg each change event answers, written out here and not read from the table (the payload field is evData but for the parking sensor)
var VEH_MSG = {
  SetDA: "GetDA", SetParkingSensor: "GetParkingSensor", SetLASIntervention: "GetLASIntervention", SetLASAlert: "GetLASAlert",
  SetTVMAutoViewStart: "GetTVMAutoViewStart", SetTVMVehiclePathLine: "GetTVMVehiclePathLine",
  SetTVMFrontViewDisplay: "GetTVMFrontViewDisplay", SetSCBS: "GetSCBS", SetSBS: "GetSBS", SetSBSDistance: "GetSBSDistance",
  SetSBSBuzzerVolume: "GetSBSBuzzerVolume", SetSCBSMode_J36IPM: "GetSBS_SCBS_J36IPM",
  SetSCBSDistance_J36IPM: "GetSBS_SCBS_DistanceJ36IPM", SetDRSS: "GetDRSS", SetDRSSDistance: "GetDRSSDistance", SetFOW: "GetFOW",
  SetFOWDistance: "GetFOWDistance", SetFOWBuzzerVolume: "GetFOWBuzzerVolume", SetLDWSBuzzerVolume: "GetLDWSBuzzerVolume",
  SetLDWSRumbleVolume: "GetLDWSBuzzerVolume", SetLASSoundVol: "GetLDWSBuzzerVolume", SetLASSound: "GetBuzzerSetting",
  SetLDWSTiming: "GetLDWSTiming", SetLDWSWarning: "GetLDWSWarning", SetRVMBuzzerVolume: "GetRVMBuzzerVolume",
  SetBSMBuzzerVolume: "GetBSMBuzzerVolume", SetBSMVolume: "GetBSMBuzzerVolume", SetBSMSystem: "BSMSystem_Status",
  SetMRCCDistanceControl: "GetMRCCDistanceControl", SetSLC: "GetSLC", SetCautionSpeed: "GetCautionSpeed", SetSLS_HUD: "GetSLS_HUD",
  SetSLS_WHUD: "GetSLS_HUD", SetSLS_Center: "GetSLS_Center", SetRainSensingWiper: "GetRainSensingWiper",
  Set3FlashTurnSignal: "Get3FlashTurnSignal", SetTurnSignalIndicatorVolume: "GetTurnSignalIndicatorVolume", SetHBC: "GetHBC",
  SetAFS: "GetAFS", SetDaytimeRunningLights: "GetDRL", SetHeadlightOnWarning: "GetHeadlightOnWarning", SetLHL: "GetLHL",
  SetHeadlightOffTimer: "GetHeadlightOffTimer", SetCHLT: "GetCHLT", SetAutoHeadlightSensitivity: "GetAutoHeadlightSensitivity",
  SetInteriorLightTimeoutDoorOpen: "GetInteriorLightTimeoutDoorOpen",
  SetInteriorLightTimeoutDoorClosed: "GetInteriorLightTimeoutDoorClosed", SetILB: "GetILB", SetUnlockMode: "GetUnlockMode",
  SetAutoDoorLockAT: "GetAutoDoorLockAT", SetAutoDoorLockAT6: "GetAutoDoorLockAT6", SetAutoDoorLockMT: "GetAutoDoorLockMT",
  SetKeylessLockBeepVol: "GetKeylessLockBeepVol", SetAutoRelockTimer: "GetAutoRelockTimer", SetWalkAwayLock: "GetWalkAwayLock",
  SetHandsFreeLiftgate: "GetHandsFreeLiftgate"
};
Object.keys(VEH.changes).forEach(function (id) {
  assert.strictEqual(VEH.changes[id][0], VEH_MSG[id], id);
  assert.strictEqual(VEH.changes[id][1], id === "SetParkingSensor" ? "parkingSensorSetting" : "evData", id);
});
assert.deepStrictEqual(Object.keys(VEH_MSG).sort(), Object.keys(VEH.changes).sort());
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

// The snapshot shows the combined J36IPM row: with SBS installed, SCBS_Installed 4 draws the Safety tab's SBS_SCBS_J36IPM row
// (the stock handlers hide the SBS and plain SCBS rows then). The row opens the screen and its two controls change state.
var f = fresh(); M = f.M;
r = ev(M, "system", "SelectSettings").now.concat(M.connect().now);
assert.strictEqual(plu(r, "vehsettings", "SBS_Installed").evData, 1);
assert.strictEqual(plu(r, "vehsettings", "SCBS_Installed").evData, 4);
M.show("vehsettings/SafetyTab");
r = ev(M, "vehsettings", "GoSBS_SCBS_J36IPM");
assert.strictEqual(target(r.now[0]), "vehsettings/SBS_SCBS_J36IPM");
assert.ok(fids(r.later).indexOf("GetSBS_SCBS_J36IPM") >= 0);
assert.strictEqual(plu(sendTo(M, "vehsettings", "SetSCBSMode_J36IPM", { evData: "SCBS_On" }).now, "vehsettings", "GetSBS_SCBS_J36IPM").evData, "SCBS_On");
assert.strictEqual(plu(sendTo(M, "vehsettings", "SetSCBSDistance_J36IPM", { evData: "SCBSDistance_Short" }).now, "vehsettings", "GetSBS_SCBS_DistanceJ36IPM").evData, "SCBSDistance_Short");
console.log("scbs_j36ipm_screen_reached_through_its_row");

// speed alarm: range edges, off keeps the last speed, on restores it, the slider is dead while off
f = fresh(); M = f.M;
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
// the contract, written out here and not read from the table: GUI event -> [state msg, GUI payload field, state payload field]
var AUD_MAPPED = { SetAudioBass: ["BassSetting", "audioBass", "audioBass"], SetAudioTreble: ["TrebleSetting", "audioTreble", "audioTreble"],
  SetAudioFader: ["FaderSetting", "audioFader", "audioFader"], SetAudioBalance: ["BalanceSetting", "audioBalance", "audioBalance"],
  SetAudioAutoVolume: ["AutoVolumeSetting", "audioAutoVolume", "audioAutoVolume"], SetAudioGuidanceVol: ["GuidanceVolSetting", "audioGuidanceVol", "audioGuidanceVol"],
  SetAudioCenterpoint: ["CenterPointSetting", "audioCenterpoint", "audioCenterPoint"], SetAudioAudioPilot: ["AudioPilotSetting", "audioAudioPilot", "audioAudioPilot"],
  SetBeepOnOff: ["BeepSettings", "enableBeepOnOff", "enableBeepOnOff"] };
Object.keys(AUD.changes).forEach(function (id) {
  var c = AUD.changes[id], f2 = fresh(), pl, ok = EDGE[id] ? EDGE[id].concat([EDGE[id][0] + 1]) : [true, false];
  assert.deepStrictEqual(c.slice(0, 3), AUD_MAPPED[id], id);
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
assert.ok(!r.now.concat(r.later).some(function (f) { return /List2Ctrl/.test(JSON.stringify(f)); }));   // the parent loads the list control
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
var scannedNets = NET.st.netmgmt.ScannedNetworksList.list, on = scannedNets.filter(function (n) { return n.connectionState === 1; })[0], off = scannedNets.filter(function (n) { return n.connectionState !== 1; })[0];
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

// ---- wave B: BT audio, CD, AUX, DAB, favorites ----
function pl(frames, id) { var f = msgOf(frames, id); return f && f.params.payload; }
function go(F, ctx) { return F.M.show(ctx).later; }

// the Entertainment list: every source is enabled, the dab and cd entries are made visible, the BT item names the device
(function () {
  var F = fresh(), txt = ids(F.M.show("system/Entertainment").later);
  ["btaudio", "auxin", "cd", "dab"].forEach(function (a) {
    assert.ok(new RegExp("StatusMenu:.*\"appName\":\"" + a + "\"").test(txt), a);
  });
  assert.ok(/StatusMenuVisible:.*"appName":"dab","state":"Visible"/.test(txt) && /StatusMenuVisible:.*"appName":"cd","state":"Visible"/.test(txt));
  var bt = pl(F.M.show("system/Entertainment").later, "StatusMenuBTAudio");
  assert.strictEqual(bt.appStatus, "Available"); assert.strictEqual(bt.deviceName, "Pocket Phone");
  F.st.btaudio.deviceName = "";
  assert.strictEqual(pl(F.M.show("system/Entertainment").later, "StatusMenuBTAudio").deviceName, "");
  ["SelectBTAudio:BTAudio:btaudio/NowPlayingAVRCP14", "SelectAuxIn:AuxIn:auxin/AuxInActive", "SelectCD:CD:cd/NowPlaying", "SelectDAB:DAB:dab/NowPlaying"].forEach(function (x) {
    var p = x.split(":"), G = fresh();
    assert.strictEqual(target(ev(G.M, "system", p[0]).now[0]), p[2], p[0]);
    assert.strictEqual(G.st.system.activeSource, p[1]);
    ev(G.M, "common", "Global.IntentHome");
    assert.strictEqual(target(ev(G.M, "system", "SelectEntertainment").now[0]), p[2], "resume " + p[1]);
  });
})();
console.log("wave_b_entertainment_sources");

// AUX: one screen, one status msg; no event writes state
(function () {
  var F = fresh();
  assert.strictEqual(pl(go(F, "auxin/AuxInActive"), "Sbn_DeviceStatus").status, "CONNECTED_IDLE");
  F.st.auxin.status = "DISCONNECTED";
  assert.strictEqual(pl(go(F, "auxin/AuxInActive"), "Sbn_DeviceStatus").status, "DISCONNECTED");
  [undefined, null, "", "Bogus", 5, {}].forEach(function (v) {
    F.st.auxin.status = v; assert.strictEqual(go(F, "auxin/AuxInActive").length, 0, String(v));
  });
  F = fresh(); ev(F.M, "system", "SelectAuxIn");
  assert.strictEqual(target(ev(F.M, "auxin", "SelectSource").now[0]), "system/Entertainment");
  assert.strictEqual(target(ev(F.M, "auxin", "SelectSettings").now[0]), "audiosettings/SoundTab");
})();
console.log("auxin_status_and_buttons");

// BT audio
var BT = "btaudio/NowPlayingAVRCP14";
function btFresh() { var F = fresh(); ev(F.M, "system", "SelectBTAudio"); return F; }
(function () {
  var F = btFresh(), r = go(F, BT);
  assert.deepStrictEqual(fids(r), ["ObjectInfo", "PlayerState", "ElapsedTime", "ShuffleState", "RepeatState", "ScanState"]);
  assert.deepStrictEqual(pl(r, "ObjectInfo").songDetails, { titleInfo: "Signal Fires", trackDuration: 214000 });
  assert.strictEqual(pl(r, "PlayerState").playerState, "PLAYING");
  assert.strictEqual(pl(r, "ElapsedTime").time, 0);
  // the device msgs reach the GUI once per page, on connect
  var c = F.M.connect().now;
  assert.strictEqual(plu(c, "btaudio", "DeviceInfo").connected, true); assert.strictEqual(plu(c, "btaudio", "DeviceInfo").deviceName, "Pocket Phone");
  assert.deepStrictEqual(pl(c, "DeviceCapability").capability, { repeat: "ON", random: "ON", scanPlay: "ON" });
  assert.strictEqual(pl(c, "SettingsSupported").SupportedSettings.RepeatAll, true);
  assert.ok(fids(c).indexOf("SettingsSupported") < fids(c).indexOf("DeviceCapability"));   // the GUI builds its buttons from the settings when the capability arrives
})();
console.log("btaudio_first_context_and_connect_replay");

(function () {
  var F = btFresh(), r;
  function tog(id, msgId, key) { var r = ev(F.M, "btaudio", id); return pl(r.now, msgId)[key]; }
  assert.deepStrictEqual([1, 2, 3, 4].map(function () { return tog("ToggleShuffle", "ShuffleState", "shuffle"); }), ["Group", "All", "Off", "Group"]);   // wraps All -> Off
  assert.deepStrictEqual([1, 2, 3, 4].map(function () { return tog("ToggleRepeat", "RepeatState", "repeat"); }), ["Single", "All", "Off", "Single"]);
  assert.deepStrictEqual([1, 2, 3, 4].map(function () { return tog("ScanPlay", "ScanState", "scan"); }), ["Group", "All", "Off", "Group"]);
  assert.strictEqual(F.st.btaudio.shuffle, "Group");
  assert.strictEqual(pl(go(F, BT), "ShuffleState").shuffle, "Group"); assert.strictEqual(pl(go(F, BT), "RepeatState").repeat, "Single");
  // transport: only while BTAudio is the active source; Next and Previous wrap
  r = ev(F.M, "common", "Global.Pause");
  assert.strictEqual(pl(r.now, "PlayerState").playerState, "PAUSED"); assert.strictEqual(F.st.btaudio.state, "PAUSED");
  assert.strictEqual(pl(ev(F.M, "common", "Global.Play").now, "PlayerState").playerState, "PLAYING");
  assert.strictEqual(pl(ev(F.M, "common", "Global.Previous").now, "ObjectInfo").songDetails.titleInfo, "Open Window");
  assert.strictEqual(F.st.btaudio.playing, 4);
  assert.strictEqual(pl(ev(F.M, "common", "Global.Next").now, "ObjectInfo").songDetails.titleInfo, "Signal Fires");
  assert.strictEqual(pl(ev(F.M, "common", "Global.Next").now, "ElapsedTime").time, 0);
  var G = fresh(); assert.strictEqual(ev(G.M, "common", "Global.Next").now.length, 0); assert.strictEqual(G.st.btaudio.playing, 0);
})();
console.log("btaudio_toggles_and_transport_wrap");

(function () {
  var F = btFresh(), r = ev(F.M, "btaudio", "SelectRootMenu");
  assert.strictEqual(target(r.now[0]), "btaudio/FileNavigation");
  var cf = pl(F.M.show("btaudio/FileNavigation").later, "CurrentFolder");
  assert.deepStrictEqual(cf, { folderName: "Bluetooth", subItemCount: 3, isRootFolder: true, isPlaylist: false });
  r = sendTo(F.M, "btaudio", "GetSongList", { count: 2, offset: 1 }).now;
  assert.deepStrictEqual(r.map(function (f) { return f.params.payload.folderItem; }), [
    { name: "Evening", index: 2, attribute: 0, type: "Folder" }, { name: "Open Window", index: 3, attribute: 0, type: "File" }]);   // the rows count from 1
  r = sendTo(F.M, "btaudio", "SelectFolder", { folder: "Road Trip", index: 1, attribute: 0 }).now;
  assert.deepStrictEqual(pl(r, "CurrentFolder"), { folderName: "Road Trip", subItemCount: 2, isRootFolder: false, isPlaylist: false });
  assert.strictEqual(F.st.btaudio.path, 0);
  assert.strictEqual(sendTo(F.M, "btaudio", "GetSongList", { count: 25, offset: 0 }).now.length, 2);
  r = ev(F.M, "common", "Global.MenuUp").now;
  assert.strictEqual(pl(r, "CurrentFolder").isRootFolder, true); assert.strictEqual(F.st.btaudio.path, null);
  assert.strictEqual(ev(F.M, "common", "Global.MenuUp").now.length, 0);   // already at the root
  sendTo(F.M, "btaudio", "SelectFolder", { folder: "Evening", index: 2, attribute: 0 });
  r = sendTo(F.M, "btaudio", "SelectTrack", { track: "Late Train Home", index: 2, attribute: 0 });
  assert.strictEqual(target(r.now[0]), BT); assert.strictEqual(F.st.btaudio.playing, 3); assert.strictEqual(F.st.btaudio.state, "PLAYING");
  assert.strictEqual(pl(go(F, BT), "ObjectInfo").songDetails.titleInfo, "Late Train Home");
})();
console.log("btaudio_browse_and_play");

(function () {
  var F = btFresh(); ev(F.M, "btaudio", "SelectRootMenu"); var keep = JSON.stringify(F.st.btaudio), top = F.M.top();
  [undefined, null, {}, { index: 99 }, { index: -1 }, { index: 1.5 }, { index: "1" }, { index: 0 }, { index: 1 }].forEach(function (p) {   // rows count from 1: 0 is no row, 1 is a folder
    assert.strictEqual(sendTo(F.M, "btaudio", "SelectTrack", p).now.length, 0, "track " + JSON.stringify(p));
  });
  [undefined, null, {}, { index: 99 }, { index: -1 }, { index: 1.5 }, { index: "1" }, { index: 0 }, { index: 3 }].forEach(function (p) {   // 3 is a track, not a folder
    assert.strictEqual(sendTo(F.M, "btaudio", "SelectFolder", p).now.length, 0, "folder " + JSON.stringify(p));
  });
  [undefined, null, {}, { count: -1, offset: 0 }, { count: 2, offset: -1 }, { count: 1.5, offset: 0 }, { count: "2", offset: 0 }, { count: 2 }].forEach(function (p) {
    assert.strictEqual(sendTo(F.M, "btaudio", "GetSongList", p).now.length, 0, "list " + JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st.btaudio), keep); assert.strictEqual(F.M.top(), top);
})();
console.log("btaudio_bad_input_keeps_state");

// CD (data disc)
var CD = "cd/NowPlaying";
function cdFresh() { var F = fresh(); ev(F.M, "system", "SelectCD"); return F; }
function cdList(F, index, count) {
  return F.M.appsdk({ serviceName: "cd", methodName: "GetFolderContents_Req", reqId: 1, params: { index: index, itemsCount: count } }).params;
}
(function () {
  var F = cdFresh(), r = go(F, CD);
  assert.deepStrictEqual(fids(r), ["CurrentMetaData", "CurrentTrackPlayStatus", "OperationStatus"]);
  assert.deepStrictEqual(pl(r, "CurrentMetaData").status.trackMetadata, { songName: "Harbor Lights", artistName: "Mira Vale", albumName: "Tidewater", folderName: "Tidewater", discName: "Summer Mix" });
  assert.deepStrictEqual(pl(r, "CurrentTrackPlayStatus").status, { length: { hours: 0, minutes: 3, seconds: 23 }, elapsed: { hours: 0, minutes: 0, seconds: 0 }, currentTrackNumber: 1 });   // the name the stock page reads; it shows 0 without it
  assert.deepStrictEqual(pl(r, "OperationStatus").status, { operationStatus: "Playing" });   // the object the stock page reads
  var c = F.M.connect().now;   // cached by the GUI whatever screen shows
  assert.strictEqual(pl(c, "DiscType").type, "DataCD"); assert.strictEqual(pl(c, "TotalTrackNumber").number, 5);
  assert.strictEqual(pl(c, "RepeatSetting").repeatSetting, "RepeatOff"); assert.strictEqual(pl(c, "ShuffleSetting").shuffleSetting, "ShuffleOff");
})();
console.log("cd_first_context_and_connect_replay");

(function () {
  var F = cdFresh();
  ["RepeatTrack", "RepeatFolder", "RepeatOff"].forEach(function (v) {
    assert.strictEqual(pl(sendTo(F.M, "cd", "SelectRepeatData", { repeatDataSetting: v }).now, "RepeatSetting").repeatSetting, v);
  });
  ["ShuffleFolder", "ShuffleDisk", "ShuffleOff"].forEach(function (v) {
    assert.strictEqual(pl(sendTo(F.M, "cd", "SelectShuffleData", { shuffleDataSetting: v }).now, "ShuffleSetting").shuffleSetting, v);
  });
  sendTo(F.M, "cd", "SelectRepeatData", { repeatDataSetting: "RepeatFolder" });
  assert.strictEqual(F.st.cd.repeat, "RepeatFolder");
  assert.strictEqual(pl(F.M.connect().now, "RepeatSetting").repeatSetting, "RepeatFolder");
  // transport: Next and Previous wrap; Pause and Resume echo the operation status
  assert.deepStrictEqual(pl(ev(F.M, "common", "Global.Pause").now, "OperationStatus").status, { operationStatus: "Paused" });
  assert.deepStrictEqual(pl(ev(F.M, "common", "Global.Resume").now, "OperationStatus").status, { operationStatus: "Playing" });
  assert.strictEqual(pl(ev(F.M, "common", "Global.Previous").now, "CurrentMetaData").status.trackMetadata.songName, "Interlude");
  assert.strictEqual(F.st.cd.playing, 4);
  assert.strictEqual(pl(ev(F.M, "common", "Global.Next").now, "CurrentMetaData").status.trackMetadata.songName, "Harbor Lights");
  assert.strictEqual(F.st.cd.playing, 0);
  assert.strictEqual(pl(ev(F.M, "common", "Global.Next").now, "CurrentTrackPlayStatus").status.currentTrackNumber, 2);   // one-based, follows a skip
  ev(F.M, "common", "Global.Previous");
  assert.strictEqual(target(ev(F.M, "cd", "GoSettings", { payload: { TabID: 5 } }).now[0]), "audiosettings/SoundTab");
})();
console.log("cd_repeat_shuffle_transport_wrap");

(function () {
  var F = cdFresh(), r = ev(F.M, "cd", "SelectTrackList");
  assert.strictEqual(target(r.now[0]), "cd/TrackList");
  assert.strictEqual(pl(F.M.show("cd/TrackList").later, "UserSelection").content.DiscIsCDDA, false);
  var l = cdList(F, 0, 25);
  assert.strictEqual(l.totalItemsInFolder, 5); assert.strictEqual(l.listSize, 5);
  assert.strictEqual(l.itemList.item_List[2].item_Name, "Long Way Round"); assert.strictEqual(l.itemList.item_List[2].item_Index, 2); assert.strictEqual(l.itemList.item_List[2].item_Type, 84);
  l = cdList(F, 3, 25); assert.strictEqual(l.listSize, 2); assert.strictEqual(l.itemList.item_List[0].item_Index, 3);
  r = sendTo(F.M, "cd", "SelectTrackNumber", { trackNumber: 3 });
  assert.strictEqual(target(r.now[0]), CD); assert.strictEqual(F.st.cd.playing, 3);
  // the content list: folders first, then the files in the root
  F = cdFresh(); r = ev(F.M, "cd", "SelectRootFolder");
  assert.strictEqual(target(r.now[0]), "cd/ContentList");
  assert.deepStrictEqual(pl(F.M.show("cd/ContentList").later, "UserSelection").content, { Selection_Name: "Summer Mix", FolderIsRoot: true, DiscIsCDDA: false });
  l = cdList(F, 0, 25).itemList.item_List;
  assert.deepStrictEqual(l.map(function (x) { return x.item_Type + ":" + x.item_Name; }), ["70:Tidewater", "70:Switchback", "84:Interlude"]);
  r = sendTo(F.M, "cd", "SelectFolderName", { folderIndex: 1 });
  assert.deepStrictEqual(fids(r.now), ["UserSelection", "Go_Back_CD_Event"]); assert.strictEqual(F.st.cd.path, 1);   // the open list reloads, no new screen
  assert.strictEqual(F.M.top(), "cd/ContentList");
  assert.deepStrictEqual(pl(r.now, "UserSelection").content, { Selection_Name: "Switchback", FolderIsRoot: false, DiscIsCDDA: false });
  l = cdList(F, 0, 25).itemList.item_List; assert.deepStrictEqual(l.map(function (x) { return x.item_Name; }), ["Long Way Round", "Kite Weather"]);
  r = sendTo(F.M, "cd", "SelectAudioFileName", { audioFileIndex: 1 });
  assert.strictEqual(F.st.cd.playing, 3); assert.strictEqual(target(r.now[0]), CD);
  r = ev(F.M, "cd", "SelectCurrentFolder"); assert.strictEqual(target(r.now[0]), "cd/ContentList");
  assert.strictEqual(F.st.cd.path, 1);
  r = ev(F.M, "cd", "SelectRootFolder"); assert.strictEqual(F.st.cd.path, null);
  sendTo(F.M, "cd", "SelectFolderName", { folderIndex: 0 });
  r = ev(F.M, "common", "Global.MenuUp");   // the back button goes up one folder; at the root it does nothing
  assert.strictEqual(F.st.cd.path, null); assert.strictEqual(pl(r.now, "UserSelection").content.FolderIsRoot, true);
  assert.strictEqual(ev(F.M, "common", "Global.MenuUp").now.length, 0);
})();
console.log("cd_lists_and_play");

(function () {
  var F = cdFresh(); ev(F.M, "cd", "SelectRootFolder"); var keep = JSON.stringify(F.st.cd), top = F.M.top();
  [undefined, null, {}, { repeatDataSetting: "Bogus" }, { repeatDataSetting: "RepeatAll" }, { repeatDataSetting: 1 }, { repeatDataSetting: "" }].forEach(function (p) {
    assert.strictEqual(sendTo(F.M, "cd", "SelectRepeatData", p).now.length, 0, JSON.stringify(p));
  });
  [undefined, null, {}, { shuffleDataSetting: "Bogus" }, { shuffleDataSetting: "ShuffleOn" }, { shuffleDataSetting: 0 }].forEach(function (p) {
    assert.strictEqual(sendTo(F.M, "cd", "SelectShuffleData", p).now.length, 0, JSON.stringify(p));
  });
  [undefined, null, {}, { folderIndex: 2 }, { folderIndex: -1 }, { folderIndex: 0.5 }, { folderIndex: "0" }].forEach(function (p) {
    assert.strictEqual(sendTo(F.M, "cd", "SelectFolderName", p).now.length, 0, "folder " + JSON.stringify(p));
  });
  [undefined, null, {}, { audioFileIndex: 0 }, { audioFileIndex: 99 }, { audioFileIndex: -1 }, { audioFileIndex: "2" }].forEach(function (p) {   // 0 is a folder in the root list
    assert.strictEqual(sendTo(F.M, "cd", "SelectAudioFileName", p).now.length, 0, "file " + JSON.stringify(p));
  });
  [undefined, null, {}, { trackNumber: 5 }, { trackNumber: -1 }, { trackNumber: 1.5 }, { trackNumber: "1" }].forEach(function (p) {
    assert.strictEqual(sendTo(F.M, "cd", "SelectTrackNumber", p).now.length, 0, "track " + JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st.cd), keep); assert.strictEqual(F.M.top(), top);
  // a list request with a bad window gets an empty or clamped page, not a crash
  assert.strictEqual(cdList(F, -4, 25).itemList.item_List[0].item_Index, 0);
  assert.strictEqual(cdList(F, 0, -1).listSize, 0);
  var E = cdFresh(); E.st.cd.tracks = []; assert.strictEqual(ev(E.M, "common", "Global.Next").now.length, 0);
})();
console.log("cd_bad_input_keeps_state");

// DAB
var DAB = "dab/NowPlaying";
function dabFresh() { var F = fresh(); ev(F.M, "system", "SelectDAB"); return F; }
(function () {
  var F = dabFresh(), r = go(F, DAB);
  assert.deepStrictEqual(pl(r, "ChannelInfo").ChannelInfo, { chNum: "11B", ensId: 4101, sid: 50001, cmpId: 1 });
  assert.deepStrictEqual(pl(r, "DabTunerStatus").DabTunerStatus, { operation_mode: "NORMAL_RECIEVING_MODE", error_status: "STATUS_NO_ERROR" });
  var ctx = F.M.dbapi({ api: "radio", methodName: "DabNowPlayingContext", params: {} });
  assert.deepStrictEqual(ctx, { eCode: 0, ensembleName: "Harbor Mux", componentName: "Harbor One", serviceName: "Harbor One" });
  var c = F.M.connect().now;
  assert.strictEqual(pl(c, "BandSettingStatus").Band, "BAND_BOTH");
  assert.strictEqual(pl(c, "RadioTextSettingStatus").TextMode, "RADIO_TEXT_SETTING_OFF");
  assert.strictEqual(pl(c, "ScanStatus").ScanOn, false); assert.strictEqual(pl(c, "DABTAStatus").DABTASetting, false);
  assert.strictEqual(pl(c, "BandSelectConfigStatus").ConfigStatus, true);
  var links = c.filter(function (f) { return f.msgId === "DabLinkSettingInfo"; }).map(function (f) { return f.params.payload.LinkInfo.setting_type + ":" + f.params.payload.LinkInfo.setting_mode; });
  assert.deepStrictEqual(links, ["DAB_LINK_SETTING:LINK_SETTING_ON", "FM_LINK_SETTING:LINK_SETTING_OFF"]);
})();
console.log("dab_first_context_and_connect_replay");

(function () {
  var F = dabFresh(), r;
  assert.strictEqual(pl(ev(F.M, "dab", "ForcedSeekPreviousStart").now, "ChannelInfo").ChannelInfo.sid, 50011);   // wraps to the last service
  assert.strictEqual(F.st.dab.service, 2);
  assert.strictEqual(pl(ev(F.M, "dab", "ForcedSeekNextStart").now, "ChannelInfo").ChannelInfo.sid, 50001);   // and back to the first
  assert.strictEqual(pl(ev(F.M, "dab", "ForcedSeekNextStart").now, "ChannelInfo").ChannelInfo.sid, 50002);
  assert.strictEqual(F.M.dbapi({ api: "radio", methodName: "DabNowPlayingContext", params: {} }).serviceName, "Coast Talk");
  assert.strictEqual(ev(F.M, "dab", "ForcedSeekNextStop").now.length, 0);
  assert.strictEqual(pl(ev(F.M, "dab", "SelectSeekNext").now, "ChannelInfo").ChannelInfo.sid, 50011);   // the short press steps the same way
  assert.strictEqual(pl(ev(F.M, "dab", "SelectSeekPrevious").now, "ChannelInfo").ChannelInfo.sid, 50002);
  assert.strictEqual(pl(ev(F.M, "dab", "SelectScan").now, "ScanStatus").ScanOn, true);
  assert.strictEqual(pl(ev(F.M, "dab", "SelectScan").now, "ScanStatus").ScanOn, false);
  assert.strictEqual(pl(ev(F.M, "dab", "TAToggle").now, "DABTAStatus").DABTASetting, true);
  assert.strictEqual(F.st.dab.ta, true);
  // bands and links
  assert.strictEqual(target(ev(F.M, "dab", "DisplayBandSettings").now[0]), "dab/DABBands");
  assert.strictEqual(pl(ev(F.M, "dab", "BandIIISelected").now, "BandSettingStatus").Band, "BAND_BAND3");
  assert.strictEqual(pl(ev(F.M, "dab", "LBandSelected").now, "BandSettingStatus").Band, "BAND_LBAND");
  assert.strictEqual(pl(ev(F.M, "dab", "BOTHSelected").now, "BandSettingStatus").Band, "BAND_BOTH");
  ev(F.M, "dab", "LBandSelected"); assert.strictEqual(pl(F.M.connect().now, "BandSettingStatus").Band, "BAND_LBAND");
  r = sendTo(F.M, "dab", "Update_DAB_FM_Link", { OnOffFlag: true });
  assert.deepStrictEqual(pl(r.now, "DabLinkSettingInfo").LinkInfo, { setting_type: "FM_LINK_SETTING", setting_mode: "LINK_SETTING_ON" });
  r = sendTo(F.M, "dab", "Update_DAB_DAB_Link", { OnOffFlag: false });
  assert.deepStrictEqual(pl(r.now, "DabLinkSettingInfo").LinkInfo, { setting_type: "DAB_LINK_SETTING", setting_mode: "LINK_SETTING_OFF" });
  // the ensemble list
  assert.strictEqual(target(ev(F.M, "dab", "DisplayEnsembleList").now[0]), "dab/EnsembleList");
  // the stock screen fills from a cache that EnsembleListStatus loads, so the GUI must get it before the screen opens
  assert.strictEqual(pl(F.M.connect().now, "EnsembleListStatus").ListStatus, true);
  assert.strictEqual(F.M.show("dab/EnsembleList").later.filter(function (f) { return f.msgId === "EnsembleListStatus"; }).length, 0);
  var l = F.M.dbapi({ api: "radio", methodName: "DabEnsembleList", params: { index: 0, limit: 255 } });
  assert.deepStrictEqual(l, { eCode: 0, totalCount: 2, ensembleList: F.st.dab.ensembles });
  r = sendTo(F.M, "dab", "SelectEnsembleID", { ensembleID: 4102 });
  assert.strictEqual(F.st.dab.service, 2); assert.strictEqual(pl(r.now, "ChannelInfo").ChannelInfo.ensId, 4102);
  assert.strictEqual(target(ev(F.M, "dab", "DisplayDABSettings").now[0]), "dab/DABSettings");
})();
console.log("dab_seek_bands_links_ensembles");

(function () {
  var F = dabFresh(); ev(F.M, "dab", "DisplayDABSettings"); var keep = JSON.stringify(F.st.dab), top = F.M.top();
  [undefined, null, {}, { ensembleID: 1 }, { ensembleID: "4101" }, { ensembleID: null }, { ensembleID: 4101.5 }].forEach(function (p) {
    assert.strictEqual(sendTo(F.M, "dab", "SelectEnsembleID", p).now.length, 0, JSON.stringify(p));
  });
  ["Update_DAB_FM_Link", "Update_DAB_DAB_Link"].forEach(function (id) {
    [undefined, null, {}, { OnOffFlag: 1 }, { OnOffFlag: "true" }, { OnOffFlag: null }].forEach(function (p) {
      assert.strictEqual(sendTo(F.M, "dab", id, p).now.length, 0, id + JSON.stringify(p));
    });
  });
  assert.strictEqual(JSON.stringify(F.st.dab), keep); assert.strictEqual(F.M.top(), top);
  F.st.dab.services = []; assert.strictEqual(ev(F.M, "dab", "ForcedSeekNextStart").now.length, 0);
  assert.strictEqual(go(F, DAB).length, 0);
})();
console.log("dab_bad_input_keeps_state");

// favorites: radio presets that point at the FM and AM state
var FAV = "favorites/FavoritesRadioTab";
function favList(F) { return F.M.appsdk({ serviceName: "fav", methodName: "GetFavoriteList", reqId: 1, params: { category: 0, startIndex: 0, maxItems: 50 } }).params; }
(function () {
  var F = fresh(), r = go(F, FAV);
  assert.deepStrictEqual(pl(r, "ActiveFavId"), { favId: 1, favPlayStatus: true });   // FM 88.1 is tuned
  var l = favList(F);
  assert.strictEqual(l.return_category, 0);
  assert.deepStrictEqual(l.favList.arr_fav, [
    { id: 1, name: "Harbor FM", type: 1, stationName: "Harbor FM", frequency: "88.1" },
    { id: 2, name: "Coastal Jazz", type: 1, stationName: "Coastal Jazz", frequency: "94.7" },
    { id: 3, name: "Night Owl", type: 0, stationName: "Night Owl", frequency: "1000" }]);
  assert.strictEqual(F.M.appsdk({ serviceName: "fav", methodName: "GetFavoriteList", reqId: 1, params: { category: 1, startIndex: 0, maxItems: 50 } }).params.favList.arr_fav.length, 2);
  F.st.fmradio.freq = 91500; assert.ok(!/ActiveFavId/.test(ids(go(F, FAV))));   // no preset is playing
  F = fresh();
  assert.ok(/StatusMenu:.*"appName":"favorites"/.test(ids(F.M.show("system/Communication").later)));
  assert.strictEqual(target(ev(F.M, "system", "SelectFavoritesComm").now[0]), "favorites/FavoritesCommTab");
  ["fmradio", "amradio", "btaudio", "cd", "auxin", "dab"].forEach(function (a) { assert.strictEqual(target(ev(fresh().M, a, "SelectSource").now[0]), "system/Entertainment", a); });
  ["fmradio", "amradio", "dab"].forEach(function (a) { assert.strictEqual(target(ev(fresh().M, a, "SelectFavorites").now[0]), FAV, a); });
})();
console.log("favorites_first_context_and_list");

(function () {
  var F = fresh(), r = sendTo(F.M, "favorites", "SelectFavoriteList", { favoritesTab: "Radio", favId: 2, position: 1, selection: "RadioFM" });
  assert.strictEqual(F.st.fmradio.freq, 94700); assert.strictEqual(target(r.now[0]), "fmradio/NowPlaying");
  assert.strictEqual(stat(go(F, "fmradio/NowPlaying")).freq, 94.7);
  r = sendTo(F.M, "favorites", "SelectFavoriteList", { favoritesTab: "Radio", favId: 3, position: 2, selection: "RadioAM" });
  assert.strictEqual(F.st.amradio.freq, 1000); assert.strictEqual(F.st.system.activeSource, "AMRadio"); assert.strictEqual(target(r.now[0]), "amradio/NowPlaying");
  assert.deepStrictEqual(pl(go(F, FAV), "ActiveFavId"), { favId: 3, favPlayStatus: true });
  // long press opens the edit screen, delete removes the preset, add stores the tuned station
  F = fresh(); F.M.show(FAV); r = sendTo(F.M, "favorites", "SelectFavoriteListLong", { favoritesTab: "Radio", favId: 2, position: 1 });
  assert.strictEqual(target(r.now[0]), "favorites/EditFavoritesRadio");
  assert.deepStrictEqual(r.now[0].params.payload, { favoritesTab: "Radio", favId: 2, position: 1 });
  r = sendTo(F.M, "favorites", "SelectEditDelete", { favId: 2, position: 1 });
  assert.strictEqual(target(r.now[0]), "favorites/DeleteConfirmation");   // the confirmation comes first; the delete is tested below
  r = ev(F.M, "favorites", "SelectDelete");
  assert.deepStrictEqual(F.st.favorites.radio.map(function (f) { return f.id; }), [1, 3]); assert.strictEqual(target(r.now[0]), FAV);
  assert.strictEqual(favList(F).favList.arr_fav.length, 2);
  F.st.fmradio.freq = 97300; F.M.show(FAV); ev(F.M, "favorites", "SelectAddEditFavorite");
  assert.strictEqual(F.M.top(), "favorites/AddEditFavoritesRadio");
  ev(F.M, "favorites", "SelectAddRadioCurrent");
  var last = F.st.favorites.radio[2]; assert.deepStrictEqual([last.id, last.band, last.frequency], [4, "fmradio", 97300]);
  assert.strictEqual(F.M.top(), FAV);
  ev(F.M, "favorites", "SelectAddEditFavorite"); ev(F.M, "favorites", "SelectAddRadioCurrent");   // already stored
  assert.strictEqual(F.st.favorites.radio.length, 3);
  // the list is full at favorites.max
  F.st.favorites.max = 3; F.st.fmradio.freq = 101900; ev(F.M, "favorites", "SelectAddEditFavorite"); ev(F.M, "favorites", "SelectAddRadioCurrent");
  assert.strictEqual(F.st.favorites.radio.length, 3);
})();
console.log("favorites_select_edit_add");

(function () {
  var F = fresh(), top = F.M.top();
  [undefined, null, {}, { favId: 99 }, { favId: "1" }, { favId: -1 }, { favId: 1.5 }, { favId: null }].forEach(function (p) {
    ["SelectFavoriteList", "SelectFavoriteListLong", "SelectEditDelete"].forEach(function (id) {
      assert.strictEqual(sendTo(F.M, "favorites", id, p).now.length, 0, id + JSON.stringify(p));
    });
  });
  // a preset off the step grid of its band is not tuned
  F.st.favorites.radio.push({ id: 9, band: "fmradio", frequency: 88150 }, { id: 10, band: "amradio", frequency: 99999 }, { id: 11, band: "dab", frequency: 88100 });
  var before = JSON.stringify(F.st);
  [9, 10, 11].forEach(function (id) { assert.strictEqual(sendTo(F.M, "favorites", "SelectFavoriteList", { favId: id }).now.length, 0, "fav " + id); });
  assert.strictEqual(JSON.stringify(F.st), before);
  // the list request: a bad category answers with an empty list, a bad window is clamped
  [{ category: 7 }, {}, { category: "0" }, null].forEach(function (p) {
    assert.strictEqual(F.M.appsdk({ serviceName: "fav", methodName: "GetFavoriteList", reqId: 1, params: p }).params.favList.arr_fav.length, 0, JSON.stringify(p));
  });
  assert.strictEqual(F.M.appsdk({ serviceName: "fav", methodName: "GetFavoriteList", reqId: 1, params: { category: 0, startIndex: -3, maxItems: 1 } }).params.favList.arr_fav[0].id, 1);
  assert.strictEqual(F.M.appsdk({ serviceName: "fav", methodName: "GetFavoriteList", reqId: 1, params: { category: 0, startIndex: 0, maxItems: -1 } }).params.favList.arr_fav.length, 0);
  assert.strictEqual(JSON.stringify(F.st), before); assert.strictEqual(F.M.top(), top);
})();
console.log("favorites_bad_input_keeps_state");

// ---- wave C: communication (phone, contacts, sms, btpairing, email) ----
function mc(F, api, method, params) { return F.M.dbapi({ api: api, methodName: method, params: params }); }
function sdk(F, method, params) { return F.M.appsdk({ serviceName: "msg", methodName: method, reqId: 1, params: params }); }
// both messaging apps send a NotificationPayload on connect: pick by app
function nofr(r, what) { assert.strictEqual(r.now.length, 0, what); }

// the Communication menu: items are enabled and shown, counters and the call item follow the state
(function () {
  var F = fresh(), later = F.M.show("system/Communication").later, txt = ids(later);
  ["syssettings", "favorites", "contacts", "phone", "sms", "email"].forEach(function (a) {
    assert.ok(txt.indexOf('StatusMenu:{"statusMenu":{"appName":"' + a + '"') >= 0, a);
  });
  assert.ok(/StatusMenuVisible:\{"appName":"email","state":"Visible"\}/.test(txt));
  assert.ok(/StatusMenuVisible:\{"appName":"sms","state":"Visible"\}/.test(txt));
  assert.deepStrictEqual(pl(later, "StatusUpdateNotifications"), { messageCounts: { countEmail: 1, countSMS: 1 } });
  assert.deepStrictEqual(pl(later, "StatusUpdateMissedCallCount"), { missedCallCount: 2 });
  assert.strictEqual(msgOf(later, "StatusPhoneCall"), undefined);
  F.st.phone.call = { callId: 1, number: "555-0142", type: "ActiveCall", mute: "off" };
  assert.deepStrictEqual(pl(F.M.show("system/Communication").later, "StatusPhoneCall"), { phoneCallStatus: "ActiveCall" });
  var routes = { SelectPhone: "phone/DialPad", SelectCallHistory: "phone/RecentCalls", SelectContacts: "contacts/Contacts",
    SelectSms: "sms/SMSInbox", SelectEmail: "email/EmailInbox" };
  Object.keys(routes).forEach(function (k) { assert.strictEqual(target(ev(fresh().M, "system", k).now[0]), routes[k], k); });
  // the Active Call item opens the call screen only while a call is up: with none it would be built from empty state
  assert.deepStrictEqual(ev(fresh().M, "system", "SelectActiveCall").now, []);
  var withCall = fresh();
  withCall.st.phone.call = { callId: 1, number: "555-0142", type: "ActiveCall", mute: "off" };
  assert.strictEqual(target(ev(withCall.M, "system", "SelectActiveCall").now[0]), "phone/ActiveCall");
  assert.strictEqual(target(ev(fresh().M, "syssettings", "SelectBluetooth").now[0]), "btpairing/BTConnectionManager");
  // the List2 apps load under their parent screen
  ["phone/RecentCalls", "contacts/Contacts", "sms/SMSInbox", "email/EmailInbox"].forEach(function (t) {
    var j = fresh().M.jump(t);
    assert.strictEqual(target(j.now[0]), "system/Communication", t);
    assert.ok(j.later.some(function (f) { return f.msgType === "ctxtChg" && target(f) === t; }), t);
  });
  var j = fresh().M.jump("btpairing/BTConnectionManager");
  assert.strictEqual(target(j.now[0]), "syssettings/DevicesTab");
})();
console.log("comm_menu_routes_and_parents");

// phone: connect cache, history list, tab toggle, dial pad, a call answered at once
(function () {
  var F = fresh(), c = F.M.connect().now;
  assert.deepStrictEqual(pl(c, "PbConnectStatus"), { connStatus: "connected", deviceId: 1 });
  assert.deepStrictEqual(pl(c, "DbGreyOut"), { ContactsDb: false, CallHistoryDb: false });
  // a cache filled before the list opens must come with connect, not with the list's own context
  assert.strictEqual(F.M.show("phone/RecentCalls").later.filter(function (f) { return f.msgId === "PbConnectStatus" || f.msgId === "DbGreyOut"; }).length, 0);
  assert.deepStrictEqual(mc(F, "pb", "OpenCallHistoryDb", { deviceId: 1 }), { eCode: 0 });
  var q = { deviceId: 1, limit: 25, offset: 0, category: "LastAll", sort: "Date" }, all = mc(F, "pb", "GetCallHistory", q);
  assert.deepStrictEqual(all, { eCode: 0, count: 4, totalCount: 4, offset: 0, callHistories: [
    { id: 1, displayName: "Rowan Pike", number: "555-0142", category: "Received", timestamp: 1767265200 },
    { id: 2, displayName: "", number: "555-0177", category: "Missed", timestamp: 1767258000 },
    { id: 3, displayName: "Tessa Quill", number: "555-0123", category: "Dialled", timestamp: 1767182400 },
    { id: 4, displayName: "Marlow Fenn", number: "555-0108", category: "Missed", timestamp: 1767096000 }] });
  assert.deepStrictEqual(mc(F, "pb", "GetCallHistory", { deviceId: 1, limit: 25, offset: 0, category: "Missed" }).callHistories.map(function (h) { return h.id; }), [2, 4]);
  assert.deepStrictEqual(mc(F, "pb", "GetCallHistory", { deviceId: 1, limit: 25, offset: 0, category: "Dialled" }).callHistories.map(function (h) { return h.id; }), [3]);
  var w = mc(F, "pb", "GetCallHistory", { deviceId: 1, limit: 1, offset: 1, category: "LastAll" });   // window edges
  assert.deepStrictEqual([w.count, w.totalCount, w.offset, w.callHistories[0].id], [1, 4, 1, 2]);
  w = mc(F, "pb", "GetCallHistory", { deviceId: 1, limit: 25, offset: 9, category: "LastAll" });
  assert.deepStrictEqual([w.eCode, w.count, w.totalCount], [0, 0, 4]);
  assert.strictEqual(mc(F, "pb", "GetCallHistory", { deviceId: 1, limit: 0, offset: 0, category: "LastAll" }).count, 0);
  assert.deepStrictEqual(mc(F, "pb", "CloseCallHistoryDb", { deviceId: 1 }), { eCode: 0 });
  // the tab toggle replaces the screen and the tab shows again when the screen is entered again
  F.M.show(HOME); ev(F.M, "system", "SelectCallHistory");
  assert.deepStrictEqual(F.M.show("phone/RecentCalls").now[0].params.payload, { recentTab: 1 });
  var r = sendTo(F.M, "phone", "SelectRecentCallsToggle", { recentTab: 2 });
  assert.strictEqual(F.st.phone.recentTab, 2); assert.strictEqual(target(r.now[0]), "phone/RecentCalls");
  assert.deepStrictEqual(r.now[0].params.payload, { recentTab: 2 });
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), HOME);   // replaced, not pushed
  ev(F.M, "system", "SelectCallHistory");
  assert.deepStrictEqual(F.M.show("phone/RecentCalls").now[0].params.payload, { recentTab: 2 });
  assert.strictEqual(sendTo(F.M, "phone", "SelectRecentCallsToggle", { recentTab: 1 }).now[0].params.payload.recentTab, 1);
})();
console.log("phone_connect_history_and_tab");

(function () {
  var F = fresh(); ev(F.M, "system", "SelectPhone");
  assert.strictEqual(F.M.top(), "phone/DialPad");
  sendTo(F.M, "phone", "DialpadUpdateNumericField", { phoneNumber: "5550142" });
  assert.strictEqual(F.st.phone.number, "5550142");
  var r = ev(F.M, "phone", "CallDialpadNumber");
  assert.strictEqual(F.M.top(), "phone/ActiveCall");   // the call is answered at once
  assert.deepStrictEqual(F.st.phone.call, { callId: 1, number: "5550142", type: "ActiveCall", mute: "off" });
  assert.strictEqual(F.st.phone.number, "");
  assert.deepStrictEqual(pl(r.now, "StatusPhoneCall"), { phoneCallStatus: "ActiveCall" });
  var info = { activeCallInfoMsg: { type: "ActiveCall", callId: 1, cmuorphone: "Vehicle", mute: "off", phoneNumber: "5550142", isActive: true } };
  assert.deepStrictEqual(plu(F.M.show("phone/ActiveCall").later, "phone", "ActiveCallInfo"), info);
  // mute flips and wraps back
  assert.strictEqual(plu(ev(F.M, "phone", "SelectMuteCall").now, "phone", "ActiveCallInfo").activeCallInfoMsg.mute, "on");
  assert.strictEqual(F.st.phone.call.mute, "on");
  assert.strictEqual(plu(ev(F.M, "phone", "SelectMuteCall").now, "phone", "ActiveCallInfo").activeCallInfoMsg.mute, "off");
  r = ev(F.M, "phone", "SelectEndCall");
  assert.strictEqual(F.st.phone.call, null); assert.deepStrictEqual(pl(r.now, "StatusPhoneCall"), { phoneCallStatus: "NoCall" });
  assert.strictEqual(F.M.top(), "phone/DialPad");
  assert.strictEqual(F.M.show("phone/ActiveCall").later.length, 0);   // no call, nothing to show
  nofr(ev(F.M, "phone", "SelectMuteCall"), "mute without a call");
  nofr(ev(F.M, "phone", "SelectEndCall"), "end without a call");
  // redial and recent call numbers start a call too
  r = sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0142" });
  assert.strictEqual(F.st.phone.call.number, "555-0142"); assert.strictEqual(F.M.top(), "phone/ActiveCall");
  ev(F.M, "phone", "SelectEndCall");
  sendTo(F.M, "phone", "SystemRedial", { phoneNumber: "555-0123" });
  assert.strictEqual(F.st.phone.call.number, "555-0123");
})();
console.log("phone_dial_and_call");

// a second call, merge, switch, the keypad and the communication menu
(function () {
  function conf(F) { var f = plu(F.M.show(F.M.top()).later, "phone", "ConferenceCallInfo"); return f && f.conferenceCallInfoMsg; }
  function ctxs(r) { return r.now.filter(function (f) { return f.msgType === "ctxtChg"; }).map(target); }
  function back(F) { var f = ev(F.M, "common", "Global.GoBack").now[0]; return f && target(f); }
  var F = fresh(); ev(F.M, "system", "SelectPhone");
  sendTo(F.M, "phone", "DialpadUpdateNumericField", { phoneNumber: "5550142" }); ev(F.M, "phone", "CallDialpadNumber");
  assert.strictEqual(F.M.top(), "phone/ActiveCall");
  // controls that need two calls do nothing with one
  var keep = JSON.stringify(F.st);
  ["SelectMergeCall", "SelectSwitchCall"].forEach(function (id) { nofr(ev(F.M, "phone", id), id); });
  assert.strictEqual(JSON.stringify(F.st), keep);
  // Add call opens the list; its Dial row opens the dial pad; dialling starts the second call in place of the call screen
  assert.deepStrictEqual(ctxs(ev(F.M, "phone", "SelectAddCall")), ["phone/AddCall"]);
  assert.deepStrictEqual(ctxs(ev(F.M, "phone", "SelectDialPad")), ["phone/DialPad"]);
  sendTo(F.M, "phone", "DialpadUpdateNumericField", { phoneNumber: "5550177" });
  var r = ev(F.M, "phone", "CallDialpadNumber");
  assert.deepStrictEqual(ctxs(r), ["phone/ActiveCall2"]); assert.strictEqual(F.M.top(), "phone/ActiveCall2");
  assert.deepStrictEqual(F.st.phone.call2, { callId: 2, number: "5550177" }); assert.strictEqual(F.st.phone.active, 2); assert.strictEqual(F.st.phone.number, "");
  assert.deepStrictEqual(conf(F), { type: "ActiveCall", phoneNumber1: "5550142", phoneNumber2: "5550177", cmuorphone: "Vehicle", mute: "off", isActive1: false, isActive2: true });
  assert.strictEqual(F.M.show("phone/ActiveCall2") && back(F), "phone/DialPad");   // the call screen was replaced; Back goes to where the first call was dialled
  F.M.show("phone/ActiveCall2");
  // a third call is refused
  keep = JSON.stringify(F.st); nofr(sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0142" }), "third call"); assert.strictEqual(JSON.stringify(F.st), keep);
  // switch: the screens replace each other and the flags flip; a second read shows it stuck
  r = ev(F.M, "phone", "SelectSwitchCall");
  assert.deepStrictEqual(ctxs(r), ["phone/ActiveCall1"]); assert.strictEqual(F.M.top(), "phone/ActiveCall1");
  assert.strictEqual(F.st.phone.active, 1); assert.deepStrictEqual([conf(F).isActive1, conf(F).isActive2], [true, false]);
  assert.deepStrictEqual(ctxs(ev(F.M, "phone", "SelectSwitchCall")), ["phone/ActiveCall2"]);
  // mute acts on the pair and answers with the conference info
  r = ev(F.M, "phone", "SelectMuteCall");
  assert.strictEqual(plu(r.now, "phone", "ConferenceCallInfo").conferenceCallInfoMsg.mute, "on"); assert.strictEqual(conf(F).mute, "on");
  assert.strictEqual(plu(F.M.show("system/Communication").later, "system", "StatusPhoneCall").phoneCallStatus, "ActiveCall");
  // the Active Call item opens the screen of the calls up
  F.M.show("system/HomeScreen"); assert.deepStrictEqual(ctxs(ev(F.M, "system", "SelectActiveCall")), ["phone/ActiveCall2"]);
  // merge
  assert.deepStrictEqual(ctxs(ev(F.M, "phone", "SelectMergeCall")), ["phone/ActiveCallMerged"]); assert.strictEqual(F.st.phone.merged, true);
  assert.deepStrictEqual([conf(F).isActive1, conf(F).isActive2], [true, true]);
  nofr(ev(F.M, "phone", "SelectSwitchCall"), "switch when merged"); nofr(ev(F.M, "phone", "SelectMergeCall"), "merge twice");
  assert.strictEqual(F.M.top(), "phone/ActiveCallMerged");
  // ending a merged call ends both
  r = ev(F.M, "phone", "SelectEndCall");
  assert.strictEqual(F.st.phone.call, null); assert.strictEqual(F.st.phone.call2, null); assert.strictEqual(F.st.phone.merged, false);
  assert.deepStrictEqual(pl(r.now, "StatusPhoneCall"), { phoneCallStatus: "NoCall" });
  // two calls, not merged: ending the active one leaves the other as the one call
  F.M.show("system/HomeScreen"); sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0142" });
  ev(F.M, "phone", "SelectAddCall"); ev(F.M, "phone", "SelectRecentCalls"); sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0123" });
  assert.strictEqual(F.M.top(), "phone/ActiveCall2");
  ev(F.M, "phone", "SelectEndCall");
  assert.strictEqual(F.M.top(), "phone/ActiveCall"); assert.strictEqual(F.st.phone.call.number, "555-0142"); assert.strictEqual(F.st.phone.call2, null);
  assert.strictEqual(plu(F.M.show("phone/ActiveCall").later, "phone", "ActiveCallInfo").activeCallInfoMsg.phoneNumber, "555-0142");
  ev(F.M, "phone", "SelectAddCall"); ev(F.M, "phone", "SelectRecentCalls"); sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0123" });
  ev(F.M, "phone", "SelectSwitchCall"); assert.strictEqual(F.M.top(), "phone/ActiveCall1");
  ev(F.M, "phone", "SelectEndCall");   // call 1 ends: call 2 is what remains
  assert.strictEqual(F.st.phone.call.number, "555-0123"); assert.strictEqual(F.M.top(), "phone/ActiveCall");
  ev(F.M, "phone", "SelectEndCall"); assert.strictEqual(F.st.phone.call, null);
})();
console.log("phone_second_call_merge_and_switch");

// the DTMF keypad
(function () {
  var F = fresh(); sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0142" });
  function shown(frames) { var f = plu(frames, "phone", "ShowDtmfDigit"); return f && f.number; }
  ev(F.M, "phone", "SelectDtmfShow");
  assert.strictEqual(F.M.top(), "phone/ActiveCallDTMF"); assert.strictEqual(shown(F.M.show("phone/ActiveCallDTMF").later), undefined);
  assert.strictEqual(shown(sendTo(F.M, "phone", "SelectKeypadDigit", { digit: "5" }).now), "5");
  assert.strictEqual(shown(sendTo(F.M, "phone", "SelectKeypadDigit", { digit: "#" }).now), "5#");
  sendTo(F.M, "phone", "SelectKeypadDigit", { digit: "0" });
  assert.strictEqual(F.st.phone.dtmf, "5#0");
  assert.strictEqual(shown(F.M.show("phone/ActiveCallDTMF").later), "5#0");   // a new entry is told the digits again
  // hide goes back to the call screen, and the keypad opens empty again
  assert.strictEqual(target(ev(F.M, "phone", "SelectDtmfHide").now[0]), "phone/ActiveCall");
  ev(F.M, "phone", "SelectDtmfShow"); assert.strictEqual(F.st.phone.dtmf, ""); assert.strictEqual(shown(F.M.show(F.M.top()).later), undefined);
  // a bad digit, or a digit while no keypad is open, changes nothing
  var keep = JSON.stringify(F.st);
  [undefined, null, {}, { digit: 5 }, { digit: "" }, { digit: "55" }, { digit: "a" }, { digit: "+" }].forEach(function (p) { nofr(sendTo(F.M, "phone", "SelectKeypadDigit", p), JSON.stringify(p)); });
  assert.strictEqual(JSON.stringify(F.st), keep);
  ev(F.M, "phone", "SelectDtmfHide"); nofr(sendTo(F.M, "phone", "SelectKeypadDigit", { digit: "5" }), "no keypad"); nofr(ev(F.M, "phone", "SelectDtmfHide"), "hide without keypad");
  // the keypad of each two-call screen
  sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0123" }); F.M.show("phone/ActiveCall2");
  assert.strictEqual(target(ev(F.M, "phone", "SelectDtmfShow").now[0]), "phone/ActiveCall2DTMF");
  assert.strictEqual(target(ev(F.M, "phone", "SelectDtmfHide").now[0]), "phone/ActiveCall2");
  ev(F.M, "phone", "SelectSwitchCall"); assert.strictEqual(target(ev(F.M, "phone", "SelectDtmfShow").now[0]), "phone/ActiveCall1DTMF"); ev(F.M, "phone", "SelectDtmfHide");
  ev(F.M, "phone", "SelectMergeCall"); assert.strictEqual(target(ev(F.M, "phone", "SelectDtmfShow").now[0]), "phone/ActiveCallMergedDTMF");
  // the length is capped
  for (var i = 0; i < 45; i++) sendTo(F.M, "phone", "SelectKeypadDigit", { digit: "1" });
  assert.strictEqual(F.st.phone.dtmf.length, 40);
  // no call: no keypad
  var G = fresh(); G.M.show("phone/ActiveCall"); nofr(ev(G.M, "phone", "SelectDtmfShow"), "no call");
})();
console.log("phone_dtmf_keypad_shows_digits");

// the communication menu button closes onto the Communication menu, and Back returns to the call
(function () {
  var F = fresh(); sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0142" });
  var r = ev(F.M, "phone", "SelectComMenu");
  assert.strictEqual(target(r.now[0]), "system/Communication"); assert.strictEqual(F.M.top(), "system/Communication");
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), "phone/ActiveCall");
  assert.strictEqual(F.st.phone.call.number, "555-0142");
})();
console.log("phone_com_menu_leaves_no_menu_up");

(function () {
  var F = fresh(); ev(F.M, "system", "SelectPhone");
  var keep = JSON.stringify(F.st), top = F.M.top();
  [undefined, null, {}, { phoneNumber: 5550142 }, { phoneNumber: "abc" }, { phoneNumber: "5550142x" }, { phoneNumber: new Array(32).join("1") }, { phoneNumber: null }].forEach(function (p) {
    nofr(sendTo(F.M, "phone", "DialpadUpdateNumericField", p), "field " + JSON.stringify(p));
  });
  [undefined, null, {}, { phoneNumber: "" }, { phoneNumber: 1 }, { phoneNumber: "call me" }, { phoneNumber: new Array(32).join("5") }].forEach(function (p) {
    ["CallRecent", "SystemRedial"].forEach(function (id) { nofr(sendTo(F.M, "phone", id, p), id + JSON.stringify(p)); });
  });
  nofr(ev(F.M, "phone", "CallDialpadNumber"), "empty dial pad");
  [undefined, null, {}, { recentTab: 0 }, { recentTab: 3 }, { recentTab: "1" }, { recentTab: 1.5 }, { recentTab: null }, { recentTab: -1 }].forEach(function (p) {
    nofr(sendTo(F.M, "phone", "SelectRecentCallsToggle", p), "tab " + JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st), keep); assert.strictEqual(F.M.top(), top);
  // list requests with a bad window or device answer with an error code and change nothing
  [null, {}, { deviceId: 2, limit: 25, offset: 0, category: "LastAll" }, { deviceId: "1", limit: 25, offset: 0, category: "LastAll" },
    { deviceId: 1, limit: -1, offset: 0, category: "LastAll" }, { deviceId: 1, limit: 25, offset: "0", category: "LastAll" },
    { deviceId: 1, limit: 1.5, offset: 0, category: "LastAll" }, { deviceId: 1, limit: 25, offset: -1, category: "LastAll" },
    { deviceId: 1, limit: 25, offset: 0, category: "Bogus" }].forEach(function (p) {
    assert.notStrictEqual(mc(F, "pb", "GetCallHistory", p).eCode, 0, JSON.stringify(p));
  });
  assert.notStrictEqual(mc(F, "pb", "OpenCallHistoryDb", { deviceId: 2 }).eCode, 0);
  assert.strictEqual(JSON.stringify(F.st), keep);
  F.st.phone.calls = []; assert.strictEqual(mc(F, "pb", "GetCallHistory", { deviceId: 1, limit: 25, offset: 0, category: "LastAll" }).totalCount, 0);
})();
console.log("phone_bad_input_keeps_state");

// contacts
(function () {
  var F = fresh(), c = F.M.connect().now;
  assert.deepStrictEqual(pl(c, "PhoneConnectionStatus"), { phoneStatus: { phoneConnStatus: "CONNECTED", deviceId: 1 } });
  assert.strictEqual(F.M.show("contacts/Contacts").later.filter(function (f) { return f.msgId === "PhoneConnectionStatus"; }).length, 0);
  assert.deepStrictEqual(mc(F, "pb", "OpenContactsDb", { deviceId: 1 }), { eCode: 0 });
  var ix = mc(F, "pb", "GetContactsIndex", { deviceId: 1, filter: "All" }), at = { M: 0, R: 1, T: 2, W: 3 };
  assert.deepStrictEqual(ix, { eCode: 0, count: 26, indexList: "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(function (l) { return { label: l, index: at[l] === undefined ? -1 : at[l] }; }) });
  var q = { deviceId: 1, limit: 25, offset: 0, ctoType: "ThumbnailImage", sort: "Name", filter: "All" }, l = mc(F, "pb", "GetContacts", q);
  assert.deepStrictEqual(l, { eCode: 0, totalCount: 4, count: 4, offset: 0, contacts: [
    { displayName: "Marlow Fenn", contactId: 1, ctoPath: "", dbSeqNo: 0 }, { displayName: "Rowan Pike", contactId: 2, ctoPath: "", dbSeqNo: 0 },
    { displayName: "Tessa Quill", contactId: 3, ctoPath: "", dbSeqNo: 0 }, { displayName: "Wren Ashby", contactId: 4, ctoPath: "", dbSeqNo: 0 }] });
  q.filter = "Calls"; assert.deepStrictEqual(mc(F, "pb", "GetContacts", q).contacts.map(function (x) { return x.contactId; }), [1, 2, 3]);   // those in the call history
  q.filter = "All"; q.offset = 3; q.limit = 2; l = mc(F, "pb", "GetContacts", q);
  assert.deepStrictEqual([l.count, l.totalCount, l.offset, l.contacts[0].contactId], [1, 4, 3, 4]);
  q.offset = 9; l = mc(F, "pb", "GetContacts", q); assert.deepStrictEqual([l.eCode, l.count, l.totalCount], [0, 0, 4]);
  assert.deepStrictEqual(mc(F, "pb", "GetContactDetails", { deviceId: 1, contactId: 3, ctoType: "ThumbnailImage", region: "Other" }), {
    eCode: 0, displayName: "Tessa Quill", contactId: 3, numbers: [{ number: "555-0123", category: "Mobile" }], orderId: 3, ctoPath: "", dbSeqNo: 0,
    address: { street: "12 Quay Lane", city: "Harbor Point", region: "Coastshire", country: "Examplia", zipcode: "00000" } });
  assert.strictEqual(mc(F, "pb", "GetContactDetails", { deviceId: 1, contactId: 2, ctoType: "ThumbnailImage", region: "Other" }).numbers.length, 2);
  assert.strictEqual(mc(F, "pb", "GetContactDetails", { deviceId: 1, contactId: 1, ctoType: "ThumbnailImage", region: "Other" }).address, undefined);
  // the number match ignores punctuation
  var m = mc(F, "pb", "GetContactByMatchedNumber", { deviceId: 1, number: "5550142", ctoType: "ThumbnailImage" });
  assert.deepStrictEqual(m, { eCode: 0, contacts: [{ contactId: 2, displayName: "Rowan Pike", ctoPath: "", dbSeqNo: 0, numbers: [{ number: "555-0142", category: "Mobile" }, { number: "555-0155", category: "Work" }] }] });
  assert.notStrictEqual(mc(F, "pb", "GetContactByMatchedNumber", { deviceId: 1, number: "555-0199", ctoType: "ThumbnailImage" }).eCode, 0);
  assert.deepStrictEqual(mc(F, "pb", "FreeContactObjectsByIds", { deviceId: 1, ids: [1] }), { eCode: 0 });
  assert.deepStrictEqual(mc(F, "pb", "CloseContactsDb", { deviceId: 1 }), { eCode: 0 });
})();
console.log("contacts_connect_and_lists");

(function () {
  var F = fresh(); ev(F.M, "system", "SelectContacts");
  assert.strictEqual(F.M.top(), "contacts/Contacts");
  var r = sendTo(F.M, "contacts", "BrowseContactName", { contactDetails: { contactName: "Tessa Quill", id: 3 } });
  assert.strictEqual(F.st.contacts.selected, 3); assert.strictEqual(F.M.top(), "contacts/ContactDetails");
  assert.deepStrictEqual(pl(F.M.show("contacts/ContactDetails").later, "SendContactId"), { contactId: 3 });
  ev(F.M, "common", "Global.GoBack");
  sendTo(F.M, "contacts", "BrowseContactName", { contactDetails: { contactName: "Marlow Fenn", id: 1 } });   // entering again shows the new contact
  assert.deepStrictEqual(pl(F.M.show("contacts/ContactDetails").later, "SendContactId"), { contactId: 1 });
  // a number on the details screen starts a call answered at once
  r = sendTo(F.M, "contacts", "SelectPhoneNumber", { phoneNumber: "555-0108" });
  assert.strictEqual(F.M.top(), "phone/ActiveCall"); assert.strictEqual(F.st.phone.call.number, "555-0108");
  assert.strictEqual(target(ev(fresh().M, "contacts", "ImportContacts").now[0]), "contacts/EditContacts");
  // the import flow is covered by contacts_import_moves_contacts_cancel_backs_out
})();
console.log("contacts_details_call_and_import");

(function () {
  var F = fresh(); ev(F.M, "system", "SelectContacts");
  var keep = JSON.stringify(F.st), top = F.M.top();
  [undefined, null, {}, { contactDetails: null }, { contactDetails: {} }, { contactDetails: { id: 0 } }, { contactDetails: { id: 5 } }, { contactDetails: { id: "3" } },
    { contactDetails: { id: -1 } }, { contactDetails: { id: 1.5 } }].forEach(function (p) {
    nofr(sendTo(F.M, "contacts", "BrowseContactName", p), "browse " + JSON.stringify(p));
  });
  [undefined, null, {}, { phoneNumber: "" }, { phoneNumber: 5 }, { phoneNumber: "x" }].forEach(function (p) {
    nofr(sendTo(F.M, "contacts", "SelectPhoneNumber", p), "number " + JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st), keep); assert.strictEqual(F.M.top(), top);
  [null, {}, { deviceId: 2, limit: 25, offset: 0, ctoType: "ThumbnailImage", sort: "Name", filter: "All" },
    { deviceId: 1, limit: -1, offset: 0, ctoType: "ThumbnailImage", sort: "Name", filter: "All" },
    { deviceId: 1, limit: 25, offset: "0", ctoType: "ThumbnailImage", sort: "Name", filter: "All" },
    { deviceId: 1, limit: 25, offset: 0, ctoType: "ThumbnailImage", sort: "Name", filter: "Bogus" }].forEach(function (p) {
    assert.notStrictEqual(mc(F, "pb", "GetContacts", p).eCode, 0, JSON.stringify(p));
  });
  [null, {}, { deviceId: 2 }, { deviceId: 1, contactId: 0 }, { deviceId: 1, contactId: 9 }, { deviceId: 1, contactId: "1" }].forEach(function (p) {
    assert.notStrictEqual(mc(F, "pb", "GetContactDetails", p).eCode, 0, JSON.stringify(p));
  });
  [null, {}, { deviceId: 1, number: 5 }, { deviceId: 1, number: "" }, { deviceId: 2, number: "5550142" }].forEach(function (p) {
    assert.notStrictEqual(mc(F, "pb", "GetContactByMatchedNumber", p).eCode, 0, JSON.stringify(p));
  });
  assert.notStrictEqual(mc(F, "pb", "GetContactsIndex", { deviceId: 2 }).eCode, 0);
  assert.notStrictEqual(mc(F, "pb", "OpenContactsDb", { deviceId: 2 }).eCode, 0);
  assert.strictEqual(JSON.stringify(F.st), keep);
  F.st.contacts.contacts = []; var e = mc(F, "pb", "GetContacts", { deviceId: 1, limit: 25, offset: 0, ctoType: "ThumbnailImage", sort: "Name", filter: "All" });
  assert.deepStrictEqual([e.eCode, e.totalCount, e.count], [0, 0, 0]);
  assert.strictEqual(mc(F, "pb", "GetContactsIndex", { deviceId: 1 }).indexList[0].index, -1);
})();
console.log("contacts_bad_input_keeps_state");

// sms
function smsList(F) { return sdk(F, "GetMessageList", { connection_in: 1, context_in: 0, filter: { instanceID: 10, sender: { typeMask: 0, contactID: 0 } }, request_type: 1 }); }
(function () {
  var F = fresh(), c = F.M.connect().now;
  assert.deepStrictEqual(pl(c, "AutoDownloadStatus"), { Status: false });
  assert.deepStrictEqual(plu(c, "sms", "NotificationPayload"), { notifyPayload: { NotificationType: "NOTIFICATION_TYPE_MAP_CONNECTED" } });
  assert.deepStrictEqual(pl(c, "DownloadedMessagesPayload"), { messageList: { instanceID: 10, sender: { typeMask: 0, contactID: 0 } } });
  assert.deepStrictEqual(sdk(F, "Connect", { context_in: 0, client_type_in: 1, callbacks_in: 0 }), { msgType: "methodResponse", params: { status: 100, connection: 1 } });
  var l = smsList(F);
  assert.strictEqual(l.msgType, "methodResponse");
  assert.deepStrictEqual(l.params, { status: 100, message_list: { totalMessagesCount: 3, newMessagesAvailable: false, messages: [
    { id: 1, sender: "Rowan Pike", senderPhotoPath: "", datetime: 1767265800, status: 1 },
    { id: 2, sender: "Tessa Quill", senderPhotoPath: "", datetime: 1767182400, status: 0 },
    { id: 3, sender: "Marlow Fenn", senderPhotoPath: "", datetime: 1767009600, status: 0 }] } });
  // opening a message marks it read; the list and the unread counter show it
  ev(F.M, "system", "SelectSms"); assert.strictEqual(F.M.top(), "sms/SMSInbox");
  var r = sendTo(F.M, "sms", "SelectConversation", { conversation: 1 });
  assert.strictEqual(F.M.top(), "sms/SMSMessageDetail"); assert.strictEqual(F.st.sms.messages[0].status, 0);
  assert.deepStrictEqual(pl(F.M.show("sms/SMSMessageDetail").later, "SelectConversationPayload"), { messageDisplay: {
    instance: { instanceID: 10 }, datetime: 1767265800, sender: { name: "Rowan Pike", senderPhotoPath: "" }, hasAttachments: false,
    body: F.st.sms.messages[0].body, OPTION_Play: false, OPTION_Reply: true, OPTION_Delete: true, OPTION_Call: true, isFirst: true, isLast: true } });
  assert.strictEqual(smsList(F).params.message_list.messages[0].status, 0);
  assert.strictEqual(pl(F.M.show("system/Communication").later, "StatusUpdateNotifications").messageCounts.countSMS, 0);
  sendTo(F.M, "sms", "SelectConversation", { conversation: 3 });   // the last id of the list
  assert.deepStrictEqual(pl(F.M.show("sms/SMSMessageDetail").later, "SelectConversationPayload").messageDisplay.sender.name, "Marlow Fenn");
  // the update row ends its Updating state by repeating the downloaded-messages message and changes nothing
  var keep = JSON.stringify(F.st);
  assert.deepStrictEqual(pl(ev(F.M, "sms", "ImportMessages").now, "DownloadedMessagesPayload"), { messageList: { instanceID: 10, sender: { typeMask: 0, contactID: 0 } } });
  // the continue-message control is not emulated
  ["SelectContinueTextMessage"].forEach(function (id) { nofr(ev(F.M, "sms", id), id); });
  assert.strictEqual(JSON.stringify(F.st), keep);
  F.st.sms.messages = []; assert.deepStrictEqual(smsList(F).params.message_list, { messages: [], totalMessagesCount: 0, newMessagesAvailable: false });
})();
console.log("sms_connect_list_and_detail");

// the Notifications list: the unread sms and email messages, each opening its detail screen and leaving the list
(function () {
  var F = fresh();
  function newList() { return sdk(F, "GetNewMessagesList", { connection_in: 1, context_in: 0, request_type: 3 }); }
  function counts() { var c = pl(F.M.show("system/Communication").later, "StatusUpdateNotifications").messageCounts; F.M.show(F.M.top()); return c; }
  ev(F.M, "system", "SelectCommunication");
  var r = ev(F.M, "system", "SelectNotifications");
  assert.strictEqual(target(r.now[0]), "system/NotificationList"); assert.strictEqual(F.M.top(), "system/NotificationList");
  assert.deepStrictEqual(newList().params, { status: 100, message_list: { messages: [
    { id: 1, sender: "Rowan Pike", datetime: 1767265800, clientType: 2 },
    { id: 1, sender: "Harbor Library", datetime: 1767262200, clientType: 1, instance: "Harbor Mail" }] } });
  assert.strictEqual(sdk(F, "Disconnect", { connection_in: 1, context_in: 0 }).msgType, "methodResponse");
  // an email row: read, shown on the email detail screen; the list is read again and holds one row less
  r = sendTo(F.M, "system", "SelectMessageEmail", { messageId: 1 });
  assert.strictEqual(target(r.now[0]), "email/EmailMessageDetail"); assert.strictEqual(F.M.top(), "email/EmailMessageDetail");
  assert.strictEqual(F.st.email.messages[0].status, 0); assert.strictEqual(F.st.email.selected, 1);
  assert.strictEqual(pl(F.M.show("email/EmailMessageDetail").later, "SelectEmailItemPayload").message_display.sender.name, "Harbor Library");
  assert.deepStrictEqual(newList().params.message_list.messages.map(function (m) { return m.sender; }), ["Rowan Pike"]);
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), "system/NotificationList");
  // an sms row
  r = sendTo(F.M, "system", "SelectMessageSMS", { messageId: 1 });
  assert.strictEqual(F.M.top(), "sms/SMSMessageDetail"); assert.strictEqual(F.st.sms.messages[0].status, 0);
  assert.strictEqual(pl(F.M.show("sms/SMSMessageDetail").later, "SelectConversationPayload").messageDisplay.sender.name, "Rowan Pike");
  assert.deepStrictEqual(newList(), { msgType: "methodResponse", params: { status: 107 } });
  assert.deepStrictEqual(counts(), { countEmail: 0, countSMS: 0 });
  // an id that is not a message, and bad requests, change nothing
  var keep = JSON.stringify(F.st), top = F.M.top();
  [undefined, null, {}, { messageId: 0 }, { messageId: 9 }, { messageId: "1" }].forEach(function (p) {
    nofr(sendTo(F.M, "system", "SelectMessageSMS", p), "sms " + JSON.stringify(p)); nofr(sendTo(F.M, "system", "SelectMessageEmail", p), "email " + JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st), keep); assert.strictEqual(F.M.top(), top);
  [undefined, null, {}, { connection_in: 1, request_type: 1 }, { request_type: 3 }].forEach(function (p) {
    assert.strictEqual(sdk(F, "GetNewMessagesList", p).msgType, "methodErrorResponse", JSON.stringify(p));
  });
  assert.strictEqual(sdk(F, "Disconnect", null).msgType, "methodErrorResponse");
})();
console.log("notification_list_rows_open_and_leave_the_list");

// calling the sender from a message detail screen
(function () {
  var F = fresh();
  ev(F.M, "system", "SelectSms"); sendTo(F.M, "sms", "SelectConversation", { conversation: 2 });   // Tessa Quill, one number
  assert.strictEqual(F.st.phone.call, null);
  var r = ev(F.M, "sms", "CallPhoneNumber");
  assert.strictEqual(F.M.top(), "phone/ActiveCall"); assert.strictEqual(target(r.now.filter(function (f) { return f.msgType === "ctxtChg"; })[0]), "phone/ActiveCall");
  assert.strictEqual(plu(r.now, "system", "StatusPhoneCall").phoneCallStatus, "ActiveCall");
  assert.strictEqual(F.st.phone.call.number, "555-0123"); assert.strictEqual(F.st.phone.call.type, "ActiveCall");
  assert.deepStrictEqual(plu(F.M.show("phone/ActiveCall").later, "phone", "ActiveCallInfo").activeCallInfoMsg, { type: "ActiveCall", callId: 1, cmuorphone: "Vehicle", mute: "off", phoneNumber: "555-0123", isActive: true });
  // ending the call returns to the message
  var keep;
  ev(F.M, "phone", "SelectEndCall"); assert.strictEqual(F.M.top(), "sms/SMSMessageDetail"); assert.strictEqual(F.st.phone.call, null);
  // a sender that is not a contact: no call, and the button is off
  F.st.sms.messages[1].sender = "Nobody Known"; keep = JSON.stringify(F.st);
  nofr(ev(F.M, "sms", "CallPhoneNumber"), "unknown sender"); assert.strictEqual(JSON.stringify(F.st), keep);
  assert.strictEqual(plu(F.M.show("sms/SMSMessageDetail").later, "sms", "SelectConversationPayload").messageDisplay.OPTION_Call, false);
  // email: the sender Wren Ashby (message 2) is a contact, Harbor Library (message 1) is not
  var G = fresh();
  function sendr(id) { sendTo(G.M, "email", "SelectEmailItem", { emailItem: id }); return plu(G.M.show("email/EmailMessageDetail").later, "email", "SelectEmailItemPayload").message_display.sender; }
  assert.deepStrictEqual(sendr(1), { name: "Harbor Library" });
  nofr(ev(G.M, "email", "SelectCall"), "no number"); assert.strictEqual(G.st.phone.call, null);
  assert.deepStrictEqual(sendr(2), { name: "Wren Ashby", addressList: { count: 2 } });
  r = ev(G.M, "email", "SelectCall");
  assert.strictEqual(G.M.top(), "phone/ActiveCall"); assert.strictEqual(G.st.phone.call.number, "555-0166");
  assert.strictEqual(plu(G.M.show("phone/ActiveCall").later, "phone", "ActiveCallInfo").activeCallInfoMsg.phoneNumber, "555-0166");
  ev(G.M, "common", "Global.GoBack"); assert.strictEqual(G.M.top(), "email/EmailMessageDetail");
  // with a call up, the message call is the second call and Back returns to the message
  ev(G.M, "phone", "SelectEndCall"); G.M.show("system/HomeScreen"); sendTo(G.M, "phone", "CallRecent", { phoneNumber: "555-0142" });
  G.M.show("email/EmailMessageDetail"); ev(G.M, "email", "SelectCall");
  assert.strictEqual(G.M.top(), "phone/ActiveCall2"); assert.strictEqual(G.st.phone.call2.number, "555-0166"); assert.strictEqual(G.st.phone.call.number, "555-0142");
  assert.strictEqual(target(ev(G.M, "common", "Global.GoBack").now[0]), "email/EmailMessageDetail");
})();
console.log("message_call_starts_outgoing_call");

(function () {
  var F = fresh(); ev(F.M, "system", "SelectSms"); var keep = JSON.stringify(F.st), top = F.M.top();
  [undefined, null, {}, { conversation: 0 }, { conversation: 4 }, { conversation: -1 }, { conversation: "1" }, { conversation: 1.5 }, { conversation: null }].forEach(function (p) {
    nofr(sendTo(F.M, "sms", "SelectConversation", p), "conversation " + JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st), keep); assert.strictEqual(F.M.top(), top);
  [undefined, null, {}, { filter: null }, { filter: {} }, { filter: { instanceID: "10" } }, { filter: { instanceID: 99 } }, { filter: { instanceID: 0 } }].forEach(function (p) {
    assert.strictEqual(sdk(F, "GetMessageList", p).msgType, "methodErrorResponse", JSON.stringify(p));
  });
  assert.strictEqual(sdk(F, "Connect", null).msgType, "methodErrorResponse");
  assert.strictEqual(JSON.stringify(F.st), keep);
})();
console.log("sms_bad_input_keeps_state");

// btpairing
(function () {
  var F = fresh(), c = F.M.connect().now;
  assert.deepStrictEqual(pl(c, "BTStatusAndList"), { pairedDeviceList: { status: 1, listItem: [
    { itemLabel: "Pocket Phone", status: 1, connect_disconnect_Success: 3, isDeviceConnectedToCarPlay: false },
    { itemLabel: "Spare Phone", status: 0, connect_disconnect_Success: 0, isDeviceConnectedToCarPlay: false }] } });
  assert.deepStrictEqual(pl(c, "BatteryStatus"), { currValue: 4, PhoneBatteryStatusAvailable: true });
  assert.deepStrictEqual(pl(c, "SignalStrengthStatus"), { signalStrengthValue: 4 });
  assert.deepStrictEqual(c.filter(function (f) { return f.uiaId === "btpairing" && f.msgId === "DeviceInfo"; }).map(function (f) { return f.params.payload; }), [{ DeviceInfoMsg: { deviceName: "Harbor Head Unit", deviceAddr: "00:00:5E:00:53:01" } }]);   // the head unit name and address, once per page
  assert.strictEqual(F.M.show("btpairing/BTConnectionManager").later.filter(function (f) { return f.msgId === "BTStatusAndList"; }).length, 0);
  ev(F.M, "syssettings", "SelectBluetooth"); assert.strictEqual(F.M.top(), "btpairing/BTConnectionManager");
  var r = ev(F.M, "btpairing", "ToggleBluetoothOff");
  assert.strictEqual(F.st.btpairing.enabled, false); assert.strictEqual(pl(r.now, "BTStatusAndList").pairedDeviceList.status, 0);
  assert.strictEqual(pl(F.M.connect().now, "BTStatusAndList").pairedDeviceList.status, 0);   // a reconnecting page gets the new status
  assert.strictEqual(pl(ev(F.M, "btpairing", "ToggleBluetoothOff").now, "BTStatusAndList").pairedDeviceList.status, 0);   // already off
  assert.strictEqual(pl(ev(F.M, "btpairing", "ToggleBluetoothOn").now, "BTStatusAndList").pairedDeviceList.status, 1);
  assert.strictEqual(F.st.btpairing.enabled, true);
  // the first screens of the other flows
  assert.strictEqual(target(ev(F.M, "btpairing", "SelectBluetoothSettings").now[0]), "btpairing/BluetoothSettings");
  ev(F.M, "common", "Global.GoBack");
  assert.strictEqual(target(ev(F.M, "btpairing", "AddNewDevice").now[0]), "btpairing/Discoverable");
  assert.deepStrictEqual(pl(F.M.show("btpairing/Discoverable").later, "Connect"), { code: "123456" });   // a made-up passkey
  // the connect and delete controls only act on the screen that has them
  var keep = JSON.stringify(F.st);
  ["SelectPhoneAndAudio", "SelectPhoneOnly", "SelectAudioOnly", "SelectDisconnect", "RemovePairedDevice", "SelectAllDevices"].forEach(function (id) { nofr(ev(F.M, "btpairing", id), id); });
  assert.strictEqual(JSON.stringify(F.st), keep);
  F.st.btpairing.devices = [];
  assert.deepStrictEqual(pl(F.M.connect().now, "BTStatusAndList").pairedDeviceList.listItem, []);
  assert.strictEqual(pl(F.M.connect().now, "BatteryStatus").PhoneBatteryStatusAvailable, false);   // no phone, no levels
})();
console.log("btpairing_connect_toggle_and_first_screens");

// btpairing: the connection type of a device sticks, a disconnect and the removals change the lists, and the phone link follows
(function () {
  var F = fresh(), r;
  function items(Fx) { return plu(Fx.M.connect().now, "btpairing", "BTStatusAndList").pairedDeviceList.listItem; }   // a reconnecting page: the list as the stock builder reads it
  function pair(Fx) { return items(Fx).map(function (i) { return i.status + "/" + i.connect_disconnect_Success; }).join(" "); }
  function open(Fx, name) { if (Fx.M.top() !== "btpairing/BTConnectionManager") ev(Fx.M, "syssettings", "SelectBluetooth"); return sendTo(Fx.M, "btpairing", "SelectDevice", { deviceName: name }); }
  assert.strictEqual(pair(F), "1/3 0/0");
  // the spare phone: ConnectionType gets its own rows
  r = open(F, "Spare Phone");
  assert.strictEqual(F.M.top(), "btpairing/ConnectionType");
  assert.deepStrictEqual(plu(r.now, "btpairing", "CurrentDisplayedDevice"), { CurrentDeviceId: 1 });
  assert.deepStrictEqual(ef(r.now, "btpairing", "ConnectionType")[0], { audiophoneconnect: { connectionDeviceId: 1, connected: false, phoneSupported: true, audioSupported: true } });
  assert.deepStrictEqual(ef(r.now, "btpairing", "ConnectedProfile")[0], { audiophone: { connectionDeviceId: 1, audio: false, phone: false } });
  assert.strictEqual(F.st.btpairing.current, "Spare Phone");
  nofr(ev(F.M, "btpairing", "SelectDisconnect"), "nothing to disconnect");
  // phone only: the choice sticks, the other phone is disconnected, the levels and the phone link follow the spare phone
  r = ev(F.M, "btpairing", "SelectPhoneOnly");
  assert.strictEqual(F.M.top(), "btpairing/ConnectionType");
  assert.strictEqual(pair(F), "0/0 1/1");
  assert.deepStrictEqual(ef(r.now, "btpairing", "ConnectedProfile")[1], { audiophone: { connectionDeviceId: 1, audio: false, phone: true } });
  assert.deepStrictEqual(ef(r.now, "btpairing", "ConnectionType")[1].audiophoneconnect.connected, true);
  assert.deepStrictEqual(ef(r.now, "btpairing", "ConnectedProfile")[0], { audiophone: { connectionDeviceId: 0, audio: false, phone: false } });
  assert.deepStrictEqual(plu(r.now, "btpairing", "BatteryStatus"), { currValue: 3, PhoneBatteryStatusAvailable: true });
  assert.deepStrictEqual(plu(F.M.connect().now, "btpairing", "SignalStrengthStatus"), { signalStrengthValue: 2 });
  assert.deepStrictEqual(plu(F.M.connect().now, "favorites", "PhoneStatus"), { phoneStatus: "Connected", phoneDeviceID: 1 });
  // audio only: no phone link any more
  r = ev(F.M, "btpairing", "SelectAudioOnly");
  assert.strictEqual(pair(F), "0/0 1/2"); assert.strictEqual(F.st.btpairing.devices[1].connection, 2);
  assert.deepStrictEqual(plu(r.now, "btpairing", "BatteryStatus"), { currValue: -1, PhoneBatteryStatusAvailable: false });
  assert.deepStrictEqual(plu(r.now, "favorites", "PhoneStatus"), { phoneStatus: "Disconnected", phoneDeviceID: 1 });
  r = ev(F.M, "btpairing", "SelectPhoneAndAudio");
  assert.strictEqual(pair(F), "0/0 1/3");
  assert.deepStrictEqual(plu(r.now, "favorites", "PhoneStatus"), { phoneStatus: "Connected", phoneDeviceID: 1 });
  // disconnect: stays on ConnectionType, which now builds a disabled Disconnect row (connected false)
  r = ev(F.M, "btpairing", "SelectDisconnect");
  assert.strictEqual(pair(F), "0/0 0/0"); assert.strictEqual(F.M.top(), "btpairing/ConnectionType");
  assert.strictEqual(ef(r.now, "btpairing", "ConnectionType")[1].audiophoneconnect.connected, false);
  assert.deepStrictEqual(plu(r.now, "phone", "PbConnectStatus"), { connStatus: "noDevice", deviceId: 1 });
  nofr(ev(F.M, "btpairing", "SelectDisconnect"), "already disconnected");
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), "btpairing/BTConnectionManager");   // the screen is escapable
  // the controls need the screen and a known device
  nofr(ev(F.M, "btpairing", "SelectPhoneOnly"), "device list");
  nofr(sendTo(F.M, "btpairing", "RemovePairedDevice", { deviceName: "Spare Phone" }), "device list");
  assert.strictEqual(F.st.btpairing.devices.length, 2);
  // remove the device ConnectionType shows: the list loses it and the device list is the screen
  open(F, "Pocket Phone"); ev(F.M, "btpairing", "SelectPhoneAndAudio");
  [undefined, {}, { deviceName: "" }, { deviceName: "Nobody" }, { deviceName: 5 }].forEach(function (p) { nofr(sendTo(F.M, "btpairing", "RemovePairedDevice", p), JSON.stringify(p)); });
  assert.strictEqual(F.M.top(), "btpairing/ConnectionType");
  r = sendTo(F.M, "btpairing", "RemovePairedDevice", { deviceName: "Pocket Phone" });
  assert.strictEqual(target(r.now.filter(function (f) { return f.ctxtId; })[0]), "btpairing/BTConnectionManager");
  assert.deepStrictEqual(plu(r.now, "btpairing", "BTStatusAndList").pairedDeviceList.listItem.map(function (i) { return i.itemLabel; }), ["Spare Phone"]);
  assert.strictEqual(F.M.top(), "btpairing/BTConnectionManager"); assert.deepStrictEqual(items(F).map(function (i) { return i.itemLabel; }), ["Spare Phone"]);
  assert.deepStrictEqual(plu(r.now, "favorites", "PhoneStatus"), { phoneStatus: "Disconnected", phoneDeviceID: 1 });
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), HOME);   // ConnectionType is off the Back stack
})();
console.log("btpairing_connection_choice_disconnect_and_remove_stick");

(function () {
  var F = fresh(), r;
  function names(Fx) { return plu(Fx.M.connect().now, "btpairing", "BTStatusAndList").pairedDeviceList.listItem.map(function (i) { return i.itemLabel; }); }
  function toDelete(Fx) { ev(Fx.M, "syssettings", "SelectBluetooth"); ev(Fx.M, "btpairing", "SelectBluetoothSettings"); return ev(Fx.M, "btpairing", "RemoveDevice"); }
  r = toDelete(F);
  assert.strictEqual(F.M.top(), "btpairing/DeleteWhichDevice");
  // the list msg arrives once the screen is up: the rows of the delete list come from it
  assert.deepStrictEqual(plu(F.M.show("btpairing/DeleteWhichDevice").later, "btpairing", "BTStatusAndList").pairedDeviceList.listItem.map(function (i) { return i.itemLabel; }), ["Pocket Phone", "Spare Phone"]);
  nofr(sendTo(F.M, "btpairing", "SelectDevice", { deviceName: "Nobody" }), "unknown device");
  assert.strictEqual(F.st.btpairing.devices.length, 2);
  // one device: removed, the list stays and shows the rest
  r = sendTo(F.M, "btpairing", "SelectDevice", { deviceName: "Spare Phone" });
  assert.strictEqual(F.M.top(), "btpairing/DeleteWhichDevice");
  assert.deepStrictEqual(plu(r.now, "btpairing", "BTStatusAndList").pairedDeviceList.listItem.map(function (i) { return i.itemLabel; }), ["Pocket Phone"]);
  assert.deepStrictEqual(names(F), ["Pocket Phone"]);
  assert.strictEqual(F.st.btpairing.devices.length, 1);
  assert.strictEqual(plu(F.M.connect().now, "favorites", "PhoneStatus").phoneStatus, "Connected");   // the phone that stays is still connected
  // all devices: the list is empty and the device list is the screen
  r = ev(F.M, "btpairing", "SelectAllDevices");
  assert.strictEqual(F.M.top(), "btpairing/BTConnectionManager");
  assert.deepStrictEqual(names(F), []); assert.deepStrictEqual(F.st.btpairing.devices, []);
  assert.deepStrictEqual(plu(r.now, "btpairing", "BatteryStatus"), { currValue: -1, PhoneBatteryStatusAvailable: false });
  assert.strictEqual(plu(r.now, "phone", "DbGreyOut").CallHistoryDb, true);
  nofr(ev(F.M, "btpairing", "SelectAllDevices"), "not on the delete list");
  // with nothing left the delete list has only its disabled row, and Back leaves it
  ev(F.M, "btpairing", "SelectBluetoothSettings"); ev(F.M, "btpairing", "RemoveDevice");
  nofr(ev(F.M, "btpairing", "SelectAllDevices"), "nothing to remove");
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), "btpairing/BluetoothSettings");
  // the removal of the only phone of a page already open: the apps that need a phone are told
  F = fresh(); toDelete(F);
  r = sendTo(F.M, "btpairing", "SelectDevice", { deviceName: "Pocket Phone" });
  assert.deepStrictEqual(plu(r.now, "contacts", "PhoneConnectionStatus"), { phoneStatus: { phoneConnStatus: "DISCONNECTED", deviceId: 1 } });
})();
console.log("btpairing_delete_one_or_all_devices");

// the pair code: a typed code of 4 to 6 digits is the new passkey, anything else leaves it; the dial pad is left either way
(function () {
  function enter(F) { ev(F.M, "syssettings", "SelectBluetooth"); ev(F.M, "btpairing", "SelectBluetoothSettings"); ev(F.M, "btpairing", "ChangePairCode"); assert.strictEqual(F.M.top(), "btpairing/ChangePairCode"); }
  var F = fresh(), r;
  enter(F);
  r = sendTo(F.M, "btpairing", "ChangePairCodeYes", { input: "4321" });
  assert.strictEqual(target(r.now[0]), "btpairing/BluetoothSettings"); assert.strictEqual(F.st.btpairing.passkey, "4321");
  assert.deepStrictEqual(plu(F.M.show("btpairing/Discoverable").later, "btpairing", "Connect"), { code: "4321" });   // the next pairing shows it
  ["1234567", "123", "12ab", "12 34", "", 1234, null, undefined].forEach(function (v) {
    F = fresh(); enter(F);
    sendTo(F.M, "btpairing", "ChangePairCodeYes", { input: v });
    assert.strictEqual(F.M.top(), "btpairing/BluetoothSettings", String(v)); assert.strictEqual(F.st.btpairing.passkey, "123456", String(v));
  });
  F = fresh(); enter(F); assert.strictEqual(target(ev(F.M, "btpairing", "ChangePairCodeYes").now[0]), "btpairing/BluetoothSettings");
  nofr(sendTo(fresh().M, "btpairing", "ChangePairCodeYes", { input: "4321" }), "not on the dial pad");
})();
console.log("btpairing_pair_code_typed_or_kept");

// the stock page drops a CurrentDisplayedDevice of 0, so it is never sent: the first device is filed under the id the page holds
(function () {
  var F = fresh(), r;
  function open(name) { if (F.M.top() !== "btpairing/BTConnectionManager") ev(F.M, "syssettings", "SelectBluetooth"); return sendTo(F.M, "btpairing", "SelectDevice", { deviceName: name }); }
  function ids(fr, id) { return fr.filter(function (f) { return f.msgId === id; }).map(function (f) { return f.params.payload; }); }
  r = open("Pocket Phone");   // position 0 on a fresh page: the page holds 0 already
  assert.deepStrictEqual(ids(r.now, "CurrentDisplayedDevice"), []);
  assert.strictEqual(ids(r.now, "ConnectionType")[0].audiophoneconnect.connectionDeviceId, 0);
  ev(F.M, "common", "Global.GoBack");
  r = open("Spare Phone");
  assert.deepStrictEqual(ids(r.now, "CurrentDisplayedDevice"), [{ CurrentDeviceId: 1 }]);
  ev(F.M, "common", "Global.GoBack");
  r = open("Pocket Phone");   // the page still holds 1: no 0 goes out, the rows of position 0 come under id 1
  assert.deepStrictEqual(ids(r.now, "CurrentDisplayedDevice"), []);
  assert.deepStrictEqual(ids(r.now, "ConnectionType")[0], { audiophoneconnect: { connectionDeviceId: 1, connected: true, phoneSupported: true, audioSupported: true } });
  assert.deepStrictEqual(ids(r.now, "ConnectedProfile")[0], { audiophone: { connectionDeviceId: 1, audio: true, phone: true } });
  r = ev(F.M, "btpairing", "SelectAudioOnly");   // a change refreshes the open device under the held id as well
  assert.deepStrictEqual(ids(r.now, "ConnectedProfile").pop(), { audiophone: { connectionDeviceId: 1, audio: true, phone: false } });
  r.now.forEach(function (f) { if (f.msgId === "CurrentDisplayedDevice") assert.notStrictEqual(f.params.payload.CurrentDeviceId, 0); });
  F.M.connect();   // a new page caches 0 again
  assert.strictEqual(F.st.btpairing.held, 0);
})();
console.log("btpairing_first_device_is_filed_under_the_id_the_page_holds");

// M10: the phone link follows state.btpairing; the default is a paired phone
(function () {
  function link(F) {
    var c = F.M.connect().now;
    return [plu(c, "favorites", "PhoneStatus").phoneStatus, plu(c, "phone", "PbConnectStatus").connStatus, JSON.stringify(plu(c, "phone", "DbGreyOut")), plu(c, "contacts", "PhoneConnectionStatus").phoneStatus.phoneConnStatus].join(" ");
  }
  var PAIRED = "Connected connected " + JSON.stringify({ ContactsDb: false, CallHistoryDb: false }) + " CONNECTED";
  var NONE = "Disconnected noDevice " + JSON.stringify({ ContactsDb: true, CallHistoryDb: true }) + " DISCONNECTED";
  var F = fresh(); assert.strictEqual(link(F), PAIRED);
  F.st.btpairing.devices[0].connection = 0; assert.strictEqual(link(F), NONE);   // paired, but not connected
  F = fresh(); F.st.btpairing.devices[0].connection = 2; assert.strictEqual(link(F), NONE);   // audio only is no phone
  F = fresh(); F.st.btpairing.enabled = false; assert.strictEqual(link(F), NONE);   // Bluetooth off
  F = fresh(); F.st.btpairing.devices = []; assert.strictEqual(link(F), NONE);   // nothing paired
  F = fresh(); F.st.btpairing.devices[1].connection = 1; F.st.btpairing.devices[0].connection = 0; assert.strictEqual(link(F), PAIRED);   // any device with the phone profile
  // the switch of the device list tells the open page too
  F = fresh(); ev(F.M, "syssettings", "SelectBluetooth");
  assert.strictEqual(plu(ev(F.M, "btpairing", "ToggleBluetoothOff").now, "favorites", "PhoneStatus").phoneStatus, "Disconnected");
  assert.strictEqual(plu(ev(F.M, "btpairing", "ToggleBluetoothOn").now, "favorites", "PhoneStatus").phoneStatus, "Connected");
})();
console.log("phone_link_follows_the_paired_devices");

// email
function mailList(F, id) { return sdk(F, "GetMessageList", { connection_in: 1, context_in: 0, filter: { instanceID: id, sender: { typeMask: 0, contactID: 0 } }, request_type: 1 }); }
(function () {
  var F = fresh(), c = F.M.connect().now;
  assert.deepStrictEqual(plu(c, "email", "NotificationPayload"), { NotifyPayload: { NotificationType: "NOTIFICATION_TYPE_MAP_CONNECTED" } });
  assert.deepStrictEqual(pl(c, "AppDownloadedMessagesPayload"), { messageList: { instanceID: 65535, sender: { typeMask: 0, contactID: 0 } } });
  assert.deepStrictEqual(pl(c, "MainListAccountDetails"), { accountDetails: { name: "All Inboxes", id: 65535 } });
  assert.strictEqual(c.filter(function (f) { return f.msgId === "SelectInboxSelectorPayload"; }).length, 0);
  assert.deepStrictEqual(pl(F.M.show("email/InboxSelector").later, "SelectInboxSelectorPayload"), { emailInstances: { count: 3, instances: [{ name: "All Inboxes", id: 65535 }, { name: "Harbor Mail", id: 1 }, { name: "Work Inbox", id: 2 }] } });
  assert.strictEqual(F.M.show("email/EmailInbox").later.filter(function (f) { return f.msgId === "MainListAccountDetails" || f.msgId === "SelectInboxSelectorPayload"; }).length, 0);
  assert.deepStrictEqual(mailList(F, 65535).params, { status: 100, message_list: { totalMessagesCount: 3, newMessagesAvailable: false, messages: [
    { id: 1, sender: "Harbor Library", senderPhotoPath: "", datetime: 1767262200, status: 1, instance: 1 },
    { id: 2, sender: "Wren Ashby", senderPhotoPath: "", datetime: 1767175800, status: 0, instance: 2 },
    { id: 3, sender: "Quay Cinema", senderPhotoPath: "", datetime: 1767089400, status: 0, instance: 1 }] } });
  assert.deepStrictEqual(mailList(F, 2).params.message_list.messages.map(function (m) { return m.id; }), [2]);
  assert.strictEqual(mailList(F, 1).params.message_list.totalMessagesCount, 2);
  // choosing an account: the title follows, the list is that account's, a reconnect keeps it
  ev(F.M, "system", "SelectEmail"); ev(F.M, "email", "SelectInboxSelector");
  assert.strictEqual(F.M.top(), "email/InboxSelector");
  var r = sendTo(F.M, "email", "SelectAccountName", { InstanceID: 2, accountName: "Work Inbox" });
  assert.strictEqual(F.st.email.account, 2); assert.strictEqual(F.M.top(), "email/EmailInbox");
  assert.deepStrictEqual(pl(r.now, "MainListAccountDetails"), { accountDetails: { name: "Work Inbox", id: 2 } });
  assert.deepStrictEqual(pl(F.M.connect().now, "MainListAccountDetails"), { accountDetails: { name: "Work Inbox", id: 2 } });
  ev(F.M, "email", "SelectInboxSelector"); r = ev(F.M, "email", "SelectAllAccounts");
  assert.strictEqual(F.st.email.account, 65535); assert.strictEqual(pl(r.now, "MainListAccountDetails").accountDetails.name, "All Inboxes");
  // opening a message marks it read and sends its detail
  r = sendTo(F.M, "email", "SelectEmailItem", { emailItem: 1 });
  assert.strictEqual(F.M.top(), "email/EmailMessageDetail"); assert.strictEqual(F.st.email.messages[0].status, 0);
  assert.deepStrictEqual(pl(F.M.show("email/EmailMessageDetail").later, "SelectEmailItemPayload"), { message_display: {
    instance: { id: 1 }, datetime: 1767262200, sender: { name: "Harbor Library" }, recipients: { contacts: [{ name: "Driver", type: "MSG_CONTACT_RECIPIENT_TO" }] },
    subject: "Your loan is due soon", hasAttachments: false, body: F.st.email.messages[0].body, isFirst: true, isLast: true } });
  assert.strictEqual(mailList(F, 65535).params.message_list.messages[0].status, 0);
  assert.strictEqual(pl(F.M.show("system/Communication").later, "StatusUpdateNotifications").messageCounts.countEmail, 0);
  sendTo(F.M, "email", "SelectEmailItem", { emailItem: 3 });
  assert.strictEqual(pl(F.M.show("email/EmailMessageDetail").later, "SelectEmailItemPayload").message_display.sender.name, "Quay Cinema");
  var keep = JSON.stringify(F.st);
  assert.deepStrictEqual(pl(ev(F.M, "email", "SelectImportEmail").now, "AppDownloadedMessagesPayload"), { messageList: { instanceID: 65535, sender: { typeMask: 0, contactID: 0 } } });
  nofr(ev(F.M, "email", "SelectMessage"), "SelectMessage");   // speech: nothing to show
  assert.strictEqual(JSON.stringify(F.st), keep);
  F.st.email.messages = []; assert.strictEqual(mailList(F, 65535).params.message_list.totalMessagesCount, 0);
})();
console.log("email_connect_accounts_and_detail");

(function () {
  var F = fresh(); ev(F.M, "system", "SelectEmail"); var keep = JSON.stringify(F.st), top = F.M.top();
  [undefined, null, {}, { emailItem: 0 }, { emailItem: 4 }, { emailItem: -1 }, { emailItem: "1" }, { emailItem: 1.5 }, { emailItem: null }].forEach(function (p) {
    nofr(sendTo(F.M, "email", "SelectEmailItem", p), "item " + JSON.stringify(p));
  });
  [undefined, null, {}, { InstanceID: 0, accountName: "Work Inbox" }, { InstanceID: 3, accountName: "Work Inbox" }, { InstanceID: "2", accountName: "Work Inbox" },
    { InstanceID: 2 }, { InstanceID: 2, accountName: "Harbor Mail" }, { InstanceID: 65535, accountName: "All Inboxes" }, { InstanceID: 2.5, accountName: "Work Inbox" }].forEach(function (p) {
    nofr(sendTo(F.M, "email", "SelectAccountName", p), "account " + JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st), keep); assert.strictEqual(F.M.top(), top);
  [undefined, null, {}, { filter: null }, { filter: {} }, { filter: { instanceID: "1" } }, { filter: { instanceID: 3 } }, { filter: { instanceID: 0 } }, { filter: { instanceID: 65534 } }].forEach(function (p) {
    assert.strictEqual(sdk(F, "GetMessageList", p).msgType, "methodErrorResponse", JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st), keep);
})();
console.log("email_bad_input_keeps_state");

// ---- wave D: projection (carplay, androidauto) ----
function cpFresh() { var F = fresh(); ev(F.M, "system", "SelectCarPlay"); return F; }
var CP_DEV = [
  { clientId: 1, friendlyName: "Pocket Phone", connectMode: 1, serialId: "SN-PH-0001", btMacAddress: "00:00:5E:00:53:21", isPaired: true },
  { clientId: 2, friendlyName: "Spare Phone", connectMode: 2, serialId: "SN-PH-0002", btMacAddress: "00:00:5E:00:53:22", isPaired: true }];
(function () {
  var F = fresh(), c = F.M.connect().now;
  assert.deepStrictEqual(cpf(c, "SendDeviceListInfo"), [{ devicelistInfo: { CarplayDeviceList: CP_DEV }, devicelistsize: 2 }]);
  assert.deepStrictEqual(cpf(c, "SendCPSessionState"), [{ btMacAddress: "", serialId: "", friendlyName: "", state: false }]);
  assert.deepStrictEqual(cpf(c, "SendUSBConnectState"), [{ serialId: "", state: false, friendlyName: "" }]);
  assert.deepStrictEqual(cpf(c, "SendSpeedThreshold"), [{ isExceed: false }]);
  F.st.carplay.devices = [];
  c = F.M.connect().now;
  assert.strictEqual(cpf(c, "SendDeviceListInfo").length, 0); assert.strictEqual(cpf(c, "SendNoneDeviceListInfo").length, 1);
  // the menu entries reach the device list; the Applications and Entertainment lists show the items
  ["SelectCarPlay", "SelectCarPlayWifi"].forEach(function (e) {
    var G = fresh(); assert.strictEqual(target(ev(G.M, "system", e).now[0]), "carplay/DeviceList", e);
  });
  F = fresh(); var t = ids(F.M.show("system/Applications").later);
  ["carplay", "androidauto"].forEach(function (a) {
    assert.ok(new RegExp("StatusMenuVisible:.*\"appName\":\"" + a + "\",\"state\":\"Visible\"").test(t), a);
    assert.ok(new RegExp("StatusMenu:.*\"appName\":\"" + a + "\"").test(t), a);
  });
  assert.deepStrictEqual(pl(F.M.show("system/Entertainment").later, "StatusMenuVisibleCarPlayWifi"), { appName: "carplay", state: "Visible" });
  // cold start: the parent screen (Applications) is shown first
  F = fresh(); var r = F.M.jump("carplay/DeviceList");
  assert.strictEqual(target(r.now[0]), "system/Applications"); assert.strictEqual(F.M.top(), "carplay/DeviceList");
  // a device row opens its screen
  F = cpFresh(); assert.strictEqual(target(ev(F.M, "carplay", "SelectCPDevice").now[0]), "carplay/Device");
  // enable switch: written to state, echoed, kept on reconnect
  var off = sendTo(F.M, "carplay", "SelectONtoOFF", { serialId: CP_DEV[0].serialId, btMacAddress: CP_DEV[0].btMacAddress });
  assert.strictEqual(F.st.carplay.devices[0].connectMode, 2);
  assert.strictEqual(cpf(off.now, "SendDeviceListInfo")[0].devicelistInfo.CarplayDeviceList[0].connectMode, 2);
  assert.strictEqual(cpf(F.M.connect().now, "SendDeviceListInfo")[0].devicelistInfo.CarplayDeviceList[0].connectMode, 2);
  var on = sendTo(F.M, "carplay", "SelectOFFtoON", { serialId: CP_DEV[1].serialId, btMacAddress: CP_DEV[1].btMacAddress });
  assert.strictEqual(F.st.carplay.devices[1].connectMode, 1);
  assert.strictEqual(cpf(on.now, "SendDeviceListInfo")[0].devicelistInfo.CarplayDeviceList[1].connectMode, 1);
  // the GUI may leave one field empty or out (a wired phone has no Bluetooth address): one match is enough
  assert.strictEqual(cpf(sendTo(F.M, "carplay", "SelectONtoOFF", { serialId: CP_DEV[1].serialId }).now, "SendDeviceListInfo").length, 1);
  assert.strictEqual(F.st.carplay.devices[1].connectMode, 2);
  assert.strictEqual(cpf(sendTo(F.M, "carplay", "SelectOFFtoON", { serialId: "", btMacAddress: CP_DEV[1].btMacAddress }).now, "SendDeviceListInfo").length, 1);
  assert.strictEqual(F.st.carplay.devices[1].connectMode, 1);
  // delete opens the confirmation (first screen of the flow); nothing is deleted
  assert.strictEqual(target(sendTo(F.M, "carplay", "DeleteThisDevice", { serialId: CP_DEV[0].serialId, btMacAddress: CP_DEV[0].btMacAddress }).now[0]), "carplay/ConfirmRemove");
  assert.strictEqual(F.st.carplay.devices.length, 2);
  // bad payloads leave state and screen alone
  F = cpFresh(); var keep = JSON.stringify(F.st), top = F.M.top();
  ["SelectONtoOFF", "SelectOFFtoON", "DeleteThisDevice"].forEach(function (e) {
    [undefined, null, {}, { serialId: "SN-X", btMacAddress: "00:00:5E:00:53:99" }, { serialId: 5, btMacAddress: 6 }, { serialId: "", btMacAddress: "" }, { serialId: null, btMacAddress: null }, { serialId: 5 }, { btMacAddress: 6 }, { btMacAddress: "x" }, "x"].forEach(function (p) {
      nofr(sendTo(F.M, "carplay", e, p), e + " " + JSON.stringify(p));
    });
  });
  // controls whose flow starts a dialog or pairing are inert; the buttons of ConfirmRemove are covered by dialogs_are_dismissible
  ["SelectActiveDevice", "PrecheckSelectDevice", "SelectAgree", "SelectDisagree"].forEach(function (e) { nofr(ev(F.M, "carplay", e), e); });
  assert.strictEqual(JSON.stringify(F.st), keep); assert.strictEqual(F.M.top(), top);
})();
console.log("carplay_devices_toggle_and_bad_input");

// carplay: the add row adds an invented device with the switch off; no session starts
(function () {
  var F = cpFresh(), r, d;
  r = ev(F.M, "carplay", "AddNewDevice");
  assert.strictEqual(F.M.top(), "carplay/DeviceList");
  d = F.st.carplay.devices;
  assert.strictEqual(d.length, 3);
  assert.deepStrictEqual(d[2], { clientId: 3, friendlyName: "Guest Phone 3", connectMode: 2, serialId: "SN-PH-0003", btMacAddress: "00:00:5E:00:54:03", isPaired: true });
  assert.deepStrictEqual(cpf(r.now, "SendDeviceListInfo")[0].devicelistInfo.CarplayDeviceList.map(function (x) { return x.friendlyName; }), ["Pocket Phone", "Spare Phone", "Guest Phone 3"]);
  assert.strictEqual(cpf(r.now, "SendDeviceListInfo")[0].devicelistsize, 3);
  // a reconnecting page reads the same list; the session state is untouched
  assert.strictEqual(cpf(F.M.connect().now, "SendDeviceListInfo")[0].devicelistsize, 3);
  assert.strictEqual(cpf(F.M.connect().now, "SendCPSessionState")[0].state, false);
  assert.strictEqual(F.st.carplay.session.state, false); assert.strictEqual(F.st.carplay.usb.state, false);
  // a second one gets its own ids, and the new device works like the others
  ev(F.M, "carplay", "AddNewDevice");
  assert.deepStrictEqual(F.st.carplay.devices.map(function (x) { return x.serialId; }), ["SN-PH-0001", "SN-PH-0002", "SN-PH-0003", "SN-PH-0004"]);
  assert.strictEqual(F.st.carplay.devices[3].btMacAddress, "00:00:5E:00:54:04");
  sendTo(F.M, "carplay", "SelectOFFtoON", { serialId: "SN-PH-0003", btMacAddress: "00:00:5E:00:54:03" });
  assert.deepStrictEqual(F.st.carplay.devices.map(function (x) { return x.connectMode; }), [1, 2, 1, 2]);
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), HOME);   // the list is escapable
  // the first device of an empty list
  F = cpFresh(); F.st.carplay.devices = [];
  r = ev(F.M, "carplay", "AddNewDevice");
  assert.strictEqual(F.st.carplay.devices[0].clientId, 1); assert.strictEqual(cpf(r.now, "SendNoneDeviceListInfo").length, 0); assert.strictEqual(cpf(r.now, "SendDeviceListInfo")[0].devicelistsize, 1);
  // the row is disabled above the speed threshold, and only the device list has it
  F = cpFresh(); F.st.carplay.speedExceeded = true; nofr(ev(F.M, "carplay", "AddNewDevice"), "speed"); assert.strictEqual(F.st.carplay.devices.length, 2);
  F = cpFresh(); ev(F.M, "carplay", "SelectCPDevice"); assert.strictEqual(F.M.top(), "carplay/Device");
  nofr(ev(F.M, "carplay", "AddNewDevice"), "device screen"); assert.strictEqual(F.st.carplay.devices.length, 2);
})();
console.log("carplay_add_device_adds_an_invented_one_with_the_switch_off");

(function () {
  var F = fresh(), c = F.M.connect().now;
  assert.deepStrictEqual(c.filter(function (f) { return f.uiaId === "androidauto" && f.msgId === "DeviceName"; }).map(function (f) { return f.params.payload; }), [{ deviceName: "Pocket Phone" }]);
  assert.strictEqual(target(ev(F.M, "system", "SelectAndroidAuto").now[0]), "androidauto/NoteOnUseData");
  nofr(ev(F.M, "androidauto", "SelectMTP"), "SelectMTP");   // the button of NoteOnUseAudio, which no control opens
  [undefined, null, "", 5, {}].forEach(function (v) {
    F.st.androidauto.deviceName = v;
    assert.strictEqual(F.M.connect().now.filter(function (f) { return f.uiaId === "androidauto"; }).length, 0, String(v));
  });
})();
console.log("androidauto_entry_and_device_name");

// ---- wave E: vehicle and info ----
// pl() above returns the first matching msgId of any app: wave E reads a payload by app and id
function eNone(frames, uia) { assert.strictEqual(frames.filter(function (f) { return f.uiaId === uia; }).length, 0, uia); }
function kept(F, what, fn) { var keep = JSON.stringify(F.st), top = F.M.top(); fn(); assert.strictEqual(JSON.stringify(F.st), keep, what + " changed state"); assert.strictEqual(F.M.top(), top, what + " moved the screen"); }
function rejects(F, uia, id, list) {
  kept(F, uia + "/" + id, function () { list.forEach(function (p) { nofr(sendTo(F.M, uia, id, p), id + " " + JSON.stringify(p)); }); });
}

// the Applications list now holds the wave E items and every entry opens its first screen
(function () {
  var F = fresh(), txt = ids(F.M.show("system/Applications").later);
  ["hdtrafficimage", "idm", "driverid", "vdt_settings", "vdt", "ecoenergy", "warnguide", "schedmaint", "vsm"].forEach(function (a) {
    assert.ok(txt.indexOf('StatusMenu:{"statusMenu":{"appName":"' + a + '"') >= 0, "available " + a);
  });
  ["hdtrafficimage", "idm", "driverid", "vdt_settings", "vdt", "vsm"].forEach(function (a) {
    assert.ok(txt.indexOf('StatusMenuVisible:{"appName":"' + a + '"') >= 0, "visible " + a);
  });
  [["SelectWarnGuide", "warnguide/WarningList"], ["SelectSchedMaint", "schedmaint/MaintenanceList"], ["SelectEcoEnergy", "ecoenergy/FuelConsumption"],
   ["SelectIntelligentDriveMaster", "idm/Simple"], ["SelectDriverIdentification", "driverid/DriverMenu"], ["SelectEngineOilLevel", "vsm/EngineOilLevel"],
   ["SelectDriveRecord", "vdt/DriveChartDetails"], ["SelectVehicleTelemetryTransfer", "vdt/PhoneTransferSettings"],
   ["SelectHDTrafficImage", "hdtrafficimage/HDTrafficImage"], ["SelectNavigation", "emnavi/Active"]].forEach(function (e) {
    var G = fresh(); assert.strictEqual(target(ev(G.M, "system", e[0]).now[0]), e[1], e[0]);
  });
  // the map screen's context change carries a payload without ScreenType, which the stock handler reads
  G = fresh(); var nav = ev(G.M, "system", "SelectNavigation").now[0]; assert.deepStrictEqual(nav.params, { payload: {} });
  // the Vehicle Status Monitor item opens the sub-list that holds the engine oil level item
  G = fresh(); assert.strictEqual(target(ev(G.M, "system", "SelectVehicleStatusMonitor").now[0]), "system/VehicleStatusMonitor");
  assert.ok(ids(G.M.show("system/VehicleStatusMonitor").later).indexOf('StatusMenu:{"statusMenu":{"appName":"vsm"') >= 0);
  G = fresh(); assert.strictEqual(target(ev(G.M, "syssettings", "SelectMusicDatabaseUpdate").now[0]), "sysupdate/SearchMusicDBUpdates");
  assert.strictEqual(target(ev(G.M, "syssettings", "SelectVersion").now[0]), "sysupdate/SoftwareInfo");
  // the List2 apps load from the Applications screen (R3)
  ["warnguide/WarningList", "schedmaint/MaintenanceList", "ecoenergy/Settings", "idm/Settings", "vdt/DriveChartDetails", "driverid/DriverMenu"].forEach(function (c) {
    var H = fresh(), r = H.M.jump(c);
    assert.strictEqual(target(r.now[0]), "system/Applications", c); assert.strictEqual(H.M.top(), c);
  });
})();
console.log("wave_e_entries_and_parents");

// vsm: one gauge msg, read-only
(function () {
  var F = fresh(), c = F.M.connect().now;
  assert.deepStrictEqual(ef(c, "vsm", "FluidlevelGauge"), [{ Level: "Normal_Level_3Quarters" }]);
  ["LowLevel", "Extreme_High_Level"].forEach(function (l) { F.st.vsm.level = l; assert.deepStrictEqual(ef(F.M.connect().now, "vsm", "FluidlevelGauge"), [{ Level: l }]); });
  [undefined, null, "", 5, "Bogus", {}].forEach(function (v) { F.st.vsm.level = v; eNone(F.M.connect().now, "vsm"); });
  F = fresh(); kept(F, "vsm events", function () { nofr(ev(F.M, "vsm", "Any"), "Any"); });
})();
console.log("vsm_gauge");

// warnguide
(function () {
  var F = fresh(), c = F.M.connect().now;
  assert.deepStrictEqual(ef(c, "warnguide", "WarningStatus"), [{ WarningList: { Warning_count: 3, Warning_Values: [20, 21, 4] } }]);
  assert.strictEqual(ef(c, "warnguide", "SelectedWarning").length, 0);
  ev(F.M, "system", "SelectWarnGuide");
  var r = sendTo(F.M, "warnguide", "SelectWarning", { WarningID: 21 });
  assert.deepStrictEqual(ef(r.now, "warnguide", "SelectedWarning"), [{ WarningID: 21 }]);
  assert.strictEqual(F.st.warnguide.selected, 21);
  assert.strictEqual(F.M.top(), "warnguide/WarningDetail");
  assert.deepStrictEqual(ef(F.M.connect().now, "warnguide", "SelectedWarning"), [{ WarningID: 21 }]);
  ev(F.M, "common", "Global.GoBack");
  assert.deepStrictEqual(ef(sendTo(F.M, "warnguide", "SelectWarning", { WarningID: 4 }).now, "warnguide", "SelectedWarning"), [{ WarningID: 4 }]);
  assert.strictEqual(F.st.warnguide.selected, 4);
  F = fresh(); ev(F.M, "system", "SelectWarnGuide");
  rejects(F, "warnguide", "SelectWarning", [undefined, null, {}, { WarningID: "21" }, { WarningID: 99 }, { WarningID: 1.5 }, { WarningID: null }, { WarningID: true }, { WarningID: [20] }, "x"]);
  F.st.warnguide.warnings = [];
  assert.deepStrictEqual(ef(F.M.connect().now, "warnguide", "WarningStatus"), [{ WarningList: { Warning_count: 0, Warning_Values: [] } }]);
  F.st.warnguide.warnings = "bad"; eNone(F.M.connect().now, "warnguide");
})();
console.log("warnguide_list_detail_and_bad_input");

// schedmaint
var SM_LIST = { MaintenanceList: { Disp_distance: true, Oil_setting_disp: "AutoAndManual", DistIncr_scale: 500, DistIncr_scale_mile: 250, TimeIncr_scale: 1,
  DistanceDue_KM: 500, DistanceDue_MILE: 250, TimeDue: 30, SchedMaintsetDistDefault: 5000, SchedMntSetTimeDefault: 180, TireRotationSetDistDefault: 5000,
  OilSetDistDefault: 5000, ScdMaintSetting: "On", TireRotationSetting: "On", OilChangeSetting: "Flexible", Unit: "MILE" } };
function smFresh() { var F = fresh(); ev(F.M, "system", "SelectSchedMaint"); return F; }
(function () {
  var F = smFresh(), c = F.M.connect().now;
  assert.deepStrictEqual(ef(c, "schedmaint", "MaintenanceListData"), [SM_LIST]);
  assert.deepStrictEqual(ef(c, "schedmaint", "SchedMaintCMUModelType"), [{ schedMaintCMUModelType: { ModelType: 1, CMUModel: 1 } }]);
  assert.deepStrictEqual(ef(c, "schedmaint", "OilLife"), [{ oillife: { oillifeValue: 60, oillifeCountDown: 4200 } }]);
  assert.deepStrictEqual(ef(c, "schedmaint", "SchedMaintDistRemaining"), [{ schedmaintdistance: { Distance: 5000, Unit: "MILE" } }]);
  assert.deepStrictEqual(ef(c, "schedmaint", "TireRotationDistRemaining"), [{ tirerotationdistance: { Distance: 5000, Unit: "MILE" } }]);
  assert.deepStrictEqual(ef(c, "schedmaint", "OilMaintenanceDistanceChange"), [{ distance: { Distance: 5000, Unit: "MILE" } }]);
  assert.deepStrictEqual(ef(c, "schedmaint", "SchedMaintTimeRemaining"), [{ schedmaintTime: 180 }]);
  assert.deepStrictEqual(ef(c, "schedmaint", "SchedMaintSetting"), [{ schedmaintsetting: "On" }]);
  assert.deepStrictEqual(ef(c, "schedmaint", "TireRotationSetting"), [{ tirerotationsetting: "On" }]);
  assert.deepStrictEqual(ef(c, "schedmaint", "OilMaintSetting"), [{ oilmaintsetting: "Flexible" }]);
  assert.deepStrictEqual(ef(c, "schedmaint", "OilChangeSettingDynamic"), [{ oilchangesettingdynamic: "AutoAndManual" }]);
  [["SelectScheduledMaintenance", "ScheduledMaintenanceDetail"], ["SelectTireRotation", "TireRotationDetail"], ["SelectOilChange", "OilChangeDetail"]].forEach(function (e) {
    var G = smFresh(); assert.strictEqual(target(ev(G.M, "schedmaint", e[0]).now[0]), "schedmaint/" + e[1], e[0]);
  });
  F = smFresh(); ev(F.M, "schedmaint", "SelectScheduledMaintenance");
  assert.strictEqual(target(ev(F.M, "schedmaint", "SelectReset").now[0]), "schedmaint/ConfirmReset");
  // On echoes the setting; Off opens the confirmation and changes nothing
  F = smFresh(); ev(F.M, "schedmaint", "SelectScheduledMaintenance");
  F.st.schedmaint.scheduled.setting = "Off";
  assert.deepStrictEqual(ef(sendTo(F.M, "schedmaint", "SetSchedMaintOnOff", { schedMaint: "On" }).now, "schedmaint", "SchedMaintSetting"), [{ schedmaintsetting: "On" }]);
  assert.strictEqual(F.st.schedmaint.scheduled.setting, "On");
  var keep = JSON.stringify(F.st);
  assert.strictEqual(target(sendTo(F.M, "schedmaint", "SetSchedMaintOnOff", { schedMaint: "Off" }).now[0]), "schedmaint/ConfirmOff");
  assert.strictEqual(JSON.stringify(F.st), keep);
  F = smFresh(); ev(F.M, "schedmaint", "SelectTireRotation"); F.st.schedmaint.tire.setting = "Off";
  assert.deepStrictEqual(ef(sendTo(F.M, "schedmaint", "SetTireRotationOnOff", { tireRotation: "On" }).now, "schedmaint", "TireRotationSetting"), [{ tirerotationsetting: "On" }]);
  assert.strictEqual(F.st.schedmaint.tire.setting, "On");
  assert.strictEqual(target(sendTo(F.M, "schedmaint", "SetTireRotationOnOff", { tireRotation: "Off" }).now[0]), "schedmaint/ConfirmOff");
  assert.strictEqual(F.st.schedmaint.tire.setting, "On");
  // the distance step belongs to the detail that is open
  F = smFresh(); ev(F.M, "schedmaint", "SelectScheduledMaintenance");
  assert.deepStrictEqual(ef(sendTo(F.M, "schedmaint", "SetDistanceValue", { DistanceValue: 5250 }).now, "schedmaint", "SchedMaintDistRemaining"), [{ schedmaintdistance: { Distance: 5250, Unit: "MILE" } }]);
  assert.strictEqual(F.st.schedmaint.scheduled.distance, 5250); assert.strictEqual(F.st.schedmaint.tire.distance, 5000);
  ev(F.M, "common", "Global.GoBack"); ev(F.M, "schedmaint", "SelectTireRotation");
  assert.deepStrictEqual(ef(sendTo(F.M, "schedmaint", "SetDistanceValue", { DistanceValue: 6000 }).now, "schedmaint", "TireRotationDistRemaining"), [{ tirerotationdistance: { Distance: 6000, Unit: "MILE" } }]);
  ev(F.M, "common", "Global.GoBack"); ev(F.M, "schedmaint", "SelectOilChange");
  assert.deepStrictEqual(ef(sendTo(F.M, "schedmaint", "SetDistanceValue", { DistanceValue: 500 }).now, "schedmaint", "OilMaintenanceDistanceChange"), [{ distance: { Distance: 500, Unit: "MILE" } }]);
  assert.deepStrictEqual([F.st.schedmaint.scheduled.distance, F.st.schedmaint.tire.distance, F.st.schedmaint.oil.distance], [5250, 6000, 500]);
  assert.strictEqual(ef(F.M.connect().now, "schedmaint", "MaintenanceListData")[0].MaintenanceList.SchedMaintsetDistDefault, 5250);
  // range edges in miles and in kilometers
  F = smFresh(); ev(F.M, "schedmaint", "SelectScheduledMaintenance");
  assert.strictEqual(ef(sendTo(F.M, "schedmaint", "SetDistanceValue", { DistanceValue: 99750 }).now, "schedmaint", "SchedMaintDistRemaining").length, 1);
  rejects(F, "schedmaint", "SetDistanceValue", [undefined, null, {}, { DistanceValue: "5000" }, { DistanceValue: 250 }, { DistanceValue: 99800 }, { DistanceValue: 100000 }, { DistanceValue: 5100 }, { DistanceValue: 1250.5 }, { DistanceValue: null }, { DistanceValue: NaN }, { DistanceValue: -500 }]);
  F.st.schedmaint.unit = "KM";
  assert.strictEqual(ef(sendTo(F.M, "schedmaint", "SetDistanceValue", { DistanceValue: 1000 }).now, "schedmaint", "SchedMaintDistRemaining")[0].schedmaintdistance.Unit, "KM");
  assert.strictEqual(ef(sendTo(F.M, "schedmaint", "SetDistanceValue", { DistanceValue: 99500 }).now, "schedmaint", "SchedMaintDistRemaining").length, 1);
  rejects(F, "schedmaint", "SetDistanceValue", [{ DistanceValue: 500 }, { DistanceValue: 1250 }, { DistanceValue: 100000 }, { DistanceValue: 99750 }]);
  // no detail open: the distance step has no target
  F = smFresh(); F.st.schedmaint.view = null; rejects(F, "schedmaint", "SetDistanceValue", [{ DistanceValue: 5500 }]);
  // oil interval: the settings list opens, a mode is written and echoed, Off opens the confirmation
  F = smFresh(); ev(F.M, "schedmaint", "SelectOilChange");
  assert.strictEqual(target(sendTo(F.M, "schedmaint", "SelectSettingInterval", { settingValue: "Setting" }).now[0]), "schedmaint/SettingInterval");
  var o = sendTo(F.M, "schedmaint", "SetOilChange", { oilChange: "Fixed" });
  assert.deepStrictEqual(ef(o.now, "schedmaint", "OilMaintSetting"), [{ oilmaintsetting: "Fixed" }]);
  assert.strictEqual(F.st.schedmaint.oil.setting, "Fixed"); assert.strictEqual(F.M.top(), "schedmaint/OilChangeDetail");
  assert.strictEqual(ef(F.M.connect().now, "schedmaint", "MaintenanceListData")[0].MaintenanceList.OilChangeSetting, "Fixed");
  keep = JSON.stringify(F.st);
  assert.strictEqual(target(sendTo(F.M, "schedmaint", "SetOilChange", { oilChange: "Off" }).now[0]), "schedmaint/ConfirmOff");
  assert.strictEqual(JSON.stringify(F.st), keep);
  F = smFresh(); ev(F.M, "schedmaint", "SelectOilChange");
  rejects(F, "schedmaint", "SetOilChange", [undefined, null, {}, { oilChange: "" }, { oilChange: "Auto" }, { oilChange: 1 }, { oilChange: null }]);
  rejects(F, "schedmaint", "SetSchedMaintOnOff", [undefined, null, {}, { schedMaint: "Manual" }, { schedMaint: 1 }, { schedMaint: "on" }]);
  rejects(F, "schedmaint", "SetTireRotationOnOff", [undefined, null, {}, { tireRotation: "x" }, { tireRotation: true }]);
  rejects(F, "schedmaint", "SelectSettingInterval", [undefined, null, {}, { settingValue: "x" }, { settingValue: 3 }]);
  // time edit and the retry button are inert (deep flows)
  ["SetTimeValue", "SelectRetry"].forEach(function (e) { nofr(sendTo(F.M, "schedmaint", e, { TimeValue: 3 }), e); });
  // a stored value outside its set is not sent
  F = fresh(); F.st.schedmaint.unit = "FURLONG"; eNone(F.M.connect().now, "schedmaint");
})();
console.log("schedmaint_details_settings_and_bad_input");

// ecoenergy
function ecoFresh() { var F = fresh(); ev(F.M, "system", "SelectEcoEnergy"); return F; }
(function () {
  var F = ecoFresh(), c = F.M.connect().now;
  assert.deepStrictEqual(ef(c, "ecoenergy", "IgnitionStatus"), [{ IgnSts: "ON" }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "CurrEquippedFeature"), [{ CurrFeature: "ISTOP_IELOOP" }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "CurrAvgDriveFuelEco"), [{ CurrentAvgFuelEco: { CurdrvAvlFuel: { Drv1AvlFuelE: 254 }, CurdrvAvlFuel_unit: "USMILESPERGAL" } }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "CumulativeAvgFuelEconomy"), [{ CumulativeAvgFuelEco: { cumlEff_unit: "USMILESPERGAL", cntrlstat_fuelEff: { cumlAvgEfficiency: 261 } } }]);
  var bars = ef(c, "ecoenergy", "CurrDrvEcoPerInstBarGraph")[0].CurrDrvFuelEco_BarGraph.EEM_CurDrvAvgFuelEco;
  assert.strictEqual(bars.length, 20); bars.forEach(function (b) { assert.deepStrictEqual(Object.keys(b), ["Drv1AvlFuelE"]); assert.strictEqual(typeof b.Drv1AvlFuelE, "number"); });
  var hist = ef(c, "ecoenergy", "CumFuelResetEcoGraphData")[0].CumFuelResetEcoGraph.EEM_cumAvgFuelEffAfterReset;
  assert.strictEqual(hist.length, 10); hist.forEach(function (b) { assert.deepStrictEqual(Object.keys(b), ["cumlAvgEfficiency"]); });
  assert.deepStrictEqual(ef(c, "ecoenergy", "iStopModeCntrlStatus"), [{ iStop_ModeStatus: "STATUS" }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "iStopStatCntrlStatus"), [{ iStop_StatCntrlStatus: { gasolinedieselStandby: { enginetypeStandy: "TRUE" }, batterystandby: { batteryStandby: "TRUE" }, heaterstandby: { heaterControlStandby: "TRUE" }, istopStatus: { istpStatus: "TRUE" } } }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "iELoopCntrlStatus"), [{ iELoop_CntrlStatus: { capacitor: "LVL_4", motor_generator: "LEVEL3", CapToElc_B_Actl: 3 } }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "iStopTimeCntrlStatus"), [{ iStop_TimeStatus: { iStop_timeIG: 312, iStopTotalTime: 7260 } }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "iStopEffectiveRate"), [{ iStop_EffectiveRate: { iStop_effective_rate: 64 } }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "iStopEffectiveTimeData"), [{ iStop_EffectiveTime: { effectiveness_iStop_time: { iStop_timeIG: 312, iStopTotalTime: 7260 }, effectiveness_TotStpTime: { tot_time_veh_stopped: 9000 } } }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "iELoopEffectiveRate"), [{ iELoop_EffectiveRate: { iEloopEffectiveRate: 48 } }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "CO2Reduction"), [{ CO2_Reduction: { reduction_CO2: 12 } }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "TreeData"), [{ LeavesIcon_growth: 2, TreeGrowth: { TreeIcon_growth: 1 } }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "TotalSavedDistance"), [{ DistanceSaved: { TotSvdDistance: 1530, TotSvdDistance_unit: "MILE" } }]);
  assert.deepStrictEqual(ef(c, "ecoenergy", "iELoopEffectiveData"), [{ iEloop_EffectiveData: { effectiveness_RgnPwrTotal: { RgnPwrTotal: 420 }, effectiveness_ElecLoadTotal: { ElecLoadTotal: 1180 }, RegnPowr_unit: "WH", ElecLoad_unit: "WH" } }]);
  // the switch-view button cycles the three views
  assert.strictEqual(target(ev(F.M, "ecoenergy", "SelectSwitchView").now[0]), "ecoenergy/ControlStatus");
  assert.strictEqual(target(ev(F.M, "ecoenergy", "SelectSwitchView").now[0]), "ecoenergy/Effectiveness");
  assert.strictEqual(target(ev(F.M, "ecoenergy", "SelectSwitchView").now[0]), "ecoenergy/FuelConsumption");
  // re-entering from the menu starts on the fuel view again
  ev(F.M, "ecoenergy", "SelectSwitchView"); ev(F.M, "system", "SelectEcoEnergy");
  assert.strictEqual(target(ev(F.M, "ecoenergy", "SelectSwitchView").now[0]), "ecoenergy/ControlStatus");
  assert.strictEqual(target(ev(F.M, "ecoenergy", "SelectSettings").now[0]), "ecoenergy/Settings");
  assert.strictEqual(target(ev(F.M, "ecoenergy", "ResetConfirm").now[0]), "ecoenergy/ResetConfirm");
  assert.strictEqual(target(ev(F.M, "ecoenergy", "SelectSourceMenu").now[0]), "system/Applications");
  // settings: ending screen and trip sync are written and shown again
  F = ecoFresh(); ev(F.M, "ecoenergy", "SelectSettings");
  assert.deepStrictEqual(F.M.show("ecoenergy/Settings").now[0].params.payload, { settingsEnableDisable: "ENABLED", endingScreen: "ON", sync: 1 });
  nofr(sendTo(F.M, "ecoenergy", "SetEndingScreenOnOff", { endingScreen: "OFF" }), "ending");
  nofr(sendTo(F.M, "ecoenergy", "SetSyncOnOff", { syncOnOff: 2 }), "sync");
  assert.deepStrictEqual([F.st.ecoenergy.endingScreen, F.st.ecoenergy.sync], ["OFF", 2]);
  assert.deepStrictEqual(F.M.show("ecoenergy/Settings").now[0].params.payload, { settingsEnableDisable: "ENABLED", endingScreen: "OFF", sync: 2 });
  rejects(F, "ecoenergy", "SetEndingScreenOnOff", [undefined, null, {}, { endingScreen: "on" }, { endingScreen: 1 }, { endingScreen: "" }, { endingScreen: null }]);
  rejects(F, "ecoenergy", "SetSyncOnOff", [undefined, null, {}, { syncOnOff: 0 }, { syncOnOff: 3 }, { syncOnOff: "1" }, { syncOnOff: 1.5 }, { syncOnOff: null }]);
  // the retry button of the settings dialog is inert (deep flow); the reset confirmation is covered by dialogs_are_dismissible
  ["SelectRetry"].forEach(function (e) { nofr(ev(F.M, "ecoenergy", e), e); });
  // a stored feature outside its set is not sent
  F = fresh(); F.st.ecoenergy.feature = "BOGUS"; assert.strictEqual(ef(F.M.connect().now, "ecoenergy", "CurrEquippedFeature").length, 0);
})();
console.log("ecoenergy_views_settings_and_bad_input");

// idm
function idmFresh() { var F = fresh(); ev(F.M, "system", "SelectIntelligentDriveMaster"); return F; }
(function () {
  var F = idmFresh(), c = F.M.connect().now;
  assert.deepStrictEqual(ef(c, "idm", "CurrDriverScore"), [{ CurrScore: 72 }]);
  assert.deepStrictEqual(ef(c, "idm", "AvgDriverScore"), [{ AvgScore: 68 }]);
  assert.deepStrictEqual(ef(c, "idm", "CurrStageNumber"), [{ StageNum: "THREE" }]);
  assert.deepStrictEqual(ef(c, "idm", "DriverNickNameAndId"), [{ Driver_Info: { drvId: 1, drvName_exist: true, drvNickname: "Casey" } }]);
  assert.deepStrictEqual(ef(c, "idm", "IgnitionStatus"), [{ IgnSts: "ON" }]);
  assert.deepStrictEqual(ef(c, "idm", "Message_TransitionBarScoreData"), [{ TransitionBarValues: { transBarData: { scoreTrans: [20, 25, 30, 28, 32, 35, 38, 40, 36, 40] } } }]);
  assert.deepStrictEqual(ef(c, "idm", "CurrBarData"), [{ Curr_Bar_Data: 40 }]);
  assert.deepStrictEqual(ef(c, "idm", "AccelTrendzData"), [{ CurrAccel: 3 }]);
  assert.deepStrictEqual(ef(c, "idm", "BreakTrendzData"), [{ CurrBreak: 2 }]);
  assert.deepStrictEqual(ef(c, "idm", "SteerTrendzData"), [{ CurrSteer: 4 }]);
  assert.deepStrictEqual(ef(c, "idm", "EndScrn"), [{ EndScrnSet: "ON" }]);
  assert.deepStrictEqual(ef(c, "idm", "MeterAmbSetting"), [{ AmbSetting: "ON" }]);
  assert.deepStrictEqual(ef(c, "idm", "EOLEndingScreen"), [{ EolEndScrnSet: "ON" }]);
  assert.strictEqual(target(ev(F.M, "idm", "SelectSwitchView").now[0]), "idm/Training");
  assert.strictEqual(target(ev(F.M, "idm", "SelectSwitchView").now[0]), "idm/Simple");
  ev(F.M, "idm", "SelectSwitchView"); ev(F.M, "system", "SelectIntelligentDriveMaster");
  assert.strictEqual(target(ev(F.M, "idm", "SelectSwitchView").now[0]), "idm/Training");
  assert.strictEqual(target(ev(F.M, "idm", "SelectSourceMenu").now[0]), "system/Applications");
  F = idmFresh();
  assert.strictEqual(target(ev(F.M, "idm", "SelectSettings").now[0]), "idm/Settings");
  assert.deepStrictEqual(F.M.show("idm/Settings").now[0].params.payload, { endingScreen: "ON", ambMeterDspl: "ON" });
  assert.deepStrictEqual(ef(sendTo(F.M, "idm", "SetEndingScreenOnOff", { endingScreen: "OFF" }).now, "idm", "EndScrn"), [{ EndScrnSet: "OFF" }]);
  assert.deepStrictEqual(ef(sendTo(F.M, "idm", "SetMeterAmbientDisplayOnOff", { meterAmbientDisplay: "OFF" }).now, "idm", "MeterAmbSetting"), [{ AmbSetting: "OFF" }]);
  assert.deepStrictEqual([F.st.idm.endingScreen, F.st.idm.ambient], ["OFF", "OFF"]);
  assert.deepStrictEqual(F.M.show("idm/Settings").now[0].params.payload, { endingScreen: "OFF", ambMeterDspl: "OFF" });
  assert.deepStrictEqual(ef(F.M.connect().now, "idm", "EndScrn"), [{ EndScrnSet: "OFF" }]);
  rejects(F, "idm", "SetEndingScreenOnOff", [undefined, null, {}, { endingScreen: "on" }, { endingScreen: true }, { endingScreen: "" }, { endingScreen: "NOT_ADPT" }]);
  rejects(F, "idm", "SetMeterAmbientDisplayOnOff", [undefined, null, {}, { meterAmbientDisplay: "on" }, { meterAmbientDisplay: 1 }, { meterAmbientDisplay: "NOT_ADPT" }]);
  // the retry button of the ambient dialog is inert (deep flow)
  nofr(ev(F.M, "idm", "SelectRetry"), "retry");
  F = fresh(); F.st.idm.stage = "NINE"; assert.strictEqual(ef(F.M.connect().now, "idm", "CurrStageNumber").length, 0);
})();
console.log("idm_views_settings_and_bad_input");

// driverid
function dFresh() { var F = fresh(); ev(F.M, "system", "SelectDriverIdentification"); return F; }
(function () {
  var F = dFresh(), c = F.M.connect().now;
  assert.deepStrictEqual(ef(c, "driverid", "DriverList"), [{ di_drv_list: { drvCount: 5, drvList: [{ drvNickname: "Casey" }, { drvNickname: "" }, { drvNickname: "" }, { drvNickname: "" }, { drvNickname: "" }] } }]);
  assert.deepStrictEqual(ef(c, "driverid", "CurrentDriverDataAsync"), [{ di_curr_drv_async: { drvId: 1, drvName_exist: true, drvNickname: "Casey" } }]);
  assert.deepStrictEqual(ef(c, "driverid", "Setting"), [{ di_sett: "ON" }]);
  var r = sendTo(F.M, "driverid", "SelectDriverID", { driverID: 3 });
  assert.deepStrictEqual(ef(r.now, "driverid", "CurrentDriverDataAsync"), [{ di_curr_drv_async: { drvId: 3, drvName_exist: false, drvNickname: "" } }]);
  assert.strictEqual(F.st.driverid.current, 3);
  assert.deepStrictEqual(ef(F.M.connect().now, "driverid", "CurrentDriverDataAsync"), [{ di_curr_drv_async: { drvId: 3, drvName_exist: false, drvNickname: "" } }]);
  assert.deepStrictEqual(ef(sendTo(F.M, "driverid", "SelectDriverID", { driverID: 1 }).now, "driverid", "CurrentDriverDataAsync"), [{ di_curr_drv_async: { drvId: 1, drvName_exist: true, drvNickname: "Casey" } }]);
  assert.deepStrictEqual(ef(sendTo(F.M, "driverid", "SelectDriverIDOnOff", { driverIDOnOff: "OFF" }).now, "driverid", "Setting"), [{ di_sett: "OFF" }]);
  assert.strictEqual(F.st.driverid.enabled, false);
  assert.deepStrictEqual(ef(F.M.connect().now, "driverid", "Setting"), [{ di_sett: "OFF" }]);
  assert.deepStrictEqual(ef(sendTo(F.M, "driverid", "SelectDriverIDOnOff", { driverIDOnOff: "ON" }).now, "driverid", "Setting"), [{ di_sett: "ON" }]);
  assert.strictEqual(target(ev(F.M, "driverid", "SelectEditNickname").now[0]), "driverid/Keyboard");
  F = dFresh();
  rejects(F, "driverid", "SelectDriverID", [undefined, null, {}, { driverID: 0 }, { driverID: 6 }, { driverID: "2" }, { driverID: 1.5 }, { driverID: null }, { driverID: -1 }]);
  rejects(F, "driverid", "SelectDriverIDOnOff", [undefined, null, {}, { driverIDOnOff: "on" }, { driverIDOnOff: 1 }, { driverIDOnOff: "" }, { driverIDOnOff: true }]);
})();
console.log("driverid_menu_and_bad_input");

// vdt
var VDT_FILES = [
  { DrvLogNum: 3, DrvNickName: "UNKNOWN", DriverTimeStamp: 1767182400, Protected_Status: "false" },
  { DrvLogNum: 2, DrvNickName: "UNKNOWN", DriverTimeStamp: 1767096000, Protected_Status: "true" },
  { DrvLogNum: 1, DrvNickName: "UNKNOWN", DriverTimeStamp: 1767009600, Protected_Status: "false" }];
function vFresh() { var F = fresh(); ev(F.M, "system", "SelectDriveRecord"); return F; }
(function () {
  var F = vFresh(), c = F.M.connect().now;
  assert.deepStrictEqual(ef(c, "vdt", "DriveFileList"), [{ FileList: { Log_Count: 3, DriverId: 1, DriverName: "Driver One", Driver_Files: VDT_FILES } }]);
  assert.deepStrictEqual(ef(c, "vdt", "activateDeactivate"), [{ recordingStatus: "MANUAL_RECORDING_ENABLE" }]);
  assert.deepStrictEqual(ef(c, "vdt", "EOLConfig"), [{ Type: "EOL_DRIVECHART_DISPLAY", Value: true }, { Type: "EOL_MYDOCTOR_DISPLAY", Value: true }]);
  assert.deepStrictEqual(ef(c, "vdt", "HVD_Setting"), [{ VDT_Setting_Type: "HVD_DriveChartDataMD", is_HVDOnOff: false }, { VDT_Setting_Type: "HVD_MyDoctorDataMD", is_HVDOnOff: false }]);
  // protect (lock) and unprotect write the file and send the list again
  var r = sendTo(F.M, "vdt", "SetProtectFilesOnOff", { logNumber: 3, onOffValue: "CMU_PROTECT_FILE_ON_REQUEST" });
  assert.strictEqual(F.st.vdt.files[0].Protected_Status, "true");
  assert.strictEqual(ef(r.now, "vdt", "DriveFileList")[0].FileList.Driver_Files[0].Protected_Status, "true");
  r = sendTo(F.M, "vdt", "SetProtectFilesOnOff", { logNumber: 2, onOffValue: "CMU_PROTECT_FILE_OFF_REQUEST" });
  assert.strictEqual(F.st.vdt.files[1].Protected_Status, "false");
  assert.strictEqual(ef(F.M.connect().now, "vdt", "DriveFileList")[0].FileList.Driver_Files[1].Protected_Status, "false");
  // delete opens the confirmation; nothing is deleted
  var keep = JSON.stringify(F.st);
  assert.strictEqual(target(sendTo(F.M, "vdt", "SelectClearLogData", { driverID_logNumber: 2, deleteRequest: "CMU_FILE_DELETE_REQUEST" }).now[0]), "vdt/ConfirmClearDriveChartData");
  assert.strictEqual(JSON.stringify(F.st), keep);
  // transfer to the phone: off is written and echoed, on opens the confirmation
  F = vFresh(); F.st.vdt.transfer.driveChart = true;
  assert.deepStrictEqual(ef(sendTo(F.M, "vdt", "SelectCDCSetting", { onOffValue: "DriveChartDataMD_OFF" }).now, "vdt", "HVD_Setting"), [{ VDT_Setting_Type: "HVD_DriveChartDataMD", is_HVDOnOff: false }]);
  assert.strictEqual(F.st.vdt.transfer.driveChart, false);
  keep = JSON.stringify(F.st);
  assert.strictEqual(target(sendTo(F.M, "vdt", "SelectCDCSetting", { onOffValue: "DriveChartDataMD_ON" }).now[0]), "vdt/ConfirmONPhoneDataTransfer");
  assert.strictEqual(JSON.stringify(F.st), keep);
  F = vFresh();
  rejects(F, "vdt", "SetProtectFilesOnOff", [undefined, null, {}, { logNumber: 3 }, { onOffValue: "CMU_PROTECT_FILE_ON_REQUEST" }, { logNumber: 9, onOffValue: "CMU_PROTECT_FILE_ON_REQUEST" },
    { logNumber: "3", onOffValue: "CMU_PROTECT_FILE_ON_REQUEST" }, { logNumber: 3, onOffValue: "CMU_FILE_DELETE_REQUEST" }, { logNumber: 3, onOffValue: "on" }, { logNumber: 1.5, onOffValue: "CMU_PROTECT_FILE_ON_REQUEST" }]);
  rejects(F, "vdt", "SelectClearLogData", [undefined, null, {}, { driverID_logNumber: 2 }, { deleteRequest: "CMU_FILE_DELETE_REQUEST" }, { driverID_logNumber: 9, deleteRequest: "CMU_FILE_DELETE_REQUEST" },
    { driverID_logNumber: 2, deleteRequest: "x" }, { driverID_logNumber: "2", deleteRequest: "CMU_FILE_DELETE_REQUEST" }]);
  rejects(F, "vdt", "SelectCDCSetting", [undefined, null, {}, { onOffValue: "on" }, { onOffValue: "DriveChartDataMD_Maybe" }, { onOffValue: 1 }]);
  // the retry button is inert (deep flow); recording is covered by its own test at the end of the file
  nofr(ev(F.M, "vdt", "SelectRetry"), "SelectRetry");
  // unusable stored values are not sent
  F = fresh(); F.st.vdt.files = "bad"; assert.strictEqual(ef(F.M.connect().now, "vdt", "DriveFileList").length, 0);
})();
console.log("vdt_files_transfer_and_bad_input");

// hdtrafficimage, emnavi, sysupdate: static first screens fed from the snapshot
(function () {
  var F = fresh();
  assert.deepStrictEqual(ef(F.M.connect().now, "hdtrafficimage", "HDTuneStatus"), [{ HDStatus: 0 }]);
  [undefined, null, 2, "0", -1].forEach(function (v) { F.st.hdtrafficimage.hdStatus = v; eNone(F.M.connect().now, "hdtrafficimage"); });
  F = fresh(); assert.deepStrictEqual(ef(F.M.connect().now, "emnavi", "CurrentLocationInfo"), [{ isValidInfo: 1, showNeedle: 1, heading: "SE", latitude: 12.3, longitude: -45.6, altitude: 56, altitudeUnit: "FT" }]);
  [undefined, null, {}, { isValidInfo: 2 }].forEach(function (v) { F.st.emnavi.location = v; eNone(F.M.connect().now, "emnavi"); });
  F = fresh(); F.st.emnavi.location.heading = 135; eNone(F.M.connect().now, "emnavi");
  F = fresh(); var c = F.M.connect().now;
  assert.deepStrictEqual(ef(c, "sysupdate", "OSVersion"), [{ version: "10.20.300A" }]);
  assert.deepStrictEqual(ef(c, "sysupdate", "GraceNoteVersion"), [{ version: "2020.01" }]);
  assert.deepStrictEqual(ef(c, "sysupdate", "FailSafeVersion"), [{ version: "1.0.0" }]);
  F.st.sysupdate.os = ""; assert.strictEqual(ef(F.M.connect().now, "sysupdate", "OSVersion").length, 0);
  // the search and install buttons start nothing
  var G = fresh(); ev(G.M, "syssettings", "SelectMusicDatabaseUpdate");
  ["SelectPackage", "ConfirmInstall", "SelectRetry"].forEach(function (e) { nofr(sendTo(G.M, "sysupdate", e, { package: "x" }), e); });
})();
console.log("hdtraffic_emnavi_sysupdate_static");

// apps without data: they open on the control port and have no data msgs to send
(function () {
  var F = fresh();
  ["backupparking/NoVideoSignalNotification", "diag/Diagnostics", "tutorial/TutorialSelection", "mobile911/CollisionDetectedDialog", "sysupdate/SoftwareInfo"].forEach(function (c) {
    var r = F.M.jump(c); assert.strictEqual(F.M.top(), c); assert.strictEqual(r.now[r.now.length > 3 ? 3 : 0].ctxtId, c.split("/")[1]);
  });
  var c = F.M.connect().now;
  ["tutorial", "mobile911"].forEach(function (a) { eNone(c, a); });
  [["backupparking", "SelectVideoSettings"], ["backupparking", "AdjustAvailable"], ["backupparking", "MiniViewOn"], ["diag", "DiagLoaded"], ["diag", "ReadDTC"], ["mobile911", "TransferToHandset"]].forEach(function (e) {
    nofr(ev(F.M, e[0], e[1]), e[0] + "/" + e[1]);
  });
})();
console.log("wave_e_apps_without_data");

// About list: both rows open their screen
(function () {
  var G = fresh();
  assert.strictEqual(target(ev(G.M, "syssettings", "SelectAgreementsAndDisclaimers").now[0]), "syssettings/AgreementsDisclaimers");
  assert.strictEqual(target(ev(G.M, "common", "Global.GoBack").now[0]), HOME);
  G = fresh(); assert.strictEqual(target(ev(G.M, "syssettings", "SelectVersion").now[0]), "sysupdate/SoftwareInfo");
})();
console.log("about_rows_open");

// Every dialog the simulator opens can be closed with each of its buttons. A button only dismisses (the screen before the
// dialog comes back and the state is as it was), except where the module already has a setter for the value the button would change.
(function () {
  // open() puts the dialog on screen; each button is [uiaId, eventId, payload] and must return to the screen that was open before
  function dismissals(name, make, open, buttons) {
    buttons.forEach(function (b) {
      var F = make(), prior = F.M.top(), keep, r;
      open(F);
      assert.notStrictEqual(F.M.top(), prior, name + " opened");
      keep = JSON.stringify(F.st);
      r = sendTo(F.M, b[0], b[1], b[2]);
      assert.strictEqual(target(r.now[0]), prior, name + " " + b[0] + "/" + b[1]);
      assert.strictEqual(F.M.top(), prior, name + " " + b[0] + "/" + b[1] + " top");
      assert.strictEqual(JSON.stringify(F.st), keep, name + " " + b[0] + "/" + b[1] + " state");
    });
  }
  var CANCEL = ["common", "Global.Cancel"], YES = ["common", "Global.Yes"], NO = ["common", "Global.No"], BACK = ["common", "Global.GoBack"];

  function vTransfer() { var F = vFresh(); ev(F.M, "system", "SelectVehicleTelemetryTransfer"); return F; }
  dismissals("androidauto note", fresh, function (F) { ev(F.M, "system", "SelectAndroidAuto"); },
    [["androidauto", "ChangeDialogNoteOnUseAudio"], ["androidauto", "SelectAndroidAuto"]]);
  dismissals("carplay remove", cpFresh, function (F) { sendTo(F.M, "carplay", "DeleteThisDevice", { serialId: CP_DEV[0].serialId, btMacAddress: CP_DEV[0].btMacAddress }); },
    [["carplay", "CancelDialog"], YES]);
  dismissals("ecoenergy reset", ecoFresh, function (F) { ev(F.M, "ecoenergy", "ResetConfirm"); }, [CANCEL, ["ecoenergy", "SelectReset"]]);
  dismissals("schedmaint reset", function () { var F = smFresh(); ev(F.M, "schedmaint", "SelectScheduledMaintenance"); return F; },
    function (F) { ev(F.M, "schedmaint", "SelectReset"); }, [BACK, YES]);
  dismissals("vdt clear", vFresh, function (F) { sendTo(F.M, "vdt", "SelectClearLogData", { driverID_logNumber: 2, deleteRequest: "CMU_FILE_DELETE_REQUEST" }); },
    [CANCEL, ["vdt", "SelectClearDriveData", { driverID_logNumber: 2, deleteRequest: "CMU_FILE_DELETE_REQUEST" }]]);
  dismissals("vdt transfer back", vTransfer, function (F) { sendTo(F.M, "vdt", "SelectCDCSetting", { onOffValue: "DriveChartDataMD_ON" }); }, [BACK]);
  dismissals("netmgmt delete", function () { var F = fresh(); ev(F.M, "syssettings", "SelectNetworkManagement"); return F; }, function (F) {
    var n = F.st.netmgmt.RememberedNetworksList.list[1]; sendTo(F.M, "netmgmt", "SelectRememberedNetwork", { netId: n.id, name: n.name });
  }, [CANCEL]);
  dismissals("music search", function () { var F = fresh(); return F; }, function (F) { ev(F.M, "syssettings", "SelectMusicDatabaseUpdate"); },
    [CANCEL, ["sysupdate", "SearchForUpdates"]]);
  dismissals("software info", fresh, function (F) { ev(F.M, "syssettings", "SelectVersion"); }, [YES]);
  dismissals("bluetooth discoverable", fresh, function (F) { ev(F.M, "btpairing", "AddNewDevice"); }, [CANCEL]);
  dismissals("collision notice", fresh, function (F) { F.M.jump("mobile911/CollisionDetectedDialog"); }, [["mobile911", "HangUp"]]);
  [["GoLASReset", "LASReset"], ["GoLDWSReset", "LDWSReset"], ["GoDRSSReset", "DRSSReset"], ["GoSBSReset", "SBSReset"], ["GoSBS_SCBSReset", "SBS_SCBSReset"],
   ["GoSBS_SCBS_J36IPMReset", "SBS_SCBSReset_J36IPM"], ["ResetFOWSettings", "FOWReset"], ["SelectSPIReset", "SLIReset"], ["GoDoorLockReset", "DoorLockReset"],
   ["GoTurnReset", "TurnReset"], ["GoLightingReset", "LightingReset"]].forEach(function (e) {
    dismissals("vehsettings " + e[1], fresh, function (F) {
      assert.strictEqual(target(ev(F.M, "vehsettings", e[0]).now[0]), "vehsettings/" + e[1]);
    }, [NO, YES]);
  });

  // switching off is the one confirmation whose button changes state: the module already writes these settings
  [["SetSchedMaintOnOff", { schedMaint: "Off" }, "scheduled", "SchedMaintSetting", { schedmaintsetting: "Off" }, "ScheduledMaintenanceDetail", "SelectScheduledMaintenance"],
   ["SetTireRotationOnOff", { tireRotation: "Off" }, "tire", "TireRotationSetting", { tirerotationsetting: "Off" }, "TireRotationDetail", "SelectTireRotation"],
   ["SetOilChange", { oilChange: "Off" }, "oil", "OilMaintSetting", { oilmaintsetting: "Off" }, "SettingInterval", "SelectOilChange"]].forEach(function (e) {
    var F = smFresh(), r;
    ev(F.M, "schedmaint", e[6]);
    // stock puts the oil radios on the interval list, so the oil case opens it first
    if (e[2] === "oil") sendTo(F.M, "schedmaint", "SelectSettingInterval", { settingValue: "Setting" });
    sendTo(F.M, "schedmaint", e[0], e[1]);
    assert.strictEqual(F.M.top(), "schedmaint/ConfirmOff");
    r = ev(F.M, "common", "Global.GoBack");   // Back leaves the setting alone
    assert.strictEqual(F.M.top(), "schedmaint/" + e[5]); assert.notStrictEqual(F.st.schedmaint[e[2]].setting, "Off");
    sendTo(F.M, "schedmaint", e[0], e[1]);
    r = ev(F.M, "common", "Global.Yes");
    assert.strictEqual(F.st.schedmaint[e[2]].setting, "Off", e[2]);
    assert.deepStrictEqual(ef(r.now, "schedmaint", e[3]), [e[4]], e[2]);
    assert.strictEqual(F.M.top(), "schedmaint/" + e[5], e[2]);
    // a later Yes elsewhere does not switch anything else off
    F.st.schedmaint[e[2]].setting = "On"; ev(F.M, "schedmaint", "SelectReset"); ev(F.M, "common", "Global.Yes");
    assert.strictEqual(F.st.schedmaint[e[2]].setting, "On", e[2] + " reset");
  });
  // Home leaves a pending confirmation behind: Yes on another dialog does not use it
  (function () {
    var F = smFresh(); ev(F.M, "schedmaint", "SelectScheduledMaintenance"); sendTo(F.M, "schedmaint", "SetSchedMaintOnOff", { schedMaint: "Off" });
    ev(F.M, "common", "Global.IntentHome"); ev(F.M, "vehsettings", "GoLASReset"); ev(F.M, "common", "Global.Yes");
    assert.strictEqual(F.st.schedmaint.scheduled.setting, "On");
  })();

  // turning phone data transfer on is the other one: SelectCDCSetting already writes the same field when it is turned off
  (function () {
    var F = vTransfer(), r;
    sendTo(F.M, "vdt", "SelectCDCSetting", { onOffValue: "DriveChartDataMD_ON" });
    r = ev(F.M, "vdt", "TurnSettingON");
    assert.strictEqual(F.st.vdt.transfer.driveChart, true);
    assert.deepStrictEqual(ef(r.now, "vdt", "HVD_Setting"), [{ VDT_Setting_Type: "HVD_DriveChartDataMD", is_HVDOnOff: true }]);
    assert.strictEqual(F.M.top(), "vdt/PhoneTransferSettings");
    // the shared route writes nothing unless its dialog is open
    F = vTransfer(); F.st.vdt.transfer.driveChart = false;
    nofr(ev(F.M, "vdt", "TurnSettingON"), "TurnSettingON outside its dialog"); assert.strictEqual(F.st.vdt.transfer.driveChart, false);
  })();
})();
console.log("dialogs_are_dismissible");

// ---- control panel sweep: usbaudio repeat, shuffle and settings; email and sms communication and inbox buttons ----
(function () {
  var u = usb(), r;
  function rs(fr) { return plu(fr, "usbaudio", "RepeatShuffleStatus"); }
  function np(M) { return plu(M.show("usbaudio/NowPlaying").later, "usbaudio", "NowPlayingData"); }
  assert.strictEqual(np(u.M).repeatMode, "USBM_REPEAT_MODE_NONE");
  assert.deepStrictEqual(rs(ev(u.M, "usbaudio", "Repeat").now), { repeat: "USBM_REPEAT_MODE_ALL", shuffle: "USBM_SHUFFLE_MODE_NONE" });
  assert.strictEqual(rs(ev(u.M, "usbaudio", "Repeat").now).repeat, "USBM_REPEAT_MODE_ONE");
  assert.strictEqual(np(u.M).repeatMode, "USBM_REPEAT_MODE_ONE");
  assert.strictEqual(rs(ev(u.M, "usbaudio", "Repeat").now).repeat, "USBM_REPEAT_MODE_NONE");
  assert.deepStrictEqual(rs(ev(u.M, "usbaudio", "Shuffle").now), { repeat: "USBM_REPEAT_MODE_NONE", shuffle: "USBM_SHUFFLE_MODE_TRACKS" });
  assert.strictEqual(np(u.M).shuffleMode, "USBM_SHUFFLE_MODE_TRACKS");
  assert.strictEqual(rs(ev(u.M, "usbaudio", "Shuffle").now).shuffle, "USBM_SHUFFLE_MODE_NONE");
  assert.strictEqual(target(ev(u.M, "usbaudio", "SelectSettings").now[0]), "audiosettings/SoundTab");
  var F = fresh();
  ["email", "sms"].forEach(function (a) {
    assert.strictEqual(target(ev(F.M, a, "SelectCommunication").now[0]), "system/Communication", a);
  });
  assert.strictEqual(target(ev(F.M, "email", "SelectInbox").now[0]), "email/EmailInbox");
  assert.strictEqual(target(ev(F.M, "sms", "SelectInbox").now[0]), "sms/SMSInbox");
})();
(function () {
  var F = fresh();
  function route(F) { return plu(ev(F.M, "phone", "SelectCMUAudio").now, "phone", "ActiveCallInfo"); }
  nofr(ev(F.M, "phone", "SelectCMUAudio"), "audio route without a call");
  sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0142" });
  assert.strictEqual(route(F).activeCallInfoMsg.cmuorphone, "Handset");
  assert.strictEqual(plu(F.M.show("phone/ActiveCall").later, "phone", "ActiveCallInfo").activeCallInfoMsg.cmuorphone, "Handset");
  assert.strictEqual(route(F).activeCallInfoMsg.cmuorphone, "Vehicle");
})();
assert.strictEqual(target(ev(fresh().M, "syssettings", "SelectSetClock").now[0]), "syssettings/SetClock");
console.log("control_panel_sweep");

// Controls that were dead: each test sends the stock event through the model from the screen that holds the control and reads where it lands.
(function () {
  var F, r, keep;
  // put the screen there by clicking: each step is an event sent through the model
  function enter(steps) {
    F = fresh();
    steps.forEach(function (s) { sendTo(F.M, s[0], s[1], s[2]); });
    return F;
  }
  function open(uia, id, p, top, to) {
    assert.strictEqual(F.M.top(), top, uia + "/" + id + " is sent from " + top);
    r = sendTo(F.M, uia, id, p);
    assert.strictEqual(lastCtxt(r), to, uia + "/" + id);   // a handler may send a msg before the screen
    assert.strictEqual(F.M.top(), to);
    return r;
  }
  function back(to) {
    assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), to);
  }
  var DETAIL_SMS = [["system", "SelectSms"], ["sms", "SelectConversation", { conversation: 1 }]];
  var DETAIL_MAIL = [["system", "SelectEmail"], ["email", "SelectEmailItem", { emailItem: 1 }]];

  // the status bar sequence (clock long press, then Home long press) sends this from any screen
  enter([]);
  open("syssettings", "SelectDiagnostics", {}, HOME, "diag/Diagnostics");
  enter([["system", "SelectApplications"]]);
  open("syssettings", "SelectDiagnostics", {}, "system/Applications", "diag/Diagnostics"); back("system/Applications");

  // sms: Reply opens SMSReply; Delete opens the confirmation, whose own Delete button closes it and deletes nothing
  enter(DETAIL_SMS); keep = JSON.stringify(F.st);
  open("sms", "Reply", undefined, "sms/SMSMessageDetail", "sms/SMSReply"); back("sms/SMSMessageDetail");
  open("sms", "Delete", undefined, "sms/SMSMessageDetail", "sms/SMSDeleteConfirm");
  assert.strictEqual(target(ev(F.M, "sms", "Delete").now[0]), "sms/SMSMessageDetail");   // the dialog button
  open("sms", "Delete", undefined, "sms/SMSMessageDetail", "sms/SMSDeleteConfirm"); back("sms/SMSMessageDetail");
  assert.strictEqual(JSON.stringify(F.st), keep);

  // email: Reply and Reply all open EmailReply; Delete behaves like the sms one
  enter(DETAIL_MAIL); keep = JSON.stringify(F.st);
  open("email", "SelectReply", undefined, "email/EmailMessageDetail", "email/EmailReply"); back("email/EmailMessageDetail");
  open("email", "SelectReplyAll", undefined, "email/EmailMessageDetail", "email/EmailReply"); back("email/EmailMessageDetail");
  open("email", "SelectDelete", undefined, "email/EmailMessageDetail", "email/EmailDeleteConfirm");
  assert.strictEqual(target(ev(F.M, "email", "SelectDelete").now[0]), "email/EmailMessageDetail");
  open("email", "SelectDelete", undefined, "email/EmailMessageDetail", "email/EmailDeleteConfirm"); back("email/EmailMessageDetail");
  assert.strictEqual(JSON.stringify(F.st), keep);

  // contacts: Remove opens the confirmation; its Remove button closes it and removes nothing
  enter([["system", "SelectContacts"], ["contacts", "BrowseContactName", { contactDetails: { contactName: "Tessa Quill", id: 3 } }]]); keep = JSON.stringify(F.st);
  open("contacts", "RemoveContact", undefined, "contacts/ContactDetails", "contacts/RemoveContactConfirmation");
  assert.strictEqual(target(ev(F.M, "contacts", "SelectRemove").now[0]), "contacts/ContactDetails");
  open("contacts", "RemoveContact", undefined, "contacts/ContactDetails", "contacts/RemoveContactConfirmation"); back("contacts/ContactDetails");
  assert.strictEqual(JSON.stringify(F.st), keep);

  // syssettings dialogs and lists: the dialog buttons are common Global.Yes and Global.No and close the dialog
  enter([["system", "SelectSettings"]]); keep = JSON.stringify(F.st);
  open("syssettings", "DisplaySettingsResetConf", undefined, "syssettings/DisplayTab", "syssettings/DisplaySettingsReset");
  assert.strictEqual(target(ev(F.M, "common", "Global.Yes").now[0]), "syssettings/DisplayTab");
  ev(F.M, "common", "Global.IntentSettingsTab", { payload: { settingsTab: "System" } });
  open("syssettings", "SelectFactoryReset", undefined, "syssettings/SystemTab", "syssettings/FactoryResetConfirm");
  assert.strictEqual(target(ev(F.M, "common", "Global.No").now[0]), "syssettings/SystemTab");
  r = open("syssettings", "SelectChangeLanguage", undefined, "syssettings/SystemTab", "syssettings/ChangeLanguage");
  // the list the stock screen waits for: LanguagesList { languageList } sent once the screen is up
  r = r.later.filter(function (f) { return f.msgId === "LanguagesList"; });
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].uiaId, "syssettings");
  assert.deepStrictEqual(r[0].params.payload.languageList.map(function (l) { return l.languageID; }), ["LANGS_US_ENGLISH", "LANGS_UK_ENGLISH", "LANGS_FR_FRENCH", "LANGS_DE_GERMAN", "LANGS_IT_ITALIAN"]);
  assert.deepStrictEqual(r[0].params.payload.languageList[0], { languageID: "LANGS_US_ENGLISH", vrSupport: true, ttsSupport: true });
  open("syssettings", "SelectLanguageConf", { languageID: "LANGS_NA_SPANISH" }, "syssettings/ChangeLanguage", "syssettings/LanguageConf");
  assert.strictEqual(target(ev(F.M, "common", "Global.Yes").now[0]), "syssettings/ChangeLanguage");
  back("syssettings/SystemTab");
  assert.strictEqual(JSON.stringify(F.st), keep);   // nothing was reset or set
  ev(F.M, "common", "Global.IntentSettingsTab", { payload: { settingsTab: "Devices" } });
  open("syssettings", "SelectAppleCarPlay", undefined, "syssettings/DevicesTab", "carplay/DeviceList"); back("syssettings/DevicesTab");

  // vehsettings: the lone SCBS row sends SetSCBS_J36IPM with no payload and changes no value
  enter([["system", "SelectSettings"]]); keep = JSON.stringify(F.st);
  open("vehsettings", "SetSCBS_J36IPM", undefined, "syssettings/DisplayTab", "vehsettings/SBS_SCBS_J36IPM");
  assert.strictEqual(JSON.stringify(F.st), keep);

  // btpairing: the device row opens ConnectionType only from the device list (the delete list sends the same event from its rows)
  enter([["system", "SelectSettings"], ["syssettings", "SelectBluetooth"]]); keep = JSON.stringify(F.st);
  assert.strictEqual(F.M.top(), "btpairing/BTConnectionManager");
  [undefined, {}, { deviceName: "" }, { deviceName: "Nobody" }, { deviceName: 5 }].forEach(function (p) { nofr(sendTo(F.M, "btpairing", "SelectDevice", p), JSON.stringify(p)); });
  assert.strictEqual(F.M.top(), "btpairing/BTConnectionManager");
  r = sendTo(F.M, "btpairing", "SelectDevice", { deviceName: "Pocket Phone" });
  assert.strictEqual(F.M.top(), "btpairing/ConnectionType");
  // the title of ConnectionType reads the cached DeviceName msg, which must come before the screen
  assert.deepStrictEqual(r.now.map(function (f) { return f.msgId || f.ctxtId; }).slice(0, 4), ["DeviceName", "ConnectionType", "ConnectedProfile", "ConnectionType"]);   // msgs first, then the screen
  assert.deepStrictEqual(r.now[0].params.payload, { deviceName: "Pocket Phone" });
  assert.strictEqual(r.now[0].uiaId, "btpairing");
  back("btpairing/BTConnectionManager"); keep = JSON.stringify(F.st);   // opening ConnectionType remembers the device it shows
  open("btpairing", "SelectBluetoothSettings", undefined, "btpairing/BTConnectionManager", "btpairing/BluetoothSettings");
  open("btpairing", "SelectBluetoothInfo", undefined, "btpairing/BluetoothSettings", "btpairing/BluetoothInformation");
  assert.strictEqual(target(ev(F.M, "common", "Global.Yes").now[0]), "btpairing/BluetoothSettings");   // its OK button
  open("btpairing", "ChangePairCode", undefined, "btpairing/BluetoothSettings", "btpairing/ChangePairCode");
  assert.strictEqual(target(ev(F.M, "common", "Global.Cancel").now[0]), "btpairing/BluetoothSettings");
  open("btpairing", "ChangePairCode", undefined, "btpairing/BluetoothSettings", "btpairing/ChangePairCode");
  assert.strictEqual(target(sendTo(F.M, "btpairing", "ChangePairCodeYes", { input: "" }).now[0]), "btpairing/BluetoothSettings");   // no typed code: the code stays
  open("btpairing", "RemoveDevice", undefined, "btpairing/BluetoothSettings", "btpairing/DeleteWhichDevice");
  back("btpairing/BluetoothSettings");
  assert.strictEqual(JSON.stringify(F.st), keep);
})();
console.log("dead_controls_group_a_routes");

// dab Radio Text switch: the answer is RadioTextSettingStatus, a reconnecting page gets the new value, a bad flag changes nothing
(function () {
  var F = dabFresh(), r;
  ev(F.M, "dab", "DisplayDABSettings");
  r = sendTo(F.M, "dab", "UpdateRadioText", { OnOffFlag: true });
  assert.deepStrictEqual(pl(r.now, "RadioTextSettingStatus"), { TextMode: "RADIO_TEXT_SETTING_ON" });
  assert.strictEqual(F.st.dab.radioText, true);
  assert.strictEqual(pl(F.M.connect().now, "RadioTextSettingStatus").TextMode, "RADIO_TEXT_SETTING_ON");
  [undefined, null, {}, { OnOffFlag: 1 }, { OnOffFlag: "true" }, { OnOffFlag: null }].forEach(function (p) { nofr(sendTo(F.M, "dab", "UpdateRadioText", p), JSON.stringify(p)); });
  assert.strictEqual(F.st.dab.radioText, true); assert.strictEqual(F.M.top(), "dab/DABSettings");
  r = sendTo(F.M, "dab", "UpdateRadioText", { OnOffFlag: false });
  assert.deepStrictEqual(pl(r.now, "RadioTextSettingStatus"), { TextMode: "RADIO_TEXT_SETTING_OFF" });
  assert.strictEqual(pl(F.M.connect().now, "RadioTextSettingStatus").TextMode, "RADIO_TEXT_SETTING_OFF");
})();
console.log("dab_radio_text_switch");

// preview/stub/preview/surfaces.js: which stock context entries get a stand-in box (entries mirror the stock shapes)
(function () {
  var decide = require("../stub/preview/surfaces").decide;
  var NAVI = ["NNG_NAVI_ID", "NNG_NAVI_MAP1", "NNG_NAVI_MAP2", "NNG_NAVI_HMI", "NNG_NAVI_TWN"], BG = "common/images/FullTransparent.png";
  var NOTE = "native surface, not rendered in the preview";
  var d = decide({ template: "EmNaviTmplt", properties: { keybrdInputSurface: "NNG_NAVI_ID", visibleSurfaces: NAVI } });
  assert.deepStrictEqual(d, { label: "Navigation map", note: NOTE, detail: NAVI.join(", ") });
  d = decide({ template: "NoCtrlTmplt", properties: { customBgImage: BG, visibleSurfaces: ["NATGUI_SURFACE"] } });
  assert.strictEqual(d.label, "Reverse camera"); assert.strictEqual(d.detail, "NATGUI_SURFACE");
  assert.strictEqual(decide({ template: "NoCtrlTmplt", properties: { visibleSurfaces: ["TV_TOUCH_SURFACE"] } }).label, "Native layer");
  assert.strictEqual(decide({ template: "Dialog3Tmplt", properties: { visibleSurfaces: ["NNG_NAVI_ID"] } }).label, "Navigation map");
  // projection: the transparent no-control screen, with the template and background on the third line
  assert.deepStrictEqual(decide({ template: "NoCtrlTmplt", properties: { customBgImage: BG } }),
    { label: "Projection", note: NOTE, detail: "NoCtrlTmplt, background FullTransparent.png" });
  // the system transition logos get nothing, by surface name, even though they pair the same template and background
  ["TRANLOGO_SURFACE", "TRANLOGOEND_SURFACE", "QUICKTRANLOGO_SURFACE", "EXITLOGO_SURFACE"].forEach(function (n) {
    assert.strictEqual(decide({ template: "NoCtrlTmplt", properties: { customBgImage: BG, visibleSurfaces: [n] } }), null, n);
    assert.strictEqual(decide({ template: "NoCtrlTmplt", properties: { customBgImage: BG, visibleSurfaces: ["NNG_NAVI_ID", n] } }), null, n);
  });
  // nothing for Opera-only entries, other templates with the background, other backgrounds, or no entry
  assert.strictEqual(decide({ template: "ListTmplt", properties: {} }), null);
  assert.strictEqual(decide({ template: "NoCtrlTmplt", properties: { visibleSurfaces: ["JCI_OPERA_PRIMARY"] } }), null);
  assert.strictEqual(decide({ template: "NowPlaying4Tmplt", properties: { customBgImage: BG } }), null);
  assert.strictEqual(decide({ template: "NoCtrlTmplt", properties: { customBgImage: "common/images/Other.png" } }), null);
  assert.strictEqual(decide({ template: "NoCtrlTmplt" }), null);
  assert.strictEqual(decide(null), null);
})();
console.log("native_surface_standin_rules");

// Text typed on the stock keyboard: each answer lands in state, is echoed, and survives leaving the screen.
function lastCtxt(r) { return r.now.filter(function (f) { return f.msgType === "ctxtChg"; }).map(target).pop(); }
function pickMsg(frames, uia, id) { return ef(frames, uia, id)[0]; }
function presetList(F, type) { return F.M.appsdk({ serviceName: "msg", methodName: "GetPresetMessageList", params: { connection_in: 1, context_in: 0, type: type } }).params.list; }
(function () {
  // C1 driverid: the keyboard OK button sends NickNameData; the name goes to the current driver
  var F = dFresh(), r;
  ev(F.M, "driverid", "SelectEditNickname"); assert.strictEqual(F.M.top(), "driverid/Keyboard");
  r = sendTo(F.M, "driverid", "NickNameData", { nickname: "Sam" });
  assert.strictEqual(pickMsg(r.now, "driverid", "DriverList").di_drv_list.drvList[0].drvNickname, "Sam");
  assert.deepStrictEqual(pickMsg(r.now, "driverid", "CurrentDriverDataAsync"), { di_curr_drv_async: { drvId: 1, drvName_exist: true, drvNickname: "Sam" } });
  assert.strictEqual(lastCtxt(r), "driverid/DriverMenu"); assert.strictEqual(F.M.top(), "driverid/DriverMenu");
  assert.strictEqual(F.st.driverid.drivers[0], "Sam");
  assert.strictEqual(pickMsg(F.M.connect().now, "driverid", "DriverList").di_drv_list.drvList[0].drvNickname, "Sam");   // a second read
  // a driver other than the first gets its own name
  sendTo(F.M, "driverid", "SelectDriverID", { driverID: 3 }); ev(F.M, "driverid", "SelectEditNickname");
  sendTo(F.M, "driverid", "NickNameData", { nickname: "Eight888" });
  assert.deepStrictEqual(F.st.driverid.drivers, ["Sam", "", "Eight888", "", ""]);
  // a name the GUI found taken goes out empty: the Nickname dialog opens, its OK button returns, nothing is stored
  ev(F.M, "driverid", "SelectEditNickname"); var keep = JSON.stringify(F.st);
  sendTo(F.M, "driverid", "NickNameData", { nickname: "" });
  assert.strictEqual(F.M.top(), "driverid/Nickname"); assert.strictEqual(JSON.stringify(F.st), keep);
  ev(F.M, "common", "Global.Yes"); assert.strictEqual(F.M.top(), "driverid/Keyboard");
  rejects(F, "driverid", "NickNameData", [undefined, null, {}, { nickname: 5 }, { nickname: null }, { nickname: "NineChars" }, { nickname: ["a"] }]);
})();
console.log("driverid_nickname_from_keyboard");

(function () {
  // C2 netmgmt: SSID, password and WEP key through SubmitKeyboardInput
  var F = fresh(), r;
  ev(F.M, "syssettings", "SelectNetworkManagement"); ev(F.M, "netmgmt", "SelectOtherNetwork");
  assert.strictEqual(F.M.top(), "netmgmt/OtherNetwork");
  r = ev(F.M, "netmgmt", "SelectNameSSID");
  assert.strictEqual(F.M.top(), "netmgmt/KeyboardInput");
  assert.deepStrictEqual(r.now[0].params.payload, { value: null, isPassword: false });   // without it the stock OK button sends nothing
  rejects(F, "netmgmt", "SubmitKeyboardInput", [undefined, {}, { input: "x" }, { input: "Dock-9", type: "pass", isValid: true }, { input: "Dock-9", type: "name", isValid: "true" }, { input: 5, type: "name", isValid: true }]);
  r = sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: "Dock-9", type: "name", isValid: true });
  assert.strictEqual(pickMsg(r.now, "netmgmt", "HiddenNetworkInfo").networkName, "Dock-9");
  assert.strictEqual(F.M.top(), "netmgmt/OtherNetwork");
  assert.strictEqual(pickMsg(F.M.show("netmgmt/OtherNetwork").later, "netmgmt", "HiddenNetworkInfo").networkName, "Dock-9");   // a second read
  assert.strictEqual(ev(F.M, "netmgmt", "SelectNameSSID").now[0].params.payload.value, "Dock-9");
  ev(F.M, "common", "Global.Cancel");
  // password: the GUI says 8 to 63 characters; a verdict that does not match the rule is rejected
  r = ev(F.M, "netmgmt", "SelectPassword");
  assert.deepStrictEqual(r.now[0].params.payload, { value: null, isPassword: true });
  rejects(F, "netmgmt", "SubmitKeyboardInput", [{ input: "short", type: "pass", isValid: true }, { input: "longenough1", type: "pass", isValid: false }]);
  sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: "short", type: "pass", isValid: false });
  assert.strictEqual(F.M.top(), "netmgmt/InvalidPassword"); assert.strictEqual(F.st.netmgmt.HiddenNetworkInfo.password, "");
  ev(F.M, "common", "Global.Yes"); assert.strictEqual(F.M.top(), "netmgmt/KeyboardInput");
  sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: "longenough1", type: "pass", isValid: true });
  assert.strictEqual(F.M.top(), "netmgmt/OtherNetwork"); assert.strictEqual(F.st.netmgmt.HiddenNetworkInfo.password, "longenough1");
  assert.strictEqual(pickMsg(F.M.show("netmgmt/OtherNetwork").later, "netmgmt", "HiddenNetworkInfo").password, "longenough1");
  // a WEP network gets the hex keyboard
  sendTo(F.M, "netmgmt", "SelectSecurityType", { securityType: 2 });
  assert.strictEqual(ev(F.M, "netmgmt", "SelectPassword").now[0].params.payload.isPassword, true); assert.strictEqual(F.M.top(), "netmgmt/WEPKeyboard");
  sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: "12345", type: "wep", isValid: false });
  assert.strictEqual(F.M.top(), "netmgmt/InvalidPassword"); ev(F.M, "common", "Global.Yes");
  sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: "abcdef0123", type: "wep", isValid: true });
  assert.strictEqual(F.st.netmgmt.HiddenNetworkInfo.password, "abcdef0123"); assert.strictEqual(F.M.top(), "netmgmt/OtherNetwork");
  // the Password row of a scanned network keeps its text by bssid and shows it again
  F = fresh(); ev(F.M, "syssettings", "SelectNetworkManagement");
  var n = F.st.netmgmt.ScannedNetworksList.list[1];
  sendTo(F.M, "netmgmt", "SelectNetwork", { wifiNetwork: { ssid: n.name, bssid: n.bssid, netId: n.id, connState: 0, secType: n.securityType, stateFlags: 0 } });
  assert.strictEqual(F.M.top(), "netmgmt/Connect");
  r = sendTo(F.M, "netmgmt", "SelectPassword", { bssid: n.bssid });
  assert.deepStrictEqual(r.now[0].params.payload, { value: null, isPassword: true });
  sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: "lakeside-pass", type: "pass", isValid: true });
  assert.strictEqual(F.M.top(), "netmgmt/Connect"); assert.strictEqual(F.st.netmgmt.passwords[n.bssid], "lakeside-pass");
  assert.strictEqual(sendTo(F.M, "netmgmt", "SelectPassword", { bssid: n.bssid }).now[0].params.payload.value, "lakeside-pass");
  assert.strictEqual(F.st.netmgmt.HiddenNetworkInfo.password, "");
})();
console.log("netmgmt_keyboard_text_is_kept");

// netmgmt: a connect and a disconnect change both network lists; failures end on ConnectionError, which can be left
(function () {
  var OPTIONS = "netmgmt/NetworkOptionsOffAP";
  function start() { var F = fresh(); ev(F.M, "syssettings", "SelectNetworkManagement"); assert.strictEqual(F.M.top(), OPTIONS); return F; }
  function netOf(F, name) { return F.st.netmgmt.ScannedNetworksList.list.filter(function (n) { return n.name === name; })[0]; }
  function pick(F, name) {
    var n = netOf(F, name);
    return sendTo(F.M, "netmgmt", "SelectNetwork", { wifiNetwork: { ssid: n.name, bssid: n.bssid, netId: n.id, connState: n.connectionState, secType: n.securityType, stateFlags: n.stateFlags } });
  }
  function type(F, name, text) {   // the password keyboard of the Connect screen
    var n = netOf(F, name);
    sendTo(F.M, "netmgmt", "SelectPassword", { bssid: n.bssid });
    sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: text, type: "pass", isValid: true });
  }
  function tapConnect(F, name) { return sendTo(F.M, "netmgmt", "SelectVisibleNetworkConnect", { bssid: netOf(F, name).bssid }); }
  // what a page that is shown the options screen again reads: the list msgs after the screen is up
  function lists(F) {
    var was = F.M.top(), later = F.M.show(OPTIONS).later, rem = F.M.show("netmgmt/DeleteNetwork").later;
    F.M.show(was);   // reading the lists leaves the screen where it was
    function st(l) { return l.list.map(function (n) { return n.connectionState; }).join(""); }
    return st(pickMsg(later, "netmgmt", "ScannedNetworksList")) + " " + st(pickMsg(rem, "netmgmt", "RememberedNetworksList"));
  }
  function reason(F) { return pickMsg(F.M.show("netmgmt/ConnectionError").now, "netmgmt", "x") || F.M.show("netmgmt/ConnectionError").now[0].params.payload; }
  var F, r;

  // an open network: the connect row is enabled by the placeholder password, the connect goes back to the options and the lists show it
  F = start();
  assert.strictEqual(lists(F), "1000 10");
  r = pick(F, "Cafe-Open"); assert.strictEqual(F.M.top(), "netmgmt/Connect");
  assert.strictEqual(pickMsg(F.M.show("netmgmt/Connect").later, "netmgmt", "NewNetworkPassword").password, "-");
  F.M.show(OPTIONS); pick(F, "Cafe-Open");
  r = tapConnect(F, "Cafe-Open");
  assert.strictEqual(F.M.top(), OPTIONS); assert.strictEqual(target(r.now.filter(function (f) { return f.ctxtId; })[0]), OPTIONS);
  assert.deepStrictEqual(pickMsg(r.now, "netmgmt", "WifiStatus"), { onOffState: 1, connectedState: 3, transmissionState: 0, signalStrength: 40 });
  assert.strictEqual(lists(F), "0010 00");   // the other network is disconnected, in both lists
  assert.strictEqual(F.st.netmgmt.WifiStatus.signalStrength, 40);
  assert.strictEqual(pickMsg(F.M.show(OPTIONS).later, "netmgmt", "WifiStatus").connectedState, 3);

  // a secured network: the row stays disabled without a key, a refused key ends on ConnectionError, the right key connects
  F = start(); pick(F, "Lakeside-5G");
  assert.strictEqual(pickMsg(F.M.show("netmgmt/Connect").later, "netmgmt", "NewNetworkPassword").password, "");   // no key: the row is disabled
  F.M.show(OPTIONS); pick(F, "Lakeside-5G");
  type(F, "Lakeside-5G", "wrong-pass-1");
  assert.strictEqual(F.M.top(), "netmgmt/Connect");
  assert.strictEqual(pickMsg(F.M.show("netmgmt/Connect").later, "netmgmt", "NewNetworkPassword").password, "wrong-pass-1");
  F.M.show("netmgmt/Connect");
  r = tapConnect(F, "Lakeside-5G");
  assert.strictEqual(F.M.top(), "netmgmt/ConnectionError"); assert.deepStrictEqual(r.now.filter(function (f) { return f.ctxtId; })[0].params.payload, { reasonId: 3 });
  assert.strictEqual(lists(F), "1000 10");   // nothing connected
  F.M.show("netmgmt/ConnectionError");
  r = ev(F.M, "netmgmt", "RetryConnection");   // the same key is refused again: the dialog stays, one screen
  assert.strictEqual(F.M.top(), "netmgmt/ConnectionError"); assert.deepStrictEqual(r.now.filter(function (f) { return f.ctxtId; })[0].params.payload, { reasonId: 3 });
  assert.strictEqual(target(ev(F.M, "common", "Global.Cancel").now[0]), OPTIONS);   // Cancel leaves; one press
  assert.strictEqual(F.M.top(), OPTIONS);
  assert.strictEqual(lists(F), "1000 10");
  // a retry after the key is right
  F = start(); pick(F, "Lakeside-5G"); type(F, "Lakeside-5G", "wrong-pass-1"); tapConnect(F, "Lakeside-5G");
  assert.strictEqual(F.M.top(), "netmgmt/ConnectionError");
  F.st.netmgmt.passwords[netOf(F, "Lakeside-5G").bssid] = "lakeside-pass";
  r = ev(F.M, "netmgmt", "RetryConnection");
  assert.strictEqual(F.M.top(), OPTIONS); assert.strictEqual(lists(F), "0100 00");
  assert.strictEqual(pickMsg(r.now, "netmgmt", "WifiStatus").signalStrength, 64);
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), HOME);   // the dialog left no screen behind
  // the right key typed in the keyboard connects at once
  F = start(); pick(F, "Lakeside-5G"); type(F, "Lakeside-5G", "lakeside-pass"); tapConnect(F, "Lakeside-5G");
  assert.strictEqual(F.M.top(), OPTIONS); assert.strictEqual(lists(F), "0100 00");
  // a network without a key entry takes any typed key; a remembered network needs none
  F = start(); F.st.netmgmt.keys = {}; pick(F, "Lakeside-5G"); type(F, "Lakeside-5G", "anything-1"); tapConnect(F, "Lakeside-5G");
  assert.strictEqual(F.M.top(), OPTIONS); assert.strictEqual(lists(F), "0100 00");
  F = start(); F.st.netmgmt.RememberedNetworksList.list.push(Object.assign({}, netOf(F, "Workshop-WEP"))); F.st.netmgmt.RememberedNetworksList.size = 3;
  pick(F, "Workshop-WEP");
  assert.strictEqual(pickMsg(F.M.show("netmgmt/Connect").later, "netmgmt", "NewNetworkPassword").password, "-");
  F.M.show(OPTIONS); pick(F, "Workshop-WEP"); tapConnect(F, "Workshop-WEP");
  assert.strictEqual(F.M.top(), OPTIONS); assert.strictEqual(lists(F), "0001 001");   // it is in the remembered list too: that entry is connected

  // the other network: the name is looked up in the scan
  F = start(); ev(F.M, "netmgmt", "SelectOtherNetwork");
  ev(F.M, "netmgmt", "SelectNameSSID"); sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: "Lakeside-5G", type: "name", isValid: true });
  ev(F.M, "netmgmt", "SelectPassword"); sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: "lakeside-pass", type: "pass", isValid: true });
  assert.strictEqual(F.M.top(), "netmgmt/OtherNetwork");
  r = ev(F.M, "netmgmt", "SelectConnect");
  assert.strictEqual(F.M.top(), OPTIONS); assert.strictEqual(lists(F), "0100 00");
  F = start(); ev(F.M, "netmgmt", "SelectOtherNetwork");
  ev(F.M, "netmgmt", "SelectNameSSID"); sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: "Nowhere-Net", type: "name", isValid: true });
  r = ev(F.M, "netmgmt", "SelectConnect");
  assert.strictEqual(F.M.top(), "netmgmt/ConnectionError"); assert.deepStrictEqual(r.now.filter(function (f) { return f.ctxtId; })[0].params.payload, { reasonId: 1 });
  assert.strictEqual(lists(F), "1000 10");
  F.st.netmgmt.HiddenNetworkInfo.networkName = "Cafe-Open";   // found now: Retry connects
  ev(F.M, "netmgmt", "RetryConnection");
  assert.strictEqual(F.M.top(), OPTIONS); assert.strictEqual(lists(F), "0010 00");
  F = start(); ev(F.M, "netmgmt", "SelectOtherNetwork"); ev(F.M, "netmgmt", "SelectNameSSID");
  sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: "Lakeside-5G", type: "name", isValid: true });
  ev(F.M, "netmgmt", "SelectConnect");   // no key typed
  assert.strictEqual(F.M.top(), "netmgmt/ConnectionError"); assert.strictEqual(target(ev(F.M, "common", "Global.Cancel").now[0]), OPTIONS);

  // disconnect: the screen of the connected network, then the options with nothing connected
  F = start(); pick(F, "Harbor-Guest"); assert.strictEqual(F.M.top(), "netmgmt/Disconnect");
  r = ev(F.M, "netmgmt", "SelectDisconnect");
  assert.strictEqual(F.M.top(), "netmgmt/DisconnectInfo");   // the dialog stock closes by a timer; the simulator waits for Back
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), OPTIONS); assert.strictEqual(F.M.top(), OPTIONS);   // one Back leaves it
  assert.strictEqual(F.st.netmgmt.WifiStatus.connectedState, 0); assert.strictEqual(F.st.netmgmt.ScannedNetworksList.list[0].connectionState, 0);
  assert.strictEqual(lists(F), "0000 00");
  assert.deepStrictEqual(pickMsg(r.now, "netmgmt", "WifiStatus"), { onOffState: 1, connectedState: 0, transmissionState: 0, signalStrength: 0 });
  assert.strictEqual(pickMsg(F.M.show(OPTIONS).later, "netmgmt", "WifiStatus").connectedState, 0);
  nofr(ev(F.M, "netmgmt", "SelectDisconnect"), "not on the Disconnect screen");
  // and back on: a remembered network connects without a key
  pick(F, "Harbor-Guest");
  assert.strictEqual(pickMsg(F.M.show("netmgmt/Connect").later, "netmgmt", "NewNetworkPassword").password, "-");
  F.M.show(OPTIONS); pick(F, "Harbor-Guest"); tapConnect(F, "Harbor-Guest");
  assert.strictEqual(F.M.top(), OPTIONS); assert.strictEqual(lists(F), "1000 10");

  // inputs that name nothing change nothing
  F = start(); pick(F, "Cafe-Open");
  var keep = JSON.stringify(F.st);
  [undefined, null, {}, { bssid: 5 }, { bssid: "" }, { bssid: "02:00:5e:00:53:99" }].forEach(function (p) { nofr(sendTo(F.M, "netmgmt", "SelectVisibleNetworkConnect", p), JSON.stringify(p)); });
  assert.strictEqual(JSON.stringify(F.st), keep); assert.strictEqual(F.M.top(), "netmgmt/Connect");
  F.M.show(OPTIONS);
  nofr(tapConnect(F, "Cafe-Open"), "not on the Connect screen"); nofr(ev(F.M, "netmgmt", "SelectConnect"), "not on Other network"); nofr(ev(F.M, "netmgmt", "RetryConnection"), "no error shown");
  nofr(ev(F.M, "netmgmt", "ConnectionSetup"), "not on ConnectionRequired");
  F.M.show("netmgmt/ConnectionError"); nofr(ev(F.M, "netmgmt", "RetryConnection"), "no attempt yet");

  // ConnectionRequired: Setup opens the network options of the mode in its place, Cancel leaves
  F = start(); F.M.show("netmgmt/ConnectionRequired");
  r = ev(F.M, "netmgmt", "ConnectionSetup");
  assert.strictEqual(target(r.now[0]), OPTIONS); assert.strictEqual(F.M.top(), OPTIONS);
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), HOME);
  F = start(); F.st.netmgmt.WifiMode.mode = 1; F.M.show("netmgmt/ConnectionRequired");
  assert.strictEqual(target(ev(F.M, "netmgmt", "ConnectionSetup").now[0]), "netmgmt/NetworkOptionsStation");
  F = start(); F.M.show("netmgmt/ConnectionRequired"); assert.strictEqual(target(ev(F.M, "common", "Global.Cancel").now[0]), HOME);
})();
console.log("netmgmt_connect_disconnect_retry_and_errors_leave");

// the OK of DeleteConfirmation deletes: the remembered list loses the network, and deleting the connected one leaves nothing connected
(function () {
  var F = fresh(), r, rem;
  function names(l) { return l.list.map(function (n) { return n.name; }).join(","); }
  function choose(name) { var n = F.st.netmgmt.RememberedNetworksList.list.filter(function (x) { return x.name === name; })[0]; return sendTo(F.M, "netmgmt", "SelectRememberedNetwork", { netId: n.id, name: n.name }); }
  ev(F.M, "syssettings", "SelectNetworkManagement");
  nofr(ev(F.M, "netmgmt", "SelectDelete"), "no confirmation open");
  ev(F.M, "netmgmt", "SelectDeleteWiFiNetwork");
  assert.strictEqual(F.M.top(), "netmgmt/DeleteNetwork");
  r = choose("Old-Router");
  assert.strictEqual(target(r.now[0]), "netmgmt/DeleteConfirmation");
  r = ev(F.M, "netmgmt", "SelectDelete");
  assert.strictEqual(F.M.top(), "netmgmt/DeleteNetwork");   // the delete list is still not empty
  assert.strictEqual(names(pickMsg(r.later, "netmgmt", "RememberedNetworksList")), "Harbor-Guest");   // the list the screen read after the delete
  assert.strictEqual(names(F.st.netmgmt.RememberedNetworksList), "Harbor-Guest"); assert.strictEqual(F.st.netmgmt.RememberedNetworksList.size, 1);
  assert.strictEqual(F.st.netmgmt.WifiStatus.connectedState, 3);   // a network that was not connected changes no connection
  nofr(ev(F.M, "netmgmt", "SelectDelete"), "the dialog is closed");
  // the connected one: disconnected in both lists and in the status, and the last entry sends the page back to the options
  choose("Harbor-Guest");
  r = ev(F.M, "netmgmt", "SelectDelete");
  assert.strictEqual(F.M.top(), "netmgmt/NetworkOptionsOffAP");   // the delete list would be empty
  assert.deepStrictEqual(plu(r.now, "netmgmt", "WifiStatus"), { onOffState: 1, connectedState: 0, transmissionState: 0, signalStrength: 0 });
  assert.strictEqual(F.st.netmgmt.RememberedNetworksList.list.length, 0);
  assert.strictEqual(F.st.netmgmt.ScannedNetworksList.list[0].connectionState, 0);
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), HOME);   // one Back leaves; no screen of the removed dialog is left
  // a second read: reopening the delete list shows the empty list
  ev(F.M, "syssettings", "SelectNetworkManagement"); ev(F.M, "netmgmt", "SelectDeleteWiFiNetwork");
  assert.strictEqual(pickMsg(F.M.show("netmgmt/DeleteNetwork").later, "netmgmt", "RememberedNetworksList").list.length, 0);
})();
console.log("netmgmt_delete_removes_the_remembered_network");
(function () {
  // the limits of the keyboard rules, as the stock GUI checks them: password 8 to 63 characters, WEP key 10 or 26 hex digits
  function rep(c, n) { return new Array(n + 1).join(c); }
  // each case opens its own keyboard on a fresh preview
  function submit(type, text, ok) {
    var F = fresh();
    ev(F.M, "syssettings", "SelectNetworkManagement"); ev(F.M, "netmgmt", "SelectOtherNetwork");
    if (type === "wep") sendTo(F.M, "netmgmt", "SelectSecurityType", { securityType: 2 });
    ev(F.M, "netmgmt", "SelectPassword");
    sendTo(F.M, "netmgmt", "SubmitKeyboardInput", { input: text, type: type, isValid: ok });
    if (ok) { assert.strictEqual(F.M.top(), "netmgmt/OtherNetwork", type + " " + text.length); assert.strictEqual(F.st.netmgmt.HiddenNetworkInfo.password, text); }
    else { assert.strictEqual(F.M.top(), "netmgmt/InvalidPassword", type + " " + text.length); assert.strictEqual(F.st.netmgmt.HiddenNetworkInfo.password, ""); }
  }
  submit("pass", rep("a", 7), false);
  submit("pass", rep("a", 8), true);
  submit("pass", rep("a", 63), true);
  submit("pass", rep("a", 64), false);
  submit("pass", "", false);
  submit("pass", "abcd\nefgh", false);
  submit("wep", rep("A", 9), false);
  submit("wep", rep("a", 10), true);
  submit("wep", rep("0", 11), false);
  submit("wep", rep("f", 24), false);
  submit("wep", rep("F", 26), true);
  submit("wep", rep("1", 27), false);
  submit("wep", rep("g", 10), false);
})();
console.log("netmgmt_keyboard_limits");

(function () {
  // C3, C4 sms: the Message row opens the text list, a row fills the body, Send closes the reply
  var F = fresh(), r;
  ev(F.M, "system", "SelectSms"); sendTo(F.M, "sms", "SelectConversation", { conversation: 1 });
  r = ev(F.M, "sms", "Reply");
  assert.strictEqual(r.now[0].msgId, "ReplyOrSavePayload");   // before the screen, so its ready function finds the rows
  assert.strictEqual(lastCtxt(r), "sms/SMSReply");
  var c = r.now[0].params.payload.composePayload;
  assert.strictEqual(c.body, ""); assert.strictEqual(c.recipients.contacts[0].name, "Rowan Pike"); assert.strictEqual(c.instance.instanceID, 10);
  ev(F.M, "sms", "SelectBody"); assert.strictEqual(F.M.top(), "sms/PresetMessages");
  var list = presetList(F, 0);
  assert.strictEqual(list.presetMessagesCount, F.st.presetMessages.length); assert.strictEqual(list.presetMessages[1], F.st.presetMessages[1]);
  rejects(F, "sms", "SelectPresetBody", [undefined, {}, { body: 5 }, { body: "not in the list" }, { body: "" }]);
  r = sendTo(F.M, "sms", "SelectPresetBody", { body: list.presetMessages[1] });
  assert.strictEqual(pickMsg(r.now, "sms", "ReplyOrSavePayload").composePayload.body, list.presetMessages[1]);
  assert.strictEqual(F.M.top(), "sms/SMSReply"); assert.strictEqual(F.st.sms.draft, list.presetMessages[1]);
  // a second read: the screen shown again sends the body again
  assert.strictEqual(pickMsg(F.M.show("sms/SMSReply").later, "sms", "ReplyOrSavePayload").composePayload.body, list.presetMessages[1]);
  var inbox = JSON.stringify(F.st.sms.messages);
  r = ev(F.M, "sms", "Send");
  assert.deepStrictEqual(pickMsg(r.now, "sms", "MessageSentStatusInSBN"), { MessageSentstate: true });
  assert.strictEqual(F.M.top(), "sms/SMSMessageDetail"); assert.strictEqual(F.st.sms.draft, undefined);
  assert.strictEqual(JSON.stringify(F.st.sms.messages), inbox);   // the text goes nowhere
  // a new reply starts empty; the voice Send is answered alike
  ev(F.M, "sms", "Reply"); ev(F.M, "sms", "SelectBody"); sendTo(F.M, "sms", "SelectPresetBody", { body: list.presetMessages[0] });
  assert.strictEqual(F.st.sms.draft, list.presetMessages[0]);
  ev(F.M, "common", "Global.GoBack");
  assert.strictEqual(pickMsg(ev(F.M, "sms", "Reply").now, "sms", "ReplyOrSavePayload").composePayload.body, "");
  r = ev(F.M, "sms", "SelectSend");
  assert.deepStrictEqual(pickMsg(r.now, "sms", "MessageSentStatusInSBN"), { MessageSentstate: true }); assert.strictEqual(F.M.top(), "sms/SMSMessageDetail");
})();
console.log("sms_reply_text_and_send");

(function () {
  // C5 email: the same flow, with its own msg ids
  var F = fresh(), r;
  ev(F.M, "system", "SelectEmail"); sendTo(F.M, "email", "SelectEmailItem", { emailItem: 1 });
  nofr(ev(F.M, "email", "SelectMessage"), "SelectMessage outside the reply");
  r = ev(F.M, "email", "SelectReply");
  var c = pickMsg(r.now, "email", "SelectReplyPayload").composePayload;
  assert.strictEqual(r.now[0].msgId, "SelectReplyPayload"); assert.strictEqual(lastCtxt(r), "email/EmailReply");
  assert.deepStrictEqual([c.subject, c.body, c.instanceID, c.recipients.contacts[0].name], ["Re: Your loan is due soon", "", { id: 1, name: "Harbor Mail" }, "Harbor Library"]);
  ev(F.M, "common", "Global.GoBack");
  assert.strictEqual(pickMsg(ev(F.M, "email", "SelectReplyAll").now, "email", "SelectReplyAllPayload").composePayload.subject, "Re: Your loan is due soon");
  ev(F.M, "email", "SelectMessage"); assert.strictEqual(F.M.top(), "email/PresetMessages");
  var list = presetList(F, 0);
  rejects(F, "email", "SelectPreset", [undefined, {}, { presetMessage: 5 }, { presetMessage: "not in the list" }]);
  r = sendTo(F.M, "email", "SelectPreset", { presetMessage: list.presetMessages[2] });
  assert.strictEqual(pickMsg(r.now, "email", "DraftMessageData").composePayload.body, list.presetMessages[2]);
  assert.strictEqual(F.M.top(), "email/EmailReply"); assert.strictEqual(F.st.email.draft, list.presetMessages[2]);
  assert.strictEqual(pickMsg(F.M.show("email/EmailReply").later, "email", "DraftMessageData").composePayload.body, list.presetMessages[2]);   // a second read
  var inbox = JSON.stringify(F.st.email.messages);
  r = ev(F.M, "email", "SelectSendMessage");
  assert.deepStrictEqual(pickMsg(r.now, "email", "SBNMessageSentStatus"), { MessageSentstate: true });
  assert.strictEqual(F.M.top(), "email/EmailMessageDetail"); assert.strictEqual(F.st.email.draft, undefined);
  assert.strictEqual(JSON.stringify(F.st.email.messages), inbox);
  ev(F.M, "email", "SelectReply"); r = ev(F.M, "email", "SelectSend");
  assert.deepStrictEqual(pickMsg(r.now, "email", "SBNMessageSentStatus"), { MessageSentstate: true }); assert.strictEqual(F.M.top(), "email/EmailMessageDetail");
})();
console.log("email_reply_text_and_send");

(function () {
  // C6 syssettings: edit and save a preset message (reached by a direct jump)
  var F = fresh(), r;
  F.M.jump("syssettings/PresetMessages");
  assert.strictEqual(presetList(F, 1).presetMessages[1], F.st.presetMessages[1]);
  nofr(ev(F.M, "syssettings", "EditMessage"), "edit before a row was chosen");
  rejects(F, "syssettings", "SelectPresetMessageFromList", [undefined, {}, { messageIndex: 0 }, { messageIndex: 7 }, { messageIndex: "2" }, { messageIndex: 1.5 }]);
  sendTo(F.M, "syssettings", "SelectPresetMessageFromList", { messageIndex: 2 });
  assert.strictEqual(F.M.top(), "syssettings/ComposeMessage");
  var big = new Array(72).join("é") + "ab";   // 71 two-byte characters and two more: 144 bytes
  rejects(F, "syssettings", "SaveMessage", [undefined, {}, { messageData: {} }, { messageData: { msgIndex: 0, editedMessage: "x" } }, { messageData: { msgIndex: 7, editedMessage: "x" } },
    { messageData: { msgIndex: "2", editedMessage: "x" } }, { messageData: { msgIndex: 2, editedMessage: "" } }, { messageData: { msgIndex: 2, editedMessage: 5 } },
    { messageData: { msgIndex: 2, editedMessage: big } }]);
  r = sendTo(F.M, "syssettings", "SaveMessage", { messageData: { msgIndex: 2, editedMessage: "On my way now." } });
  assert.strictEqual(lastCtxt(r), "syssettings/PresetMessages"); assert.strictEqual(F.M.top(), "syssettings/PresetMessages");
  assert.strictEqual(F.st.presetMessages[1], "On my way now.");
  assert.strictEqual(presetList(F, 1).presetMessages[1], "On my way now.");   // a second read, and the message screens see it too
  assert.strictEqual(presetList(F, 0).presetMessages[1], "On my way now.");
  assert.strictEqual(presetList(F, 1).presetMessages[0], "I am driving and will call you back.");
  sendTo(F.M, "syssettings", "SelectPresetMessageFromList", { messageIndex: 1 });
  sendTo(F.M, "syssettings", "SaveMessage", { messageData: { msgIndex: 1, editedMessage: new Array(71).join("é") } });   // exactly 140 bytes
  assert.strictEqual(F.st.presetMessages[0].length, 70);
  ev(F.M, "syssettings", "EditMessage"); assert.strictEqual(F.M.top(), "syssettings/ComposeMessage");
})();
console.log("syssettings_preset_message_edit_and_save");

(function () {
  // C7 favorites: rename a preset (the rename keyboard is reached by a direct jump)
  var F = fresh(), r, names = function () { return favList(F).favList.arr_fav.map(function (f) { return f.name; }); };
  F.M.show(FAV); sendTo(F.M, "favorites", "SelectFavoriteListLong", { favoritesTab: "Radio", favId: 2, position: 1 });
  r = F.M.jump("favorites/QwertyEntry");
  assert.deepStrictEqual(r.now[0].params.payload, { favoritesTab: "Radio", favId: 2 });
  assert.strictEqual(names()[1], "Coastal Jazz");
  rejects(F, "favorites", "RenameFavorite", [undefined, {}, { favId: 2, favoritesTab: "Navigation", displayName: "Gym" }, { favId: 2, favoritesTab: "Radio", displayName: "" },
    { favId: 2, favoritesTab: "Radio", displayName: 5 }, { favId: 99, favoritesTab: "Radio", displayName: "Gym" }, { favId: 2, favoritesTab: "Radio", displayName: new Array(66).join("x") }]);
  sendTo(F.M, "favorites", "RenameFavorite", { favId: 2, favoritesTab: "Radio", displayName: "Gym" });
  assert.notStrictEqual(F.M.top(), "favorites/QwertyEntry");
  assert.deepStrictEqual(names(), ["Harbor FM", "Gym", "Night Owl"]);   // a second read
  assert.strictEqual(F.st.favorites.radio[1].name, "Gym");
})();
console.log("favorites_rename_from_keyboard");

// Radio depth: genre seek, HD tuner, DAB station list, add to favorites.
function msgIds(frames) { return frames.filter(function (f) { return f.msgType === "msg"; }).map(function (f) { return f.msgId; }); }
function favRows(F) { return favList(F).favList.arr_fav; }

// B5: AutoMemory > Genre Seek > GenreSeek > ChangeGenre
(function () {
  var F = fresh(), r; F.M.show("fmradio/NowPlaying");
  assert.strictEqual(target(ev(F.M, "fmradio", "SelectAutoMemory").now[0]), "fmradio/AutoMemory");
  r = ev(F.M, "fmradio", "SelectGenreSeek");
  assert.strictEqual(target(r.now[0]), "fmradio/GenreSeek");
  assert.strictEqual(stat(r.later).freq, 88.1);   // the screen shows the tuner like NowPlaying
  assert.strictEqual(target(ev(F.M, "fmradio", "SelectChangeGenre").now[0]), "fmradio/ChangeGenre");
  // the jazz row (index 14 of the stock list): the next jazz station above 88.1 is 94.7, and the route goes back to GenreSeek
  r = sendTo(F.M, "fmradio", "SelectStationGenre", { genreName: 14 });
  assert.strictEqual(stat(r.now).freq, 94.7);
  assert.strictEqual(lastCtxt(r), "fmradio/GenreSeek"); assert.strictEqual(F.M.top(), "fmradio/GenreSeek");
  assert.strictEqual(F.st.fmradio.freq, 94700); assert.strictEqual(F.st.fmradio.genre, 14);
  assert.strictEqual(stat(F.M.show("fmradio/GenreSeek").later).freq, 94.7);   // a second read
  // pop (9) has two stations: the seek buttons of GenreSeek stay inside the genre
  ev(F.M, "fmradio", "SelectChangeGenre");
  assert.strictEqual(stat(sendTo(F.M, "fmradio", "SelectStationGenre", { genreName: 9 }).now).freq, 105.5);   // 94.7 -> next pop above
  assert.strictEqual(stat(ev(F.M, "fmradio", "SelectSeekNext").now).freq, 88.1);   // wraps inside the genre
  assert.strictEqual(stat(ev(F.M, "fmradio", "SelectSeekNext").now).freq, 105.5);
  assert.strictEqual(stat(ev(F.M, "fmradio", "SelectSeekPrevious").now).freq, 88.1);
  // a genre without a station leaves the tuner where it is and still goes back
  ev(F.M, "fmradio", "SelectChangeGenre");
  r = sendTo(F.M, "fmradio", "SelectStationGenre", { genreName: 20 });
  assert.strictEqual(stat(r.now).freq, 88.1); assert.strictEqual(lastCtxt(r), "fmradio/GenreSeek"); assert.strictEqual(F.st.fmradio.genre, 20);
  assert.strictEqual(stat(ev(F.M, "fmradio", "SelectSeekNext").now).freq, 88.1);   // nothing to seek to
  // the first row sends SelectStationAll without a payload: all stations again
  ev(F.M, "fmradio", "SelectChangeGenre");
  r = ev(F.M, "fmradio", "SelectStationAll");
  assert.strictEqual(lastCtxt(r), "fmradio/GenreSeek"); assert.strictEqual(F.st.fmradio.genre, 0);
  assert.strictEqual(stat(ev(F.M, "fmradio", "SelectSeekNext").now).freq, 91.5);
  // NowPlaying seeks ignore the genre
  var G = fresh(); G.st.fmradio.genre = 14; G.M.show("fmradio/NowPlaying");
  assert.strictEqual(stat(ev(G.M, "fmradio", "SelectSeekNext").now).freq, 91.5);
  // bad genre numbers change nothing
  var keep = JSON.stringify(F.st);
  [undefined, null, {}, { genreName: 0 }, { genreName: 27 }, { genreName: 28 }, { genreName: 30 }, { genreName: "14" }, { genreName: 1.5 }, { genreName: null }].forEach(function (p) {
    assert.strictEqual(sendTo(F.M, "fmradio", "SelectStationGenre", p).now.length, 0, JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st), keep);
  // AM has no such row
  assert.strictEqual(ev(fresh().M, "amradio", "SelectGenreSeek").now.length, 0);
})();
console.log("fm_genre_seek");

// B6: the HD tuner
(function () {
  var F = fresh(), r, hdOf = function (frames) { return pl(frames, "HDTunerStatusInfo"); };
  r = F.M.connect().now;
  assert.deepStrictEqual(pl(r, "SettingStatus"), { setting_type: "HD_SETTING", setting_mode: "OFF" });
  assert.deepStrictEqual(hdOf(r), { HDTunerStatus: { current_playing_sps: "SPS_NONE", HD_radio_error: false, channel_type: "DIGITAL_CHANNEL",
    transmission_type: "DIGITAL_TRANSMISSION", available_sps: [true, true, false, false, false, false, false, false] },
    PrevTransmission_type: "DIGITAL_TRANSMISSION", PrevChannelType: "DIGITAL_CHANNEL" });
  F.M.show("fmradio/NowPlaying");
  assert.strictEqual(target(ev(F.M, "fmradio", "SelectHDChannels").now[0]), "fmradio/HDChannels");
  // while HD is off the rows do nothing
  var row = { FMStationData: { FMFrequency: 88.1, FMPiCode: 1, FMHDSpsNo: "SPS1" } };
  assert.strictEqual(sendTo(F.M, "fmradio", "SelectHDChannel", row).now.length, 0);
  r = ev(F.M, "fmradio", "SelectHDRadioOn");
  assert.deepStrictEqual(ef(r.now, "fmradio", "SettingStatus"), [{ setting_type: "HD_SETTING", setting_mode: "ON" }]); assert.strictEqual(F.st.fmradio.hd, true);
  assert.strictEqual(pl(F.M.connect().now, "SettingStatus").setting_mode, "ON");   // a second read
  // the row of sub-channel 2 makes it the current one; the active mark and the HD label follow HDTunerStatusInfo
  r = sendTo(F.M, "fmradio", "SelectHDChannel", row);
  assert.strictEqual(hdOf(r.now).HDTunerStatus.current_playing_sps, "SPS1"); assert.strictEqual(F.st.fmradio.sps, 1);
  assert.strictEqual(r.now.length, 1);
  assert.strictEqual(hdOf(F.M.show("fmradio/NowPlaying").later).HDTunerStatus.current_playing_sps, "SPS1");
  assert.strictEqual(hdOf(F.M.connect().now).HDTunerStatus.current_playing_sps, "SPS1");
  r = sendTo(F.M, "fmradio", "SelectHDChannel", { FMStationData: { FMFrequency: 88.1, FMPiCode: 1, FMHDSpsNo: "SPS_NONE" } });
  assert.strictEqual(hdOf(r.now).HDTunerStatus.current_playing_sps, "SPS_NONE");
  // a sub-channel the station does not offer, another frequency and bad input are ignored
  var keep = JSON.stringify(F.st);
  [undefined, null, {}, { FMStationData: null }, { FMStationData: { FMFrequency: 88.1, FMHDSpsNo: "SPS2" } }, { FMStationData: { FMFrequency: 88.1, FMHDSpsNo: "SPS8" } },
    { FMStationData: { FMFrequency: 88.1, FMHDSpsNo: 1 } }, { FMStationData: { FMFrequency: 94.7, FMHDSpsNo: "SPS1" } }, { FMStationData: { FMHDSpsNo: "SPS1" } }].forEach(function (p) {
    assert.strictEqual(sendTo(F.M, "fmradio", "SelectHDChannel", p).now.length, 0, JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st), keep);
  // another frequency drops the choice; a frequency without a station is analog only
  sendTo(F.M, "fmradio", "SelectHDChannel", row);
  r = tune(F.M, "fmradio", "TuneUp", 1);
  assert.deepStrictEqual(hdOf(r.now).HDTunerStatus.available_sps, [false, false, false, false, false, false, false, false]);
  assert.strictEqual(hdOf(r.now).HDTunerStatus.channel_type, "ANALOG_CHANNEL");
  r = tune(F.M, "fmradio", "TuneDown", 1);
  assert.strictEqual(hdOf(r.now).HDTunerStatus.current_playing_sps, "SPS_NONE");   // back on 88.1: the old choice is gone
  F.st.fmradio.freq = 94700; assert.deepStrictEqual(hdOf(F.M.show("fmradio/NowPlaying").later).HDTunerStatus.available_sps, [true, true, true, false, false, false, false, false]);
  r = sendTo(F.M, "fmradio", "SelectHDChannel", { FMStationData: { FMFrequency: 94.7, FMPiCode: 3, FMHDSpsNo: "SPS2" } });
  assert.strictEqual(hdOf(r.now).HDTunerStatus.current_playing_sps, "SPS2");
  r = ev(F.M, "fmradio", "SelectHDRadioOff");
  assert.deepStrictEqual(ef(r.now, "fmradio", "SettingStatus"), [{ setting_type: "HD_SETTING", setting_mode: "OFF" }]); assert.strictEqual(F.st.fmradio.hd, false);
  assert.strictEqual(pl(F.M.connect().now, "SettingStatus").setting_mode, "OFF");
})();
console.log("fm_hd_tuner");

// B7: DAB station list
(function () {
  var F = dabFresh(), r = ev(F.M, "dab", "DisplayStationList"), services = F.st.dab.services;
  assert.strictEqual(target(r.now[0]), "dab/StationList"); assert.strictEqual(F.M.top(), "dab/StationList");
  // the stages: ensembles, one component list per ensemble, the end of the update
  assert.deepStrictEqual(msgIds(r.later), ["EnsembleListStatus", "ComponentListStatus", "ComponentListStatus", "FullListUpdateStatus"]);
  assert.deepStrictEqual(ef(r.later, "dab", "ComponentListStatus"), [{ ListStatus: { status: true, ens_id: 4101 } }, { ListStatus: { status: true, ens_id: 4102 } }]);
  assert.deepStrictEqual(pl(r.later, "FullListUpdateStatus"), { FullListUpdate: "FULL_LIST_SUCCESSFUL" });
  assert.strictEqual(msgIds(r.later).indexOf("DabTunerStatus"), -1);   // no progress state
  // the GUI reads each ensemble's components: together they are every service, with the names the rows show
  var rows = [];
  ef(r.later, "dab", "ComponentListStatus").forEach(function (c) {
    var l = F.M.dbapi({ api: "radio", methodName: "DabComponentList", params: { ensId: c.ListStatus.ens_id, index: 0, limit: 255 } });
    assert.strictEqual(l.eCode, 0); assert.strictEqual(l.totalCount, l.componentList.length);
    rows = rows.concat(l.componentList);
  });
  assert.deepStrictEqual(rows, services.map(function (v) { return { ensId: v.ensId, cmpId: v.cmpId, cmpName: v.componentName, srvId: v.sid, srvName: v.serviceName }; }));
  assert.strictEqual(F.M.dbapi({ api: "radio", methodName: "DabComponentList", params: { ensId: 9999 } }).eCode, 1);
  assert.strictEqual(F.M.dbapi({ api: "radio", methodName: "DabComponentList", params: null }).eCode, 1);
  // every entry sends the batch again, the GUI empties its list when it gets the first message
  assert.deepStrictEqual(msgIds(F.M.show("dab/StationList").later), msgIds(r.later));
  // the ensemble row of the finished list
  assert.strictEqual(target(ev(F.M, "dab", "DisplayEnsembleList").now[0]), "dab/EnsembleList");
  ev(F.M, "dab", "DisplayStationList");
  // the list update row empties the GUI cache: the batch comes again
  assert.deepStrictEqual(msgIds(ev(F.M, "dab", "UpdateStationList").now), msgIds(r.later));
  // a row short press tunes that service and the screen stays
  var row = { ComponentDetails: { chNum: "11B", ens_id: 4101, serv_id: 50002, comp_id: 2 } };
  r = sendTo(F.M, "dab", "PlayComponent", row);
  assert.deepStrictEqual(pl(r.now, "ChannelInfo").ChannelInfo, { chNum: "11B", ensId: 4101, sid: 50002, cmpId: 2 });
  assert.strictEqual(F.st.dab.service, 1); assert.strictEqual(F.M.top(), "dab/StationList");
  assert.strictEqual(F.M.dbapi({ api: "radio", methodName: "DabNowPlayingContext", params: {} }).serviceName, "Coast Talk");   // a second read
  sendTo(F.M, "dab", "PlayComponent", { ComponentDetails: { chNum: "12D", ens_id: 4102, serv_id: 50011, comp_id: 1 } });
  assert.strictEqual(F.st.dab.service, 2);
  // a row long press stores the service as a favorite (type 3 row)
  var fav = { componentDetails: { chNum: "12D", ens_id: 4102, serv_id: 50011, comp_id: 1, componentName: "Northline Gold", ensembleName: "Northline Mux", serviceName: "Northline Gold" } };
  assert.strictEqual(sendTo(F.M, "dab", "SelectFavoriteStation", fav).now.length, 0);
  assert.deepStrictEqual(F.st.favorites.radio[3], { band: "dab", ensId: 4102, sid: 50011, cmpId: 1, id: 4 });
  assert.deepStrictEqual(favRows(F)[3], { id: 4, name: "Northline Gold", type: 3, stationName: "Northline Gold", frequency: "" });
  sendTo(F.M, "dab", "SelectFavoriteStation", fav); assert.strictEqual(F.st.favorites.radio.length, 4);   // already stored
  // the favorites tab marks it while it plays, and its row tunes DAB again
  assert.deepStrictEqual(pl(go(F, FAV), "ActiveFavId"), { favId: 4, favPlayStatus: true });
  assert.strictEqual(pl(go(F, FAV), "AudioStatusRadioPlay").radioPlay, "DAB");
  F.st.dab.service = 0; F.st.system.activeSource = "FMRadio";
  r = sendTo(F.M, "favorites", "SelectFavoriteList", { favoritesTab: "Radio", favId: 4, position: 3, selection: "RadioDAB" });
  assert.strictEqual(target(r.now[0]), "dab/NowPlaying"); assert.strictEqual(F.st.dab.service, 2); assert.strictEqual(F.st.system.activeSource, "DAB");
  // ids that name no service change nothing
  var keep = JSON.stringify(F.st);
  [undefined, null, {}, { ComponentDetails: null }, { ComponentDetails: { chNum: "11B", ens_id: 4101, serv_id: 50099, comp_id: 2 } },
    { ComponentDetails: { chNum: "12D", ens_id: 4101, serv_id: 50002, comp_id: 2 } }, { ComponentDetails: { chNum: "11B", ens_id: "4101", serv_id: 50002, comp_id: 2 } }].forEach(function (p) {
    assert.strictEqual(sendTo(F.M, "dab", "PlayComponent", p).now.length, 0, JSON.stringify(p));
  });
  [undefined, null, {}, { componentDetails: null }, { componentDetails: { chNum: "12D", ens_id: 4102, serv_id: 1, comp_id: 1 } }].forEach(function (p) {
    assert.strictEqual(sendTo(F.M, "dab", "SelectFavoriteStation", p).now.length, 0, JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st), keep);
})();
console.log("dab_station_list");

// B3: Global.AddToFavorites (the long press of the Favorites button and of the Tune dial centre)
(function () {
  var F = fresh();
  var add = function (X) { return ev(X.M, "common", "Global.AddToFavorites"); };
  // fm: the tuned station goes to the end of the list; the favorites tab shows it
  F.st.fmradio.freq = 97300; F.M.show("fmradio/NowPlaying");
  assert.strictEqual(add(F).now.length, 0);
  assert.deepStrictEqual(F.st.favorites.radio[3], { band: "fmradio", frequency: 97300, id: 4 });
  assert.deepStrictEqual(favRows(F)[3], { id: 4, name: "Metro Talk", type: 1, stationName: "Metro Talk", frequency: "97.3" });
  assert.strictEqual(favRows(F).length, 4);   // a second read
  add(F); assert.strictEqual(F.st.favorites.radio.length, 4);   // already stored
  // the dial centre on the Tune screen sends the same event
  F.st.fmradio.freq = 101900; F.M.show("fmradio/Tune"); add(F);
  assert.deepStrictEqual(F.st.favorites.radio[4], { band: "fmradio", frequency: 101900, id: 5 });
  // am
  F.st.system.activeSource = "AMRadio"; F.st.amradio.freq = 900; F.M.show("amradio/NowPlaying"); add(F);
  assert.deepStrictEqual(F.st.favorites.radio[5], { band: "amradio", frequency: 900, id: 6 });
  assert.deepStrictEqual(favRows(F)[5], { id: 6, name: "Farm Report", type: 0, stationName: "Farm Report", frequency: "900" });
  // dab
  var D = dabFresh(); add(D);
  assert.deepStrictEqual(D.st.favorites.radio[3], { band: "dab", ensId: 4101, sid: 50001, cmpId: 1, id: 4 });
  assert.deepStrictEqual(favRows(D)[3], { id: 4, name: "Harbor One", type: 3, stationName: "Harbor One", frequency: "" });
  add(D); assert.strictEqual(D.st.favorites.radio.length, 4);
  // a full list takes nothing
  var G = fresh(); G.st.favorites.max = 3; G.st.fmradio.freq = 97300; G.M.show("fmradio/NowPlaying"); add(G);
  assert.strictEqual(G.st.favorites.radio.length, 3);
  // the new id is one above the highest, also after a delete
  var H = fresh(); H.st.favorites.radio.splice(0, 1); H.st.fmradio.freq = 97300; H.M.show("fmradio/NowPlaying"); add(H);
  assert.strictEqual(H.st.favorites.radio[2].id, 4);
  // it stays unanswered for other sources, and for a screen that is not the active radio app's
  var keep, X = fresh();
  X.st.system.activeSource = "USB_A"; X.st.fmradio.freq = 97300; X.M.show("fmradio/NowPlaying"); keep = JSON.stringify(X.st);
  assert.strictEqual(add(X).now.length, 0); assert.strictEqual(JSON.stringify(X.st), keep);
  ["BTAudio", "CD", "AuxIn"].forEach(function (src) { X.st.system.activeSource = src; keep = JSON.stringify(X.st); add(X); assert.strictEqual(JSON.stringify(X.st), keep, src); });
  X.st.system.activeSource = "FMRadio"; X.M.show("amradio/NowPlaying"); keep = JSON.stringify(X.st); add(X); assert.strictEqual(JSON.stringify(X.st), keep);
  X.M.show("system/Entertainment"); add(X); assert.strictEqual(JSON.stringify(X.st), keep);
  X.st.system.activeSource = "DAB"; X.M.show("fmradio/NowPlaying"); keep = JSON.stringify(X.st); add(X); assert.strictEqual(JSON.stringify(X.st), keep);
})();
console.log("radio_add_to_favorites");

// usb audio: the browse screens, built from the one library. Every route here goes through the events of the stock GUI.
var INV = 2147483647;
function flt(cat, a, b, c) {
  return { filterEnum: cat, idLevel1: a === undefined ? INV : a, idLevel2: b === undefined ? INV : b, idLevel3: c === undefined ? INV : c };
}
// the rows the GUI gets for a filter
function lst(U, f, offset, count) {
  var r = U.M.appsdk({ serviceName: "usbms", methodName: "BrowseContext", reqId: 1,
    params: { browseContext: { filterList: { filter: [f] }, offset: offset || 0, count: count === undefined ? 50 : count } } }).params.browseContextReply;
  return { total: r.totalCount, names: r.itemList.map(function (i) { return i.itemName; }), ids: r.itemList.map(function (i) { return i.itemId; }), types: r.itemList.map(function (i) { return i.itemType; }) };
}
function ctxtOf(r) { return r.now.filter(function (f) { return f.msgType === "ctxtChg"; })[0]; }
function screenPayload(r) { return ctxtOf(r).params.payload; }
// one press on the open screen: the event, the screen it opens, the path and the picks it shows
function press(U, id, payload, screen, path) {
  var r = sendTo(U.M, "usbaudio", id, payload), c = ctxtOf(r);
  assert.ok(c, id + " opened nothing");
  assert.strictEqual(target(c), "usbaudio/" + screen, id);
  assert.strictEqual(c.params.payload.path, path, id);
  assert.strictEqual(U.M.top(), "usbaudio/" + screen);
  return c.params.payload;
}
function same(U, id, payload) {   // the press is refused: no frame, no change of state, the screen stays
  var keep = JSON.stringify(U.s), top = U.M.top(), r = sendTo(U.M, "usbaudio", id, payload);
  assert.strictEqual(r.now.length, 0, id + " " + JSON.stringify(payload));
  assert.strictEqual(JSON.stringify(U.s), keep, id + " " + JSON.stringify(payload));
  assert.strictEqual(U.M.top(), top);
}

(function () {
  // the five entry screens, each with the rows of the library
  var U = usb(), p;
  p = screenPayload(ev(U.M, "usbaudio", "BrowsePlaylists"));
  assert.deepStrictEqual(p, { path: "AllPlaylists" });
  assert.deepStrictEqual(lst(U, flt(5)).names, ["Morning Drive.m3u", "Rainy Evening.m3u"]);
  p = screenPayload(ev(U.M, "usbaudio", "BrowseArtists"));
  assert.deepStrictEqual(p, { path: "AllArtists" });
  assert.deepStrictEqual(lst(U, flt(8)).names, ["Lena Hart", "Mara Voss", "The Quiet Engines"]);
  assert.strictEqual(U.M.top(), "usbaudio/Artists");
  p = screenPayload(ev(U.M, "usbaudio", "BrowseAlbums"));
  assert.deepStrictEqual(p, { path: "AllAlbums" });
  assert.deepStrictEqual(lst(U, flt(0)).names, ["City Weather", "Long Road Home", "Night Shift", "Paper Harbor"]);
  p = screenPayload(ev(U.M, "usbaudio", "BrowseGenres"));
  assert.deepStrictEqual(p, { path: "AllGenres" });
  assert.deepStrictEqual(lst(U, flt(14)).names, ["Indie Folk", "Road Rock"]);
  p = screenPayload(ev(U.M, "usbaudio", "BrowseFolders"));
  assert.deepStrictEqual(p, { path: "FolderSongs", folderId: 1, folderName: "/" });
  assert.deepStrictEqual(lst(U, flt(4, 1)), { total: 1, names: ["Albums"], ids: [2], types: [1] });
  assert.strictEqual(U.M.top(), "usbaudio/Folders");
  // the rows come in pages like the song list does
  assert.deepStrictEqual(lst(U, flt(6), 10, 5).names, ["Signal Fade", "Last Exit"]);
  assert.strictEqual(lst(U, flt(6), 10, 5).total, 12);
  assert.deepStrictEqual(lst(U, flt(14), 1, 1).names, ["Road Rock"]);
  // a filter that names nothing lists nothing
  assert.strictEqual(lst(U, flt(17, 9)).total, 0); assert.strictEqual(lst(U, flt(99)).total, 0); assert.strictEqual(lst(U, flt(4, 77)).total, 0);
  assert.strictEqual(lst(U, flt(22, 5)).total, 0); assert.strictEqual(lst(U, flt(3)).total, 0);   // an album filter without the album id
})();
console.log("usb_browse_entry_screens");

(function () {
  // genre, then artist: one album goes straight to its songs, several go to the album list; only the songs of the genre are listed
  var U = usb(), p;
  ev(U.M, "usbaudio", "BrowseGenres");
  p = press(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 0 }, "Artists", "GenreArtists");
  assert.deepStrictEqual(p.metadata, { genreName: "Indie Folk", genreId: 0 });
  assert.deepStrictEqual(lst(U, flt(17, 0)).names, ["Lena Hart", "Mara Voss"]);   // the Quiet Engines are Road Rock
  p = press(U, "BrowseArtistAlbum", { artistName: "Mara Voss", artistId: 1, albumName: "City Weather", albumId: 0 }, "Songs", "Genre_Artist_OneAlbumSongs");
  assert.deepStrictEqual(p.metadata, { genreName: "Indie Folk", genreId: 0, artistName: "Mara Voss", artistId: 1, albumName: "City Weather", albumId: 0 });
  assert.deepStrictEqual(lst(U, flt(19, 0, 1, 0)).names, ["Cold Coffee Sunrise", "Underpass", "Signal Fade"]);   // Last Exit is Road Rock
  // up to the artists and the other artist: two albums, so the album list
  assert.strictEqual(target(ev(U.M, "common", "Global.MenuUp").now[0]), "usbaudio/Artists");
  p = press(U, "BrowseArtistGUI", { artistName: "Lena Hart", artistId: 0 }, "Albums", "Genre_ArtistAlbums");
  assert.deepStrictEqual(p.metadata, { genreName: "Indie Folk", genreId: 0, artistName: "Lena Hart", artistId: 0 });
  assert.deepStrictEqual(lst(U, flt(18, 0, 0)).names, ["Night Shift", "Paper Harbor"]);
  p = press(U, "BrowseAlbumArtist", { albumName: "Paper Harbor", albumId: 3 }, "Songs", "Genre_Artist_AlbumSongs");
  assert.deepStrictEqual(p.metadata, { genreName: "Indie Folk", genreId: 0, artistName: "Lena Hart", artistId: 0, albumName: "Paper Harbor", albumId: 3 });
  assert.deepStrictEqual(lst(U, flt(19, 0, 0, 3)).names, ["Morning Static", "Low Tide Radio"]);
  // the deepest level plays, and next and previous stay inside the list that the song was played from
  var r = sendTo(U.M, "usbaudio", "PlaySongIndex", { filter: flt(19, 0, 0, 3), objectId: 1 });
  assert.strictEqual(U.s.usbaudio.playing, 1); assert.strictEqual(U.M.top(), "usbaudio/NowPlaying");
  assert.deepStrictEqual(msgOf(r.now, "NowPlayingData").params.payload.filters, flt(19, 0, 0, 3));
  assert.strictEqual(msgOf(r.now, "ObjectInfo").params.payload.trackIdOffSetInList, 1);
  assert.strictEqual(msgOf(ev(U.M, "common", "Global.Next").now, "ObjectInfo").params.payload.title, "Morning Static");
  assert.strictEqual(U.s.usbaudio.playing, 0);
  ev(U.M, "common", "Global.Previous");
  assert.strictEqual(U.s.usbaudio.playing, 1);
  ev(U.M, "common", "Global.Next"); ev(U.M, "common", "Global.Next");
  assert.strictEqual(U.s.usbaudio.playing, 1);   // two steps through a list of two
  // all songs again after a song was played from the song list
  sendTo(U.M, "usbaudio", "PlaySongIndex", { filter: flt(6), objectId: 5 });
  ev(U.M, "common", "Global.Next");
  assert.strictEqual(U.s.usbaudio.playing, 6);
})();
console.log("usb_browse_genre_artist_album_songs");

(function () {
  // a Road Rock artist has a single album in the genre; the other path through the genre leads to every album
  var U = usb();
  ev(U.M, "usbaudio", "BrowseGenres");
  press(U, "BrowseGenre", { genreName: "Road Rock", genreId: 1 }, "Artists", "GenreArtists");
  assert.deepStrictEqual(lst(U, flt(17, 1)).names, ["Mara Voss", "The Quiet Engines"]);
  press(U, "BrowseArtistAlbum", { artistName: "Mara Voss", artistId: 1, albumName: "City Weather", albumId: 0 }, "Songs", "Genre_Artist_OneAlbumSongs");
  assert.deepStrictEqual(lst(U, flt(19, 1, 1, 0)).names, ["Last Exit"]);
  ev(U.M, "common", "Global.MenuUp");
  press(U, "BrowseAll", {}, "Albums", "Genre_AllAlbums");
  assert.deepStrictEqual(lst(U, flt(15, 1)).names, ["City Weather", "Long Road Home"]);
  press(U, "BrowseAlbumArtist", { albumName: "City Weather", albumId: 0 }, "Songs", "Genre_AllAlbums_AlbumSongs");
  assert.deepStrictEqual(lst(U, flt(16, 1, 0)).names, ["Last Exit"]);
  ev(U.M, "common", "Global.MenuUp");
  press(U, "BrowseAll", {}, "Songs", "Genre_AllAlbums_AllSongs");
  assert.deepStrictEqual(lst(U, flt(21, 1)).names, ["Northbound", "Gravel and Rain", "Seventh Mile", "Dashboard Light", "Last Exit"]);
  // the all-artists row of the genre list, and the rows below it
  ev(U.M, "usbaudio", "BrowseGenres");
  press(U, "BrowseAll", {}, "Artists", "GenresAllArtists");
  assert.deepStrictEqual(lst(U, flt(8)).names, ["Lena Hart", "Mara Voss", "The Quiet Engines"]);
  press(U, "BrowseArtistGUI", { artistName: "Lena Hart", artistId: 0 }, "Albums", "GenresAllArtists_ArtistAlbums");
  press(U, "BrowseAlbumArtist", { albumName: "Night Shift", albumId: 2 }, "Songs", "GenresAllArtists_Artist_AlbumSongs");
  assert.deepStrictEqual(lst(U, flt(10, 0, 2)).names, ["Glass Avenue", "Slow Lanterns"]);
  ev(U.M, "common", "Global.MenuUp");
  press(U, "BrowseAll", {}, "Songs", "GenresAllArtists_Artist_AllSongs");
  assert.deepStrictEqual(lst(U, flt(11, 0)).names, ["Morning Static", "Low Tide Radio", "Glass Avenue", "Slow Lanterns"]);
  ev(U.M, "common", "Global.MenuUp"); ev(U.M, "common", "Global.MenuUp");
  press(U, "BrowseArtistAlbum", { artistName: "The Quiet Engines", artistId: 2, albumName: "Long Road Home", albumId: 1 }, "Songs", "GenresAllArtists_Artist_OneAlbumSongs");
  ev(U.M, "common", "Global.MenuUp");
  press(U, "BrowseAll", {}, "Albums", "GenresAllArtists_AllAlbums");
  assert.strictEqual(lst(U, flt(0)).total, 4);
  press(U, "BrowseAlbumArtist", { albumName: "Paper Harbor", albumId: 3 }, "Songs", "GenresAllArtists_AllAlbums_AlbumSongs");
  assert.deepStrictEqual(lst(U, flt(3, 3)).names, ["Morning Static", "Low Tide Radio"]);
  ev(U.M, "common", "Global.MenuUp");
  press(U, "BrowseAll", {}, "Songs", "GenresAllArtists_AllAlbums_AllSongs");
  assert.strictEqual(lst(U, flt(6)).total, 12);
})();
console.log("usb_browse_genre_other_paths");

(function () {
  // artists: the album count decides between the album list and the songs
  var U = usb();
  ev(U.M, "usbaudio", "BrowseArtists");
  press(U, "BrowseArtistGUI", { artistName: "Lena Hart", artistId: 0 }, "Albums", "ArtistAlbums");
  assert.deepStrictEqual(lst(U, flt(9, 0)).names, ["Night Shift", "Paper Harbor"]);
  press(U, "BrowseAlbumArtist", { albumName: "Night Shift", albumId: 2 }, "Songs", "Artist_AlbumSongs");
  assert.deepStrictEqual(lst(U, flt(10, 0, 2)).names, ["Glass Avenue", "Slow Lanterns"]);
  ev(U.M, "common", "Global.MenuUp");
  press(U, "BrowseAll", {}, "Songs", "Artist_AllSongs");
  assert.strictEqual(lst(U, flt(11, 0)).total, 4);
  ev(U.M, "common", "Global.MenuUp"); ev(U.M, "common", "Global.MenuUp");
  assert.strictEqual(U.M.top(), "usbaudio/Artists");
  press(U, "BrowseArtistAlbum", { artistName: "The Quiet Engines", artistId: 2, albumName: "Long Road Home", albumId: 1 }, "Songs", "Artist_OneAlbumSongs");
  assert.deepStrictEqual(lst(U, flt(10, 2, 1)).names, ["Northbound", "Gravel and Rain", "Seventh Mile", "Dashboard Light"]);
  ev(U.M, "common", "Global.MenuUp");
  press(U, "BrowseAll", {}, "Albums", "AllArtistsAllAlbums");
  press(U, "BrowseAlbumArtist", { albumName: "City Weather", albumId: 0 }, "Songs", "ArtistsAllAlbums_AlbumSongs");
  assert.deepStrictEqual(lst(U, flt(3, 0)).names, ["Cold Coffee Sunrise", "Underpass", "Signal Fade", "Last Exit"]);
  ev(U.M, "common", "Global.MenuUp");
  press(U, "BrowseAll", {}, "Songs", "ArtistsAllAlbums_AllSongs");
  assert.strictEqual(lst(U, flt(6)).total, 12);
  // albums
  ev(U.M, "usbaudio", "BrowseAlbums");
  press(U, "BrowseAlbumArtist", { albumName: "Long Road Home", albumId: 1 }, "Songs", "AlbumSongs");
  assert.strictEqual(lst(U, flt(3, 1)).total, 4);
  ev(U.M, "common", "Global.MenuUp");
  press(U, "BrowseAll", {}, "Songs", "AlbumsAllSongs");
  assert.strictEqual(lst(U, flt(6)).total, 12);
  // the deepest list of an album plays the song that was pressed, and the queue is that album
  sendTo(U.M, "usbaudio", "PlaySongIndex", { filter: flt(3, 1), objectId: 3 });
  assert.strictEqual(U.s.usbaudio.playing, 7);
  ev(U.M, "common", "Global.Next");
  assert.strictEqual(U.s.usbaudio.playing, 4);   // the four songs of the album
})();
console.log("usb_browse_artist_and_album_paths");

(function () {
  // a playlist keeps the order of its entries and names itself in the now playing data
  var U = usb(), r, p;
  ev(U.M, "usbaudio", "BrowsePlaylists");
  p = press(U, "BrowsePlaylist", { playlistName: "Rainy Evening.m3u", playlistId: 1 }, "Songs", "PlaylistSongs");
  assert.deepStrictEqual(p.metadata, { playlistName: "Rainy Evening.m3u", playlistId: 1 });
  assert.deepStrictEqual(lst(U, flt(22, 1)).names, ["Slow Lanterns", "Underpass", "Seventh Mile"]);
  assert.deepStrictEqual(lst(U, flt(22, 1)).ids, [3, 9, 6]);
  r = sendTo(U.M, "usbaudio", "PlaySongIndex", { filter: flt(22, 1), objectId: 2 });
  assert.strictEqual(U.s.usbaudio.playing, 6);
  assert.strictEqual(msgOf(r.now, "NowPlayingData").params.payload.playListName, "Rainy Evening.m3u");
  assert.strictEqual(msgOf(r.now, "NowPlayingData").params.payload.trackIdOffSetInList, 2);
  ev(U.M, "common", "Global.Next");
  assert.strictEqual(U.s.usbaudio.playing, 3);   // wraps inside the playlist
  ev(U.M, "common", "Global.Previous");
  assert.strictEqual(U.s.usbaudio.playing, 6);
  // the other playlist
  ev(U.M, "usbaudio", "BrowsePlaylists");
  press(U, "BrowsePlaylist", { playlistName: "Morning Drive.m3u", playlistId: 0 }, "Songs", "PlaylistSongs");
  assert.deepStrictEqual(lst(U, flt(22, 0)).ids, [0, 4, 8, 5]);
})();
console.log("usb_browse_playlists");

(function () {
  // folders: a folder row opens the folder, the files play, and the folder name comes from the device
  var U = usb(), p, r;
  ev(U.M, "usbaudio", "BrowseFolders");
  p = press(U, "BrowseFolder", { folderId: 2, folderName: "Albums" }, "Folders", "FolderSongs");
  assert.deepStrictEqual(p, { path: "FolderSongs", folderId: 2, folderName: "Albums" });
  assert.deepStrictEqual(lst(U, flt(4, 2)).names, ["Paper Harbor", "Night Shift", "Long Road Home", "City Weather"]);
  assert.deepStrictEqual(lst(U, flt(4, 2)).types, [1, 1, 1, 1]);
  p = press(U, "BrowseFolder", { folderId: 5, folderName: "Long Road Home" }, "Folders", "FolderSongs");
  assert.strictEqual(p.folderId, 5);
  assert.deepStrictEqual(lst(U, flt(4, 5)), { total: 4, names: ["Northbound", "Gravel and Rain", "Seventh Mile", "Dashboard Light"], ids: [4, 5, 6, 7], types: [2, 2, 2, 2] });
  r = sendTo(U.M, "usbaudio", "PlaySongIndex", { filter: flt(4, 5), objectId: 2 });
  assert.strictEqual(U.s.usbaudio.playing, 6);
  assert.deepStrictEqual(msgOf(r.now, "NowPlayingData").params.payload.filters, flt(4, 5));
  ev(U.M, "common", "Global.Next");
  assert.strictEqual(U.s.usbaudio.playing, 7);
  ev(U.M, "common", "Global.Next");
  assert.strictEqual(U.s.usbaudio.playing, 4);   // the four files of the folder, not the twelve songs
  // folder info: the name of a folder and of the one above it
  function info(id) { return U.M.appsdk({ serviceName: "usbms", methodName: "GetBrowseFolderInfo", reqId: 3, params: { getBrowseFolderInfo: { itemId: id } } }).params.getBrowseFolderInfoReply; }
  assert.deepStrictEqual(info(5), { result: 0, folderName: "Long Road Home", parentId: 2, parentName: "Albums" });
  assert.deepStrictEqual(info(2), { result: 0, folderName: "Albums", parentId: 1, parentName: "/" });
  assert.strictEqual(info(1).result, 0); assert.strictEqual(info(1).parentId, INV);
  assert.strictEqual(info(77).result, 1);
  assert.strictEqual(U.M.appsdk({ serviceName: "usbms", methodName: "GetBrowseFolderInfo", reqId: 3, params: {} }).params.getBrowseFolderInfoReply.result, 1);
  // the all-songs row of a folder lists every file below it
  U = usb(); ev(U.M, "usbaudio", "BrowseFolders");
  press(U, "BrowseFolder", { folderId: 2, folderName: "Albums" }, "Folders", "FolderSongs");
  p = press(U, "BrowseAll", {}, "Folders", "FolderAllSongs");
  assert.deepStrictEqual(p, { path: "FolderAllSongs", folderId: 2, folderName: "Albums" });
  assert.strictEqual(lst(U, flt(7, 2)).total, 12);
  assert.strictEqual(lst(U, flt(7, 5)).total, 4);
  r = sendTo(U.M, "usbaudio", "PlaySongIndex", { filter: flt(7, 2), objectId: 11 });
  assert.strictEqual(U.s.usbaudio.playing, 11);
})();
console.log("usb_browse_folders");

(function () {
  // menu up walks back through every level that was opened, then to the root menu and the source menu
  var U = usb(), seen = [];
  function up() { var r = ev(U.M, "common", "Global.MenuUp"); seen.push(target(ctxtOf(r)) + ":" + screenPayload(r).path); }
  ev(U.M, "usbaudio", "BrowseGenres");
  press(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 0 }, "Artists", "GenreArtists");
  press(U, "BrowseArtistGUI", { artistName: "Lena Hart", artistId: 0 }, "Albums", "Genre_ArtistAlbums");
  press(U, "BrowseAlbumArtist", { albumName: "Paper Harbor", albumId: 3 }, "Songs", "Genre_Artist_AlbumSongs");
  up(); up(); up();
  assert.deepStrictEqual(seen, ["usbaudio/Albums:Genre_ArtistAlbums", "usbaudio/Artists:GenreArtists", "usbaudio/Genres:AllGenres"]);
  assert.strictEqual(target(ev(U.M, "common", "Global.MenuUp").now[0]), "usbaudio/USBAudio");
  assert.strictEqual(target(ev(U.M, "common", "Global.MenuUp").now[0]), "system/Entertainment");
})();
console.log("usb_menu_up_walks_the_trail");

(function () {
  // menu up inside folders, and a screen that the GUI page opened directly
  var U = usb(), r;
  ev(U.M, "usbaudio", "BrowseFolders");
  press(U, "BrowseFolder", { folderId: 2, folderName: "Albums" }, "Folders", "FolderSongs");
  press(U, "BrowseFolder", { folderId: 5, folderName: "Long Road Home" }, "Folders", "FolderSongs");
  r = ev(U.M, "common", "Global.MenuUp");
  assert.strictEqual(target(ctxtOf(r)), "usbaudio/Folders"); assert.strictEqual(screenPayload(r).folderId, 2);
  r = ev(U.M, "common", "Global.MenuUp");
  assert.strictEqual(screenPayload(r).folderId, 1);
  assert.strictEqual(target(ev(U.M, "common", "Global.MenuUp").now[0]), "usbaudio/USBAudio");
  // the main menu starts a fresh walk: the trail of the last visit is gone. Stop in a deep list (trail not empty),
  // open the main menu again through the event the GUI sends, press a row, and one menu up lands on the main menu.
  U = usb();
  ev(U.M, "usbaudio", "BrowseGenres");
  press(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 0 }, "Artists", "GenreArtists");
  press(U, "BrowseArtistGUI", { artistName: "Lena Hart", artistId: 0 }, "Albums", "Genre_ArtistAlbums");
  assert.strictEqual(U.s.usbaudio.trail.length, 2);   // the two folder levels that were opened
  assert.strictEqual(target(ev(U.M, "usbaudio", "SelectRootFolder").now[0]), "usbaudio/USBAudio");
  ev(U.M, "usbaudio", "BrowseGenres");
  assert.strictEqual(target(ev(U.M, "common", "Global.MenuUp").now[0]), "usbaudio/USBAudio");
  // a list that was shown without the main menu opening it starts at its first view, and stale views are dropped
  U = usb();
  assert.strictEqual(U.M.show("usbaudio/Genres").now[0].params.payload.path, "AllGenres");
  assert.strictEqual(U.M.show("usbaudio/Playlists").now[0].params.payload.path, "AllPlaylists");
  assert.strictEqual(U.M.show("usbaudio/Albums").now[0].params.payload.path, "AllAlbums");
  assert.deepStrictEqual(U.M.show("usbaudio/Folders").now[0].params.payload, { path: "FolderSongs", folderId: 1, folderName: "/" });
  ev(U.M, "usbaudio", "BrowseGenres"); press(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 0 }, "Artists", "GenreArtists");
  assert.strictEqual(U.M.show("usbaudio/Songs").now[0].params.payload.path, "AllSongs");
  assert.strictEqual(target(ev(U.M, "common", "Global.MenuUp").now[0]), "usbaudio/USBAudio");
})();
console.log("usb_menu_up_through_folders_and_fresh_screens");

(function () {
  // the filter of the open view: the enum and the id levels of the paths that no press leaves
  var UB = require("./usbbrowse.js"), U = usb(), f = function () { return UB.filterOf(U.s.usbaudio.view); };
  ev(U.M, "usbaudio", "BrowseGenres");
  press(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 0 }, "Artists", "GenreArtists");
  assert.deepStrictEqual(f(), flt(17, 0));
  // genre and artist have the same id in the stock fixture, so a second library tells the id levels apart
  var t = JSON.parse(JSON.stringify(U.s.usbaudio.tracks)); t[0].genre = "Ambient";
  U = usb({ tracks: t.concat([Object.assign({}, t[0], { genre: "Ambient" })]) });
  ev(U.M, "usbaudio", "BrowseGenres");
  press(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 1 }, "Artists", "GenreArtists");
  press(U, "BrowseArtistGUI", { artistName: "Lena Hart", artistId: 0 }, "Albums", "Genre_ArtistAlbums");
  assert.deepStrictEqual(f(), flt(18, 1, 0));
  // the folder "All songs" list
  U = usb();
  ev(U.M, "usbaudio", "BrowseFolders");
  press(U, "BrowseFolder", { folderId: 2, folderName: "Albums" }, "Folders", "FolderSongs");
  assert.deepStrictEqual(f(), flt(4, 2));
  press(U, "BrowseAll", {}, "Folders", "FolderAllSongs");
  assert.deepStrictEqual(f(), flt(7, 2));
})();
console.log("usb_open_view_filters");

(function () {
  // presses that do not fit leave the screen and the state alone
  var U = usb();
  same(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 0 });   // the now playing screen has no list
  ev(U.M, "usbaudio", "BrowseGenres");
  same(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 1 });   // the name does not belong to the id
  same(U, "BrowseGenre", { genreName: "Nothing", genreId: 7 });
  same(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 0.5 });
  same(U, "BrowseGenre", { genreName: "Indie Folk", genreId: "0" });
  same(U, "BrowseGenre", {});
  same(U, "BrowsePlaylist", { playlistName: "Morning Drive.m3u", playlistId: 0 });   // a playlist is not a row of this list
  same(U, "BrowseArtistGUI", { artistName: "Lena Hart", artistId: 0 });
  same(U, "BrowseAlbumArtist", { albumName: "Paper Harbor", albumId: 3 });
  same(U, "BrowseFolder", { folderId: 2, folderName: "Albums" });
  press(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 0 }, "Artists", "GenreArtists");
  same(U, "BrowseArtistGUI", { artistName: "Mara Voss", artistId: 1 });   // one album: the GUI would send BrowseArtistAlbum
  same(U, "BrowseArtistAlbum", { artistName: "Lena Hart", artistId: 0, albumName: "Paper Harbor", albumId: 3 });   // two albums
  same(U, "BrowseArtistAlbum", { artistName: "Mara Voss", artistId: 1, albumName: "Night Shift", albumId: 2 });   // not her album
  same(U, "BrowseArtistAlbum", { artistName: "The Quiet Engines", artistId: 2, albumName: "Long Road Home", albumId: 1 });   // not in this genre
  same(U, "BrowseArtistGUI", { artistName: "Lena Hart", artistId: 1 });
  same(U, "BrowseGenre", { genreName: "Indie Folk", genreId: 0 });   // a genre is not a row of the artist list
  // folders: only a folder row of the open folder opens
  ev(U.M, "usbaudio", "BrowseFolders");
  same(U, "BrowseFolder", { folderId: 3, folderName: "Paper Harbor" });   // below the root, but not directly
  same(U, "BrowseFolder", { folderId: 77, folderName: "Nothing" });
  same(U, "BrowseFolder", { folderId: 1, folderName: "/" });
  press(U, "BrowseFolder", { folderId: 2, folderName: "Albums" }, "Folders", "FolderSongs");
  same(U, "BrowseFolder", { folderId: 2, folderName: "Albums" });   // not a row of itself
  press(U, "BrowseFolder", { folderId: 5, folderName: "Long Road Home" }, "Folders", "FolderSongs");
  same(U, "BrowseFolder", { folderId: 6, folderName: "City Weather" });   // a sibling
  // a file press: an unknown filter, an id that names nothing, a row outside the list, a folder row, a bad index
  var keep = JSON.stringify(U.s);
  [{ filter: flt(99), objectId: 0 }, { filter: "all", objectId: 0 }, { filter: flt(21, 9), objectId: 0 }, { filter: flt(19, 0, 0, 3), objectId: 2 },
   { filter: flt(4, 2), objectId: 0 }, { filter: flt(6), objectId: 0.5 }, { filter: flt(6), objectId: -1 }, { filter: flt(6), objectId: "1" },
   { filter: flt(22, 4), objectId: 0 }, { filter: flt(4, 77), objectId: 0 }, { filter: flt(7, 5), objectId: 4 }].forEach(function (p) {
    same(U, "PlaySongIndex", p);
  });
  assert.strictEqual(JSON.stringify(U.s), keep);
  // a press on a list from before the screen changed to another list is refused too
  U.M.show("usbaudio/Genres");
  same(U, "BrowseFolder", { folderId: 5, folderName: "Long Road Home" });
})();
console.log("usb_browse_bad_input_keeps_state");

// usb audio: hold of prev and next, and the progress bar
function elapsed(U) { return U.s.usbaudio.elapsed || 0; }
(function () {
  var U = usb(), r, t0 = U.s.usbaudio.tracks[0].duration;
  assert.strictEqual(t0, 201);
  // the start of a hold changes nothing on its own
  assert.strictEqual(ev(U.M, "common", "Global.NextHoldStart").now.length, 0); assert.strictEqual(elapsed(U), 0);
  // its end moves the position one step forward and says so
  r = ev(U.M, "common", "Global.NextHoldStop");
  assert.strictEqual(elapsed(U), 10);
  assert.deepStrictEqual(msgOf(r.now, "PlaybackStatus").params.payload, { deviceId: 1, trackDuration: 201, elapsedTime: 10 });
  // a second stop without a start, and a stop of the other button, change nothing
  assert.strictEqual(ev(U.M, "common", "Global.NextHoldStop").now.length, 0); assert.strictEqual(elapsed(U), 10);
  ev(U.M, "common", "Global.NextHoldStart");
  assert.strictEqual(ev(U.M, "common", "Global.PreviousHoldStop").now.length, 0); assert.strictEqual(elapsed(U), 10);
  ev(U.M, "common", "Global.NextHoldStop"); assert.strictEqual(elapsed(U), 20);   // the hold is still pending: its own stop applies it
  // backwards, and the ends of the track hold the position
  ev(U.M, "common", "Global.PreviousHoldStart"); r = ev(U.M, "common", "Global.PreviousHoldStop");
  assert.strictEqual(elapsed(U), 10); assert.strictEqual(msgOf(r.now, "PlaybackStatus").params.payload.elapsedTime, 10);
  ev(U.M, "common", "Global.PreviousHoldStart"); ev(U.M, "common", "Global.PreviousHoldStop");
  ev(U.M, "common", "Global.PreviousHoldStart"); ev(U.M, "common", "Global.PreviousHoldStop");
  assert.strictEqual(elapsed(U), 0);   // not below 0
  var n; for (n = 0; n < 25; n++) { ev(U.M, "common", "Global.NextHoldStart"); r = ev(U.M, "common", "Global.NextHoldStop"); }
  assert.strictEqual(elapsed(U), t0);   // not past the end
  assert.strictEqual(msgOf(r.now, "PlaybackStatus").params.payload.elapsedTime, t0);
  // pause and resume keep the position; a new track starts at 0 whichever way it starts
  ev(U.M, "common", "Global.Pause"); ev(U.M, "common", "Global.Resume"); assert.strictEqual(elapsed(U), t0);
  r = ev(U.M, "common", "Global.Next");
  assert.strictEqual(elapsed(U), 0); assert.strictEqual(msgOf(r.now, "PlaybackStatus").params.payload.elapsedTime, 0);
  ev(U.M, "common", "Global.NextHoldStart"); ev(U.M, "common", "Global.NextHoldStop"); assert.strictEqual(elapsed(U), 10);
  ev(U.M, "common", "Global.Previous"); assert.strictEqual(elapsed(U), 0);
  ev(U.M, "common", "Global.NextHoldStart"); ev(U.M, "common", "Global.NextHoldStop");
  sendTo(U.M, "usbaudio", "PlaySongIndex", { filter: flt(6), objectId: 2 }); assert.strictEqual(elapsed(U), 0);
  // a hold that was under way when the track changed does not carry over
  ev(U.M, "common", "Global.NextHoldStart"); ev(U.M, "common", "Global.Next");
  ev(U.M, "common", "Global.NextHoldStop"); assert.strictEqual(elapsed(U), 0);
  ev(U.M, "common", "Global.PreviousHoldStart"); sendTo(U.M, "usbaudio", "PlaySongIndex", { filter: flt(6), objectId: 0 });
  ev(U.M, "common", "Global.PreviousHoldStop"); assert.strictEqual(elapsed(U), 0);
  ev(U.M, "common", "Global.NextHoldStop"); assert.strictEqual(elapsed(U), 0);
  // the step is the same on a longer track and ends at its length
  sendTo(U.M, "usbaudio", "PlaySongIndex", { filter: flt(6), objectId: 11 });
  ev(U.M, "common", "Global.NextHoldStart"); ev(U.M, "common", "Global.NextHoldStop"); assert.strictEqual(elapsed(U), 10);
  // the new position is what the screen shows the next time
  assert.strictEqual(msgOf(U.M.show("usbaudio/NowPlaying").later, "PlaybackStatus").params.payload.elapsedTime, 10);
  // the hold buttons answer only while USB is the source
  var G = fresh(); ev(G.M, "common", "Global.NextHoldStart"); assert.strictEqual(ev(G.M, "common", "Global.NextHoldStop").now.length, 0);
  assert.strictEqual(G.st.usbaudio.elapsed, undefined); assert.strictEqual(G.st.usbaudio.seek, undefined);
  // an empty device has nothing to seek
  var E = usb({ tracks: [] }); ev(E.M, "common", "Global.NextHoldStart");
  assert.strictEqual(ev(E.M, "common", "Global.NextHoldStop").now.length, 0); assert.strictEqual(E.s.usbaudio.seek, undefined);
})();
console.log("usb_hold_seeks_one_step");

(function () {
  var U = usb(), r;   // track 0 is 201 seconds
  function jumpTo(percent) { return sendTo(U.M, "usbaudio", "PlaybackJumpToPosition", { percent: percent }); }
  r = jumpTo(50);
  assert.strictEqual(elapsed(U), 101);
  assert.deepStrictEqual(msgOf(r.now, "PlaybackStatus").params.payload, { deviceId: 1, trackDuration: 201, elapsedTime: 101 });
  jumpTo(0); assert.strictEqual(elapsed(U), 0);
  jumpTo(100); assert.strictEqual(elapsed(U), 201);
  jumpTo(25); assert.strictEqual(elapsed(U), 50);
  // outside the track, not a whole number, not a number: nothing moves and nothing is sent
  [-1, 101, 1000, 50.5, "50", null, NaN, Infinity, undefined, {}, [50]].forEach(function (bad) {
    var keep = JSON.stringify(U.s);
    assert.strictEqual(jumpTo(bad).now.length, 0, String(bad));
    assert.strictEqual(JSON.stringify(U.s), keep, String(bad));
  });
  assert.strictEqual(sendTo(U.M, "usbaudio", "PlaybackJumpToPosition", {}).now.length, 0);
  assert.strictEqual(elapsed(U), 50);
  // the position follows the track that is playing
  ev(U.M, "common", "Global.Next"); jumpTo(50); assert.strictEqual(elapsed(U), 94);   // 187 seconds
  var E = usb({ tracks: [] }); assert.strictEqual(sendTo(E.M, "usbaudio", "PlaybackJumpToPosition", { percent: 50 }).now.length, 0);
})();
console.log("usb_progress_bar_jump");

// CD: scan, and the hold of prev and next
(function () {
  var F = cdFresh(), r, hms = function (m, s) { return { hours: 0, minutes: m, seconds: s }; };
  function time(f) { return pl(f, "CurrentTrackPlayStatus").status.elapsed; }
  // the scan button selects while scanning and the status goes back with a stop, a pause, a seek or a new track
  assert.strictEqual(ev(F.M, "cd", "HandleStopScan").now.length, 0);   // no scan to stop
  r = ev(F.M, "cd", "HandleStartScan");
  assert.deepStrictEqual(pl(r.now, "OperationStatus").status, { operationStatus: "Scanning" }); assert.strictEqual(F.st.cd.scanning, true);
  assert.deepStrictEqual(pl(go(F, CD), "OperationStatus").status, { operationStatus: "Scanning" });   // the screen shown while scanning
  assert.deepStrictEqual(pl(ev(F.M, "cd", "HandleStopScan").now, "OperationStatus").status, { operationStatus: "Playing" });
  assert.strictEqual(F.st.cd.scanning, false);
  ev(F.M, "cd", "HandleStartScan");
  assert.deepStrictEqual(pl(ev(F.M, "common", "Global.Pause").now, "OperationStatus").status, { operationStatus: "Paused" });
  assert.strictEqual(F.st.cd.scanning, false);
  r = ev(F.M, "cd", "HandleStartScan");   // a scan starts playing
  assert.strictEqual(F.st.cd.state, "Playing"); assert.deepStrictEqual(pl(r.now, "OperationStatus").status, { operationStatus: "Scanning" });
  r = ev(F.M, "common", "Global.Next");
  assert.strictEqual(F.st.cd.scanning, false); assert.deepStrictEqual(pl(r.now, "OperationStatus").status, { operationStatus: "Playing" });
  ev(F.M, "cd", "HandleStartScan"); ev(F.M, "common", "Global.FastForward"); assert.strictEqual(F.st.cd.scanning, false);
  ev(F.M, "cd", "HandleStartScan"); sendTo(F.M, "cd", "SelectTrackNumber", { trackNumber: 2 }); assert.strictEqual(F.st.cd.scanning, false);
  assert.strictEqual(F.st.cd.elapsed, 0);   // the scan moved nothing
  // empty disc: nothing to scan
  var E = cdFresh(); E.st.cd.tracks = []; assert.strictEqual(ev(E.M, "cd", "HandleStartScan").now.length, 0); assert.ok(!E.st.cd.scanning);

  // rewind and fast-forward move the time at once; the end of the hold is Global.Resume
  F = cdFresh();
  r = ev(F.M, "common", "Global.Rewind");
  assert.strictEqual(F.st.cd.elapsed, 0); assert.deepStrictEqual(pl(r.now, "OperationStatus").status, { operationStatus: "Rewind" });   // not below 0
  r = ev(F.M, "common", "Global.FastForward");
  assert.strictEqual(F.st.cd.elapsed, 10); assert.deepStrictEqual(time(r.now), { hours: 0, minutes: 0, seconds: 10 });
  assert.deepStrictEqual(pl(r.now, "OperationStatus").status, { operationStatus: "FastForward" });
  ev(F.M, "common", "Global.FastForward"); assert.deepStrictEqual(time(ev(F.M, "common", "Global.Rewind").now), hms(0, 10));
  r = ev(F.M, "common", "Global.Resume");
  assert.deepStrictEqual(pl(r.now, "OperationStatus").status, { operationStatus: "Playing" }); assert.strictEqual(F.st.cd.elapsed, 10);
  var n; for (n = 0; n < 25; n++) r = ev(F.M, "common", "Global.FastForward");
  assert.strictEqual(F.st.cd.elapsed, 203); assert.deepStrictEqual(time(r.now), hms(3, 23));   // the length of the track
  assert.deepStrictEqual(time(go(F, CD)), hms(3, 23));
  ev(F.M, "common", "Global.Pause"); ev(F.M, "common", "Global.Resume"); assert.strictEqual(F.st.cd.elapsed, 203);
  assert.deepStrictEqual(time(ev(F.M, "common", "Global.Next").now), hms(0, 0)); assert.strictEqual(F.st.cd.elapsed, 0);
  ev(F.M, "common", "Global.FastForward"); ev(F.M, "common", "Global.Previous"); assert.strictEqual(F.st.cd.elapsed, 0);
  ev(F.M, "common", "Global.FastForward"); sendTo(F.M, "cd", "SelectTrackNumber", { trackNumber: 1 }); assert.strictEqual(F.st.cd.elapsed, 0);
  // only while the CD is the source
  var G = fresh(); assert.strictEqual(ev(G.M, "common", "Global.FastForward").now.length, 0); assert.strictEqual(G.st.cd.elapsed, undefined);
  E = cdFresh(); E.st.cd.tracks = []; assert.strictEqual(ev(E.M, "common", "Global.FastForward").now.length, 0);
})();
console.log("cd_scan_and_seek");

// Bluetooth audio: the hold of prev and next
(function () {
  var F = btFresh(), r;   // track 0 is 214000 ms
  function elapsedBt() { return F.st.btaudio.elapsed || 0; }
  assert.strictEqual(ev(F.M, "common", "Global.FastForward").now.length, 0); assert.strictEqual(elapsedBt(), 0);
  r = ev(F.M, "common", "Global.NextHoldStop");
  assert.strictEqual(elapsedBt(), 10000); assert.deepStrictEqual(pl(r.now, "ElapsedTime"), { time: 10000 });
  assert.strictEqual(ev(F.M, "common", "Global.NextHoldStop").now.length, 0); assert.strictEqual(elapsedBt(), 10000);   // no hold under way
  ev(F.M, "common", "Global.FastForward"); assert.strictEqual(ev(F.M, "common", "Global.PreviousHoldStop").now.length, 0);   // the other button
  assert.strictEqual(elapsedBt(), 10000);
  ev(F.M, "common", "Global.NextHoldStop"); assert.strictEqual(elapsedBt(), 20000);
  ev(F.M, "common", "Global.Rewind"); r = ev(F.M, "common", "Global.PreviousHoldStop");
  assert.strictEqual(elapsedBt(), 10000); assert.strictEqual(pl(r.now, "ElapsedTime").time, 10000);
  ev(F.M, "common", "Global.Rewind"); ev(F.M, "common", "Global.PreviousHoldStop");
  ev(F.M, "common", "Global.Rewind"); ev(F.M, "common", "Global.PreviousHoldStop");
  assert.strictEqual(elapsedBt(), 0);   // not below 0
  var n; for (n = 0; n < 25; n++) { ev(F.M, "common", "Global.FastForward"); r = ev(F.M, "common", "Global.NextHoldStop"); }
  assert.strictEqual(elapsedBt(), 214000); assert.strictEqual(pl(r.now, "ElapsedTime").time, 214000);
  assert.strictEqual(pl(go(F, BT), "ElapsedTime").time, 214000);
  ev(F.M, "common", "Global.Pause"); ev(F.M, "common", "Global.Play"); assert.strictEqual(elapsedBt(), 214000);
  assert.strictEqual(pl(ev(F.M, "common", "Global.Next").now, "ElapsedTime").time, 0); assert.strictEqual(elapsedBt(), 0);
  ev(F.M, "common", "Global.FastForward"); ev(F.M, "common", "Global.NextHoldStop"); assert.strictEqual(elapsedBt(), 10000);
  ev(F.M, "common", "Global.Previous"); assert.strictEqual(elapsedBt(), 0);
  // a hold under way when the track changes does not carry over
  ev(F.M, "common", "Global.FastForward"); ev(F.M, "common", "Global.Next"); ev(F.M, "common", "Global.NextHoldStop"); assert.strictEqual(elapsedBt(), 0);
  ev(F.M, "common", "Global.FastForward"); ev(F.M, "btaudio", "SelectRootMenu");
  sendTo(F.M, "btaudio", "SelectTrack", { track: "Open Window", index: 3, attribute: 0 });
  ev(F.M, "common", "Global.NextHoldStop"); assert.strictEqual(elapsedBt(), 0);
  // only while Bluetooth is the source
  var G = fresh(); ev(G.M, "common", "Global.FastForward");
  assert.strictEqual(ev(G.M, "common", "Global.NextHoldStop").now.length, 0); assert.strictEqual(G.st.btaudio.elapsed, undefined); assert.strictEqual(G.st.btaudio.seek, undefined);
  var E = btFresh(); E.st.btaudio.tracks = []; ev(E.M, "common", "Global.FastForward");
  assert.strictEqual(ev(E.M, "common", "Global.NextHoldStop").now.length, 0); assert.strictEqual(E.st.btaudio.seek, undefined);
})();
console.log("btaudio_hold_seeks_one_step");

// Favorites move, replace and delete; the shared communication tab; contacts import.
var COMM = "favorites/FavoritesCommTab";
function commList(F) { return F.M.appsdk({ serviceName: "fav", methodName: "GetFavoriteList", reqId: 1, params: { category: 1, startIndex: 0, maxItems: 50 } }).params.favList.arr_fav; }
function commNames(F) { return commList(F).map(function (f) { return f.name; }); }
function radioIds(F) { return favList(F).favList.arr_fav.map(function (f) { return f.id; }); }
function detailOf(F, favId) { return F.M.appsdk({ serviceName: "fav", methodName: "GetFavoriteContactDetail", reqId: 1, params: { requestId: 1, deviceId: 1, favId: favId } }); }

// radio: Move from the edit screen (long press), through the position list
(function () {
  var F = fresh(), r;
  F.M.show(FAV); sendTo(F.M, "favorites", "SelectFavoriteListLong", { favoritesTab: "Radio", favId: 1, position: 0 });
  r = sendTo(F.M, "favorites", "SelectEditMove", { favId: 1, position: 0 });
  assert.strictEqual(target(r.now[0]), "favorites/SelectPosition");
  assert.deepStrictEqual(r.now[0].params.payload, { favoritesTab: "Radio", favId: 1, currentPosition: 0 });
  // a bad position, another favorite or another tab changes nothing
  var keep = JSON.stringify(F.st);
  [undefined, {}, { favoritesTab: "Radio", favId: 1, oldPosition: 0, newPosition: 3 }, { favoritesTab: "Radio", favId: 1, oldPosition: 0, newPosition: -1 },
    { favoritesTab: "Radio", favId: 1, oldPosition: 0, newPosition: "2" }, { favoritesTab: "Radio", favId: 2, oldPosition: 1, newPosition: 2 },
    { favoritesTab: "Radio", favId: 1, oldPosition: 1, newPosition: 2 }, { favoritesTab: "Communication", favId: 1, oldPosition: 0, newPosition: 1 }].forEach(function (p) {
    nofr(sendTo(F.M, "favorites", "MoveFavorite", p), JSON.stringify(p));
  });
  assert.strictEqual(JSON.stringify(F.st), keep); assert.strictEqual(F.M.top(), "favorites/SelectPosition");
  r = sendTo(F.M, "favorites", "MoveFavorite", { favoritesTab: "Radio", favId: 1, oldPosition: 0, newPosition: 2 });
  assert.deepStrictEqual(radioIds(F), [2, 3, 1]);   // the order after the move, read from the list the tab asks for
  assert.strictEqual(target(r.now[0]), FAV); assert.strictEqual(F.M.top(), FAV);
  // it stuck: a second read after leaving the screen, and the tuned preset keeps its id
  F.M.show("system/HomeScreen"); assert.deepStrictEqual(radioIds(F), [2, 3, 1]);
  assert.deepStrictEqual(pl(go(F, FAV), "ActiveFavId"), { favId: 1, favPlayStatus: true });
  // moving a favorite up closes the gap below it; the finished move is not repeated
  F.M.show(FAV); sendTo(F.M, "favorites", "SelectFavoriteListLong", { favoritesTab: "Radio", favId: 1, position: 2 });
  sendTo(F.M, "favorites", "SelectEditMove", { favId: 1, position: 2 });
  sendTo(F.M, "favorites", "MoveFavorite", { favoritesTab: "Radio", favId: 1, oldPosition: 2, newPosition: 0 });
  assert.deepStrictEqual(radioIds(F), [1, 2, 3]);
  nofr(sendTo(F.M, "favorites", "MoveFavorite", { favoritesTab: "Radio", favId: 1, oldPosition: 0, newPosition: 1 }), "finished move");
  nofr(sendTo(F.M, "favorites", "SelectEditMove", { favId: 2, position: 1 }), "no edit screen open");
})();
console.log("favorites_radio_move_reorders");

// radio: Move and Delete of the add screen ask which favorite first; Delete ends in the confirmation
(function () {
  var F = fresh(), r;
  F.M.show(FAV); ev(F.M, "favorites", "SelectAddEditFavorite");
  r = ev(F.M, "favorites", "SelectMove");
  assert.strictEqual(target(r.now[0]), "favorites/SelectFavoriteToMove"); assert.deepStrictEqual(r.now[0].params.payload, { favoritesTab: "Radio" });
  r = sendTo(F.M, "favorites", "SelectFavoriteList", { favoritesTab: "Radio", favId: 3, position: 2 });
  assert.deepStrictEqual(r.now[0].params.payload, { favoritesTab: "Radio", favId: 3, currentPosition: 2 });
  assert.strictEqual(F.st.system.activeSource === "AMRadio", false);   // picking a row to move does not tune it
  sendTo(F.M, "favorites", "MoveFavorite", { favoritesTab: "Radio", favId: 3, oldPosition: 2, newPosition: 1 });
  assert.deepStrictEqual(radioIds(F), [1, 3, 2]); assert.strictEqual(F.M.top(), FAV);
  ev(F.M, "favorites", "SelectAddEditFavorite");
  r = ev(F.M, "favorites", "SelectDelete");
  assert.strictEqual(target(r.now[0]), "favorites/SelectFavoriteToDelete"); assert.deepStrictEqual(r.now[0].params.payload, { favoritesTab: "Radio" });
  r = sendTo(F.M, "favorites", "SelectFavoriteList", { favoritesTab: "Radio", favId: 3, position: 1 });
  assert.strictEqual(target(r.now[0]), "favorites/DeleteConfirmation"); assert.deepStrictEqual(r.now[0].params.payload, { favoritesTab: "Radio", favId: 3 });
  assert.deepStrictEqual(radioIds(F), [1, 3, 2]);   // nothing is deleted before the confirmation
  r = ev(F.M, "favorites", "SelectDelete");
  assert.deepStrictEqual(radioIds(F), [1, 2]); assert.strictEqual(F.M.top(), FAV); assert.strictEqual(target(r.now[0]), FAV);
  F.M.show("system/HomeScreen"); assert.deepStrictEqual(radioIds(F), [1, 2]);   // second read
  assert.strictEqual(favList(F).favList.arr_fav[1].name, "Coastal Jazz");
  // Delete with no dialog open does nothing; the dialog's Back keeps the favorite
  nofr(ev(F.M, "favorites", "SelectDelete"), "no dialog");
  F.M.show(FAV); sendTo(F.M, "favorites", "SelectFavoriteListLong", { favoritesTab: "Radio", favId: 2, position: 1 });
  sendTo(F.M, "favorites", "SelectEditDelete", { favId: 2, position: 1 });
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), "favorites/EditFavoritesRadio"); assert.deepStrictEqual(radioIds(F), [1, 2]);
  nofr(sendTo(F.M, "favorites", "SelectEditDelete", { favId: 1, position: 0 }), "not the edited favorite");
})();
console.log("favorites_radio_delete_confirms_then_removes");

// radio: Replace
(function () {
  var F = fresh(), r;
  F.st.fmradio.freq = 101900;
  F.M.show(FAV); sendTo(F.M, "favorites", "SelectFavoriteListLong", { favoritesTab: "Radio", favId: 2, position: 1 });
  r = sendTo(F.M, "favorites", "SelectEditReplace", { favId: 2, position: 1 });
  assert.deepStrictEqual(F.st.favorites.radio[1], { band: "fmradio", frequency: 101900, id: 2 });   // in its slot, same id
  assert.strictEqual(target(r.now[0]), FAV); assert.strictEqual(F.M.top(), FAV);
  F.M.show("system/HomeScreen"); assert.deepStrictEqual(favList(F).favList.arr_fav.map(function (f) { return f.name; }), ["Harbor FM", "Valley Classics", "Night Owl"]);
  // a station that another slot holds, or no radio source, replaces nothing
  F.st.fmradio.freq = 88100; F.M.show(FAV); sendTo(F.M, "favorites", "SelectFavoriteListLong", { favoritesTab: "Radio", favId: 2, position: 1 });
  var keep = JSON.stringify(F.st);
  nofr(sendTo(F.M, "favorites", "SelectEditReplace", { favId: 2, position: 1 }), "stored in slot 1"); assert.strictEqual(JSON.stringify(F.st), keep);
  F.st.system.activeSource = "USB_A"; keep = JSON.stringify(F.st);
  nofr(sendTo(F.M, "favorites", "SelectEditReplace", { favId: 2, position: 1 }), "no radio source"); assert.strictEqual(JSON.stringify(F.st), keep);
})();
console.log("favorites_radio_replace_keeps_the_slot");

// the communication tab: enabled by the phone status, rows, the details of a contact, a number dials
(function () {
  var F = fresh(), r;
  assert.deepStrictEqual(pl(F.M.connect().now, "PhoneStatus"), { phoneStatus: "Connected", phoneDeviceID: 1 });
  assert.deepStrictEqual(commList(F), [{ id: 1, name: "Rowan Pike", type: 0, image: "" }, { id: 2, name: "Marlow Fenn", type: 1, image: "" }]);
  // the tab bar switches tabs in place
  assert.strictEqual(target(ev(F.M, "system", "SelectFavoritesComm").now[0]), COMM);
  assert.strictEqual(target(sendTo(F.M, "favorites", "SelectFavoritesTab", { favoritesTab: "Radio" }).now[0]), FAV);
  assert.strictEqual(target(sendTo(F.M, "favorites", "SelectFavoritesTab", { favoritesTab: "Communication" }).now[0]), COMM);
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), "system/HomeScreen");   // replaced, not stacked
  // a contact opens its details; the numbers and the address are the contact's
  F.M.show(COMM);
  r = sendTo(F.M, "favorites", "SelectFavoriteList", { favoritesTab: "Communication", favId: 1, position: 0, selection: "Contact" });
  assert.strictEqual(target(r.now[0]), "favorites/FavoritesContactDetails"); assert.deepStrictEqual(r.now[0].params.payload, { favoriteId: 1 });
  var d = detailOf(F, 1).params;
  assert.strictEqual(d.return_displayName, "Rowan Pike");
  assert.deepStrictEqual(d.favCommNum.arr_favComm, [{ number: "555-0142", category: 1002 }, { number: "555-0155", category: 10000 }]);
  assert.strictEqual(d.favCommAddr, undefined);
  F.st.favorites.comm.push({ id: 3, kind: "contact", contactId: 3, name: "Tessa Quill" });
  assert.deepStrictEqual(detailOf(F, 3).params.favCommAddr, { street: "12 Quay Lane", city: "Harbor Point", region: "Coastshire", country: "Examplia", zipCode: "00000" });
  assert.strictEqual(detailOf(F, 2).msgType, "methodErrorResponse");   // a number favorite has no details
  assert.strictEqual(detailOf(F, 99).msgType, "methodErrorResponse");
  // a number of the details screen dials; the address goes to navigation
  r = sendTo(F.M, "favorites", "SelectDetailsNumber", { contactId: 0, phoneNumber: "555-0155", displayName: "Rowan Pike", numberType: "Office_Phone" });
  assert.strictEqual(F.M.top(), "phone/ActiveCall"); assert.strictEqual(F.st.phone.call.number, "555-0155");
  F.M.show("favorites/FavoritesContactDetails");
  assert.strictEqual(target(sendTo(F.M, "favorites", "SelectDetailsAddress", { contactId: 0, displayName: "Tessa Quill", streetAddress: { addressLine1: "12 Quay Lane" } }).now[0]), "emnavi/Active");
  nofr(sendTo(F.M, "favorites", "SelectDetailsNumber", {}), "no number");
  // a number row dials at once
  F.M.show(COMM); F.st.phone.call = null; sendTo(F.M, "favorites", "SelectFavoriteList", { favoritesTab: "Communication", favId: 2, position: 1 });
  assert.strictEqual(F.M.top(), "phone/ActiveCall"); assert.strictEqual(F.st.phone.call.number, "555-0108");
  // the add screen of the tab and its long press edit screen
  F = fresh(); F.M.show(COMM);
  assert.strictEqual(target(ev(F.M, "favorites", "SelectAddEditFavorite").now[0]), "favorites/AddEditFavoritesComm");
  F.M.show(COMM);
  r = sendTo(F.M, "favorites", "SelectFavoriteListLong", { favoritesTab: "Communication", favId: 2, position: 1 });
  assert.strictEqual(target(r.now[0]), "favorites/EditFavoritesComm"); assert.deepStrictEqual(r.now[0].params.payload, { favId: 2, position: 1 });
})();
console.log("favorites_comm_tab_rows_and_contact_details");

// the communication tab: move and delete work the same way as on the radio tab
(function () {
  var F = fresh(), r;
  F.st.favorites.comm.push({ id: 3, kind: "number", number: "555-0166", name: "Wren Ashby" });
  F.M.show(COMM); sendTo(F.M, "favorites", "SelectFavoriteListLong", { favoritesTab: "Communication", favId: 1, position: 0 });
  r = sendTo(F.M, "favorites", "SelectEditMove", { favId: 1, position: 0 });
  assert.deepStrictEqual(r.now[0].params.payload, { favoritesTab: "Communication", favId: 1, currentPosition: 0 });
  nofr(sendTo(F.M, "favorites", "MoveFavorite", { favoritesTab: "Radio", favId: 1, oldPosition: 0, newPosition: 1 }), "the other tab");
  r = sendTo(F.M, "favorites", "MoveFavorite", { favoritesTab: "Communication", favId: 1, oldPosition: 0, newPosition: 2 });
  assert.deepStrictEqual(commNames(F), ["Marlow Fenn", "Wren Ashby", "Rowan Pike"]); assert.strictEqual(target(r.now[0]), COMM);
  assert.deepStrictEqual(radioIds(F), [1, 2, 3]);   // the radio list is not touched
  F.M.show("system/HomeScreen"); assert.deepStrictEqual(commNames(F), ["Marlow Fenn", "Wren Ashby", "Rowan Pike"]);
  // delete, through the add screen pick list this time
  F.M.show(COMM); ev(F.M, "favorites", "SelectAddEditFavorite");
  assert.deepStrictEqual(ev(F.M, "favorites", "SelectMove").now[0].params.payload, { favoritesTab: "Communication" }); ev(F.M, "common", "Global.GoBack");
  r = ev(F.M, "favorites", "SelectDelete");
  assert.deepStrictEqual(r.now[0].params.payload, { favoritesTab: "Communication" });
  r = sendTo(F.M, "favorites", "SelectFavoriteList", { favoritesTab: "Communication", favId: 3, position: 1 });
  assert.deepStrictEqual(r.now[0].params.payload, { favoritesTab: "Communication", favId: 3 });
  ev(F.M, "favorites", "SelectDelete");
  assert.deepStrictEqual(commNames(F), ["Marlow Fenn", "Rowan Pike"]); assert.strictEqual(F.M.top(), COMM);
  assert.deepStrictEqual(radioIds(F), [1, 2, 3]);
  F.M.show("system/HomeScreen"); assert.deepStrictEqual(commNames(F), ["Marlow Fenn", "Rowan Pike"]);
  // delete from the edit screen
  F.M.show(COMM); sendTo(F.M, "favorites", "SelectFavoriteListLong", { favoritesTab: "Communication", favId: 1, position: 1 });
  sendTo(F.M, "favorites", "SelectEditDelete", { favId: 1, position: 1 }); ev(F.M, "favorites", "SelectDelete");
  assert.deepStrictEqual(commNames(F), ["Marlow Fenn"]);
})();
console.log("favorites_comm_move_and_delete");

// adding to the communication tab from the phone and contacts long presses
(function () {
  var F = fresh();
  var keep = JSON.stringify(F.st.favorites.radio);
  // the recent calls long press: a number, with the name of its contact
  F.M.show("phone/RecentCalls");
  nofr(sendTo(F.M, "phone", "SelectFavoritesNumber", { phoneNumber: "555-0123", contactId: 3, name: "Tessa Quill" }), "stays on the screen");
  assert.strictEqual(F.M.top(), "phone/RecentCalls");
  assert.deepStrictEqual(F.st.favorites.comm[2], { kind: "number", number: "555-0123", name: "Tessa Quill", id: 3 });
  sendTo(F.M, "phone", "SelectFavoritesNumber", { phoneNumber: "555-0177", contactId: null, name: null });   // a number without a contact: shown as the number
  assert.deepStrictEqual(commNames(F), ["Rowan Pike", "Marlow Fenn", "Tessa Quill", "555-0177"]); assert.strictEqual(commList(F)[3].type, 1);
  sendTo(F.M, "phone", "SelectFavoritesNumber", { phoneNumber: "5550177", contactId: null, name: null });   // already stored, however it is written
  sendTo(F.M, "phone", "SelectFavoritesNumber", { phoneNumber: "555-0123" });
  assert.strictEqual(F.st.favorites.comm.length, 4);
  [undefined, {}, { phoneNumber: "" }, { phoneNumber: 5 }, { phoneNumber: "abc" }, { phoneNumber: null, contactId: 1 }].forEach(function (p) { nofr(sendTo(F.M, "phone", "SelectFavoritesNumber", p), JSON.stringify(p)); });
  assert.strictEqual(F.st.favorites.comm.length, 4);
  // the contacts details long press on a number
  nofr(sendTo(F.M, "contacts", "SelectFavoritesNumber", { phoneNumber: "555-0166" }), "contacts number");
  assert.deepStrictEqual(F.st.favorites.comm[4], { kind: "number", number: "555-0166", name: "Wren Ashby", id: 5 });
  // a contact, from the list long press, and the current contact from the details screen
  sendTo(F.M, "contacts", "SelectFavoritesContact", { contactInfo: { contactId: 4, contactName: "Wren Ashby" } });
  assert.deepStrictEqual(F.st.favorites.comm[5], { kind: "contact", contactId: 4, name: "Wren Ashby", id: 6 });
  nofr(sendTo(F.M, "contacts", "SelectFavoritesContact", { contactInfo: { contactId: 4, contactName: "Wren Ashby" } }), "already stored");
  [undefined, {}, { contactInfo: {} }, { contactInfo: { contactId: 99 } }, { contactInfo: { contactId: "1" } }].forEach(function (p) { nofr(sendTo(F.M, "contacts", "SelectFavoritesContact", p), JSON.stringify(p)); });
  nofr(ev(F.M, "contacts", "SelectFavoritesCurrentContact"), "no contact open"); assert.strictEqual(F.st.favorites.comm.length, 6);
  sendTo(F.M, "contacts", "BrowseContactName", { contactDetails: { contactName: "Marlow Fenn", id: 1 } });
  nofr(ev(F.M, "contacts", "SelectFavoritesCurrentContact"), "current contact");
  assert.deepStrictEqual(F.st.favorites.comm[6], { kind: "contact", contactId: 1, name: "Marlow Fenn", id: 7 });
  // they show in the tab, after leaving and re-reading; a full list refuses another
  F.M.show("system/HomeScreen");
  assert.deepStrictEqual(commNames(F), ["Rowan Pike", "Marlow Fenn", "Tessa Quill", "555-0177", "Wren Ashby", "Wren Ashby", "Marlow Fenn"]);
  assert.deepStrictEqual(commList(F).map(function (f) { return f.type; }), [0, 1, 1, 1, 1, 0, 0]);
  F.st.favorites.max = 7; sendTo(F.M, "contacts", "SelectFavoritesContact", { contactInfo: { contactId: 2, contactName: "Rowan Pike" } });
  sendTo(F.M, "phone", "SelectFavoritesNumber", { phoneNumber: "555-0100" }); assert.strictEqual(F.st.favorites.comm.length, 7);
  // an address has no row in the tab; it changes no list
  F.st.favorites.max = 8; var all = JSON.stringify(F.st.favorites);
  nofr(sendTo(F.M, "contacts", "SelectFavoritesAddress", { streetAddress: { addressLine1: "12 Quay Lane", addressLine2: "", city: "Harbor Point", stateProvince: "Coastshire", country: "Examplia", code: "00000" } }), "address");
  assert.strictEqual(JSON.stringify(F.st.favorites), all);
  assert.strictEqual(JSON.stringify(F.st.favorites.radio), keep);
})();
console.log("favorites_comm_adds_from_phone_and_contacts");

// contacts: import all and import single move invented contacts into the list; cancel leaves
(function () {
  var F = fresh(), r;
  function names() { return mc(F, "pb", "GetContacts", { deviceId: 1, limit: 50, offset: 0, ctoType: "ThumbnailImage", sort: "OrderId", filter: "All" }).contacts.map(function (c) { return c.displayName; }); }
  ev(F.M, "contacts", "ImportContacts");
  assert.strictEqual(names().length, 4);
  r = ev(F.M, "contacts", "ImportSingle");
  assert.deepStrictEqual(pl(r.now, "ImportedContactsStatus"), { importedContactsDetails: { importedEntries: 1, totalEntries: 1, importStatus: "Done" } });
  assert.deepStrictEqual(names(), ["Bryn Calloway", "Marlow Fenn", "Rowan Pike", "Tessa Quill", "Wren Ashby"]);
  assert.strictEqual(F.M.top(), "contacts/EditContacts");   // no progress screen is left up
  assert.strictEqual(mc(F, "pb", "GetContactDetails", { deviceId: 1, contactId: 5, ctoType: "ThumbnailImage", region: "" }).numbers[0].number, "555-0171");
  r = ev(F.M, "contacts", "ImportAll");
  assert.deepStrictEqual(pl(r.now, "ImportedContactsStatus"), { importedContactsDetails: { importedEntries: 2, totalEntries: 2, importStatus: "Done" } });
  assert.strictEqual(names().length, 7); assert.deepStrictEqual(F.st.contacts.importable, []);
  F.M.show("system/HomeScreen"); assert.strictEqual(names().length, 7);   // second read
  // an imported contact can be called and added to the favorites
  sendTo(F.M, "contacts", "SelectFavoritesContact", { contactInfo: { contactId: 6, contactName: "Isolde Marsh" } });
  assert.strictEqual(F.st.favorites.comm[2].name, "Isolde Marsh");
  // nothing left to import: nothing happens, and no empty status goes out
  ev(F.M, "contacts", "ImportContacts"); nofr(ev(F.M, "contacts", "ImportAll"), "all imported"); nofr(ev(F.M, "contacts", "ImportSingle"), "all imported");
  // cancel backs out and imports nothing
  var G = fresh(); ev(G.M, "contacts", "ImportContacts");
  assert.strictEqual(target(ev(G.M, "contacts", "ImportCancel").now[0]), "system/HomeScreen"); assert.strictEqual(G.st.contacts.contacts.length, 4); assert.strictEqual(G.st.contacts.importable.length, 3);
  // speech and the address: speech shows nothing, the address opens the navigation stand-in
  G.M.show("contacts/ContactDetails"); var keep = JSON.stringify(G.st);
  nofr(ev(G.M, "contacts", "SelectReadContactName"), "speech"); assert.strictEqual(JSON.stringify(G.st), keep); assert.strictEqual(G.M.top(), "contacts/ContactDetails");
  r = sendTo(G.M, "contacts", "ShowSelectedAddress", { streetAddress: { addressLine1: "12 Quay Lane", addressLine2: "", city: "Harbor Point", stateProvince: "Coastshire", country: "Examplia", code: "00000" } });
  assert.strictEqual(target(r.now[0]), "emnavi/Active"); assert.strictEqual(G.M.top(), "emnavi/Active");
  assert.strictEqual(target(ev(G.M, "common", "Global.GoBack").now[0]), "contacts/ContactDetails");
})();
console.log("contacts_import_moves_contacts_cancel_backs_out");

// ending the last call leaves every call screen, whichever screen the keypad or the add-call list put on top
(function () {
  function toMessage(F) { ev(F.M, "system", "SelectNotifications"); sendTo(F.M, "system", "SelectMessageSMS", { messageId: 1 }); assert.strictEqual(F.M.top(), "sms/SMSMessageDetail"); }
  function ended(F) {
    var r = ev(F.M, "phone", "SelectEndCall"), c = r.now.filter(function (f) { return f.msgType === "ctxtChg"; });
    assert.deepStrictEqual(c.map(target), ["sms/SMSMessageDetail"]);   // the context the model reports, not a jump
    assert.strictEqual(F.M.top(), "sms/SMSMessageDetail"); assert.strictEqual(F.st.phone.call, null);
    assert.deepStrictEqual(pl(r.now, "StatusPhoneCall"), { phoneCallStatus: "NoCall" });
  }
  // a call from a message, the keypad on top
  var F = fresh(); toMessage(F); ev(F.M, "sms", "CallPhoneNumber"); ev(F.M, "phone", "SelectDtmfShow");
  assert.strictEqual(F.M.top(), "phone/ActiveCallDTMF"); ended(F);
  assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), "system/NotificationList");   // the stack below is intact
  // the add-call list on top
  F = fresh(); toMessage(F); ev(F.M, "sms", "CallPhoneNumber"); ev(F.M, "phone", "SelectAddCall");
  assert.strictEqual(F.M.top(), "phone/AddCall"); ended(F);
  // the call screen itself, and the keypad of the merged screen
  F = fresh(); toMessage(F); ev(F.M, "sms", "CallPhoneNumber"); ended(F);
  F = fresh(); toMessage(F); ev(F.M, "sms", "CallPhoneNumber"); sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0123" });
  ev(F.M, "phone", "SelectMergeCall"); ev(F.M, "phone", "SelectDtmfShow"); assert.strictEqual(F.M.top(), "phone/ActiveCallMergedDTMF"); ended(F);
  // a call screen buried under another screen (Communication menu, then the Active Call item) leaves the stack too
  F = fresh(); toMessage(F); ev(F.M, "sms", "CallPhoneNumber"); ev(F.M, "phone", "SelectComMenu"); assert.strictEqual(F.M.top(), "system/Communication");
  assert.deepStrictEqual(ev(F.M, "system", "SelectActiveCall").now.filter(function (f) { return f.msgType === "ctxtChg"; }).map(target), ["phone/ActiveCall"]);
  r = ev(F.M, "phone", "SelectEndCall");
  assert.deepStrictEqual(r.now.filter(function (f) { return f.msgType === "ctxtChg"; }).map(target), ["system/Communication"]);
  assert.deepStrictEqual(ev(F.M, "common", "Global.GoBack").now.filter(function (f) { return f.msgType === "ctxtChg"; }).map(target), ["sms/SMSMessageDetail"]);
  // one of two calls: the other stays, on its own call screen
  F = fresh(); toMessage(F); ev(F.M, "sms", "CallPhoneNumber"); sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0123" });
  assert.strictEqual(F.M.top(), "phone/ActiveCall2");
  var r = ev(F.M, "phone", "SelectEndCall");
  assert.deepStrictEqual(r.now.filter(function (f) { return f.msgType === "ctxtChg"; }).map(target), ["phone/ActiveCall"]);
  assert.strictEqual(F.st.phone.call.number, "555-0142"); assert.strictEqual(F.st.phone.call2, null);
  // the keypad of a two-call screen: the remaining call's screen replaces it, and Back skips every two-call screen
  ["phone/ActiveCall1", "phone/ActiveCall2"].forEach(function (two) {
    F = fresh(); toMessage(F); ev(F.M, "sms", "CallPhoneNumber"); sendTo(F.M, "phone", "CallRecent", { phoneNumber: "555-0123" });
    if (two === "phone/ActiveCall1") ev(F.M, "phone", "SelectSwitchCall");
    ev(F.M, "phone", "SelectDtmfShow"); assert.strictEqual(F.M.top(), two + "DTMF");
    r = ev(F.M, "phone", "SelectEndCall");
    assert.deepStrictEqual(r.now.filter(function (f) { return f.msgType === "ctxtChg"; }).map(target), ["phone/ActiveCall"]);
    assert.strictEqual(F.st.phone.call.number, two === "phone/ActiveCall1" ? "555-0123" : "555-0142"); assert.strictEqual(F.st.phone.call2, null);
    assert.strictEqual(target(ev(F.M, "common", "Global.GoBack").now[0]), "sms/SMSMessageDetail");
  });
})();
console.log("phone_end_last_call_leaves_every_call_screen");

// Display off (B17), the lone SCBS row (A14) and the HUD tab (B18). Every flow goes through events: the route table and the handlers, never jump().
(function () {
  var F, r;
  function lastCtx(x) { var c = x.now.concat(x.later).filter(function (f) { return f.msgType === "ctxtChg"; }); return c.length ? target(c[c.length - 1]) : null; }
  function click(uia, id, p) { return sendTo(F.M, uia, id, p); }
  function back() { return lastCtx(ev(F.M, "common", "Global.GoBack")); }
  function tab(name) { return ev(F.M, "common", "Global.IntentSettingsTab", { payload: { settingsTab: name } }); }
  function hudTab() { F = fresh(); ev(F.M, "system", "SelectSettings"); r = tab("HUD"); assert.strictEqual(F.M.top(), "vehsettings/HUDTab"); return r; }
  function hud(fr, id) { return plu(fr, "vehsettings", id); }

  // display off: both rows open the off screen; a page click (DisplayOffGUIActivity) leaves it; the event does nothing anywhere else
  ["SelectDisplayOff", "SelectDisplayClock"].forEach(function (row) {
    F = fresh(); ev(F.M, "system", "SelectSettings");
    assert.strictEqual(F.M.top(), "syssettings/DisplayTab");
    r = click("syssettings", row);
    assert.strictEqual(lastCtx(r), "system/DisplayOff", row); assert.strictEqual(F.M.top(), "system/DisplayOff");
    r = click("system", "DisplayOffGUIActivity");
    assert.strictEqual(lastCtx(r), "syssettings/DisplayTab", row + " leaves"); assert.strictEqual(F.M.top(), "syssettings/DisplayTab");
    // a second read: the tab is drawn again and the stack holds only Home, so Back from the tab goes Home
    assert.ok(plu(r.later, "syssettings", "Brightness"), row + " tab redrawn");
    assert.strictEqual(back(), HOME);
    // Back leaves the off screen too, and the event is inert once the screen is gone
    F = fresh(); ev(F.M, "system", "SelectSettings"); click("syssettings", row);
    assert.strictEqual(back(), "syssettings/DisplayTab");
    nofr(click("system", "DisplayOffGUIActivity"), "inert on the tab"); assert.strictEqual(F.M.top(), "syssettings/DisplayTab");
  });
  F = fresh(); nofr(click("system", "DisplayOffGUIActivity"), "inert on Home"); assert.strictEqual(F.M.top(), HOME);
  console.log("display_off_opens_and_a_click_leaves");

  // A14: the lone SCBS row answers with the cached value and keeps its route; the value survives
  F = fresh(); ev(F.M, "system", "SelectSettings"); tab("Safety");
  assert.strictEqual(F.M.top(), "vehsettings/SafetyTab");
  F.st.vehsettings.GetSBS_SCBS_J36IPM = { evData: "SCBS_Off" };
  r = click("vehsettings", "SetSCBS_J36IPM");
  assert.strictEqual(hud(r.now, "GetSBS_SCBS_J36IPM").evData, "SCBS_Off");
  assert.strictEqual(lastCtx(r), "vehsettings/SBS_SCBS_J36IPM");
  assert.strictEqual(F.st.vehsettings.GetSBS_SCBS_J36IPM.evData, "SCBS_Off");
  assert.strictEqual(back(), "vehsettings/SafetyTab");
  r = click("vehsettings", "SetSCBS_J36IPM");   // second read after leaving
  assert.strictEqual(hud(r.now, "GetSBS_SCBS_J36IPM").evData, "SCBS_Off");
  console.log("scbs_j36ipm_row_echoes_value_and_opens_screen");

  // B18: the tab, its msgs, a switch, a step, the brightness modes
  r = hudTab();
  ["HUDHeight", "HUDDisplay", "HUDBrightness", "HUDNavigation", "HUDBrightnessControl", "HUDCalibration", "GetHUDRotation", "GetHUDStreet", "GetHUDNavigation"]
    .forEach(function (id) { assert.ok(hud(r.later, id), id + " sent with the tab"); });
  assert.strictEqual(hud(r.later, "HUDBrightnessControl").evData, 2);
  var pre = ev(real(), "system", "SelectSettings").now;   // the gates go out with the Settings select
  assert.strictEqual(hud(pre, "Hud_ControlAllowed").evData, 1); assert.strictEqual(hud(pre, "NAVIEquipped").evData, "On");
  ["HUDHeight", "GetHUDNavigation"].forEach(function (id) { assert.ok(hud(pre, id), id + " preloaded"); });
  // switch
  r = click("vehsettings", "SetHudOpenClose", { evData: 2 });
  assert.strictEqual(hud(r.now, "HUDDisplay").evData, 2); assert.strictEqual(F.st.vehsettings.HUDDisplay.evData, 2); assert.strictEqual(F.M.top(), "vehsettings/HUDTab");
  nofr(click("vehsettings", "SetHudOpenClose", { evData: 3 }), "bad switch value"); assert.strictEqual(F.st.vehsettings.HUDDisplay.evData, 2);
  // step settings, with their ranges
  [["SetHudHeight", "HUDHeight", -13, 13], ["SetHudCalibration", "HUDCalibration", -2, 2], ["SetHudBrightness", "HUDBrightness", -20, 20]].forEach(function (c) {
    r = click("vehsettings", c[0], { evData: c[2] }); assert.strictEqual(hud(r.now, c[1]).evData, c[2], c[0]);
    r = click("vehsettings", c[0], { evData: c[3] }); assert.strictEqual(hud(r.now, c[1]).evData, c[3], c[0]);
    nofr(click("vehsettings", c[0], { evData: c[3] + 1 }), c[0] + " above range"); nofr(click("vehsettings", c[0], { evData: 1.5 }), c[0] + " fraction");
    assert.strictEqual(F.st.vehsettings[c[1]].evData, c[3], c[0] + " kept");
  });
  r = click("vehsettings", "SetHudBrightnessControl", { evData: 1 }); assert.strictEqual(hud(r.now, "HUDBrightnessControl").evData, 1);
  nofr(click("vehsettings", "SetHudBrightnessControl", { evData: 0 }), "bad control");
  r = click("vehsettings", "SetHudNavigation", { evData: 2 }); assert.strictEqual(hud(r.now, "HUDNavigation").evData, 2);
  // the second read: leave the tab and come back, every value is where it was left
  tab("Display");
  r = tab("HUD");
  assert.deepStrictEqual([hud(r.later, "HUDDisplay").evData, hud(r.later, "HUDHeight").evData, hud(r.later, "HUDCalibration").evData, hud(r.later, "HUDBrightness").evData,
    hud(r.later, "HUDBrightnessControl").evData, hud(r.later, "HUDNavigation").evData], [2, 13, 2, 20, 1, 2]);
  // the Settings select and a reconnect carry the values too
  assert.strictEqual(hud(ev(F.M, "system", "SelectSettings").now, "HUDHeight").evData, 13);
  assert.strictEqual(hud(F.M.connect().now, "HUDHeight").evData, 13);
  console.log("hud_tab_switches_and_steps_stick");

  // sub-screens, tick lists and their Back stack
  hudTab();
  r = click("vehsettings", "SelectDisplayInformation"); assert.strictEqual(lastCtx(r), "vehsettings/HUDDisplayInformation");
  assert.ok(hud(r.later, "HUDNavigation") && hud(r.later, "GetHUDStreet"));
  r = click("vehsettings", "SelectHUDStreet"); assert.strictEqual(lastCtx(r), "vehsettings/HUDStreetInformation");
  assert.strictEqual(hud(r.later, "GetHUDStreet").evData, "Street_Always");
  r = click("vehsettings", "SetHUDStreet", { evData: "Street_Off" });
  assert.strictEqual(hud(r.now, "GetHUDStreet").evData, "Street_Off"); assert.strictEqual(F.M.top(), "vehsettings/HUDStreetInformation");   // the list stays
  nofr(click("vehsettings", "SetHUDStreet", { evData: "Street_Never" }), "bad street");
  assert.strictEqual(back(), "vehsettings/HUDDisplayInformation");
  assert.strictEqual(hud(ev(F.M, "common", "Global.GoBack").later, "GetHUDStreet").evData, "Street_Off");   // the tab shows the pick
  assert.strictEqual(F.M.top(), "vehsettings/HUDTab");
  r = click("vehsettings", "SelectHUDNavigationScreen"); assert.strictEqual(lastCtx(r), "vehsettings/HUDNavigation");
  assert.strictEqual(hud(r.later, "GetHUDNavigation").evData, "Navigation_LaneGuidance");
  r = click("vehsettings", "SelectHUDNavigation", { evData: "Navigation_Streetname" });
  assert.strictEqual(hud(r.now, "GetHUDNavigation").evData, "Navigation_Streetname"); assert.strictEqual(F.M.top(), "vehsettings/HUDNavigation");
  nofr(click("vehsettings", "SelectHUDNavigation", { evData: "Navigation_Nothing" }), "bad navigation");
  assert.strictEqual(back(), "vehsettings/HUDTab");
  assert.strictEqual(F.st.vehsettings.GetHUDNavigation.evData, "Navigation_Streetname");
  assert.strictEqual(back(), HOME);
  hudTab(); r = click("vehsettings", "SetHUDRotation", { evData: "Level_minus_3" }); assert.strictEqual(hud(r.now, "GetHUDRotation").evData, "Level_minus_3");
  nofr(click("vehsettings", "SetHUDRotation", { evData: "Level_plus_4" }), "bad rotation");
  // the J78 and J36 variants answer with the msgs (no route reaches them, so the screen is shown directly)
  ["HUDTabJ78", "HUDTabJ36"].forEach(function (c) { assert.strictEqual(hud(F.M.show("vehsettings/" + c).later, "GetHUDRotation").evData, "Level_minus_3", c); });
  hudTab();
  r = click("vehsettings", "SelectDisplayInformationJ36"); assert.strictEqual(lastCtx(r), "vehsettings/HUDDisplayInformationJ36");
  assert.strictEqual(back(), "vehsettings/HUDTab");
  console.log("hud_sub_screens_and_tick_lists");

  // reset: the dialog opens; No leaves everything; Yes puts the defaults back, returns to the tab and the stack below it is intact
  hudTab();
  click("vehsettings", "SetHudHeight", { evData: 7 }); click("vehsettings", "SetHudOpenClose", { evData: 2 });
  click("vehsettings", "SetHudNavigation", { evData: 2 });   // the snapshot holds the default (1), so move it off the default first
  r = click("vehsettings", "GoHUDReset"); assert.strictEqual(lastCtx(r), "vehsettings/HUDReset");
  var keep = JSON.stringify(F.st);
  assert.strictEqual(lastCtx(click("common", "Global.No")), "vehsettings/HUDTab"); assert.strictEqual(JSON.stringify(F.st), keep);
  click("vehsettings", "GoHUDReset");
  r = click("common", "Global.Yes");
  assert.strictEqual(lastCtx(r), "vehsettings/HUDTab"); assert.strictEqual(F.M.top(), "vehsettings/HUDTab");
  var expect = { HUDHeight: 0, HUDBrightness: 0, HUDCalibration: 0, HUDDisplay: 1, HUDNavigation: 1, HUDBrightnessControl: 1,
    GetHUDRotation: "Level_Default", GetHUDStreet: "Street_On_Demand", GetHUDNavigation: "Navigation_Maneuver" };
  Object.keys(expect).forEach(function (id) {
    assert.strictEqual(F.st.vehsettings[id].evData, expect[id], id + " in the state");
    assert.strictEqual(hud(r.now.concat(r.later), id).evData, expect[id], id + " sent");
  });
  assert.strictEqual(F.st.vehsettings.NAVIEquipped.evData, "On");   // a gate is not a setting
  // a second read after leaving and coming back, and the stack: the dialog is gone from it
  tab("Display");
  assert.strictEqual(hud(tab("HUD").later, "HUDHeight").evData, 0);
  assert.strictEqual(back(), HOME);
  // the display information reset puts back only its own three values
  hudTab(); click("vehsettings", "SetHudHeight", { evData: 7 }); click("vehsettings", "SelectDisplayInformation");
  r = click("vehsettings", "SelectDisplayReset"); assert.strictEqual(lastCtx(r), "vehsettings/HUDDisplayInfoReset");
  assert.strictEqual(lastCtx(click("common", "Global.No")), "vehsettings/HUDDisplayInformation");
  assert.strictEqual(F.st.vehsettings.GetHUDStreet.evData, "Street_Always");
  click("vehsettings", "SelectDisplayReset");
  r = click("common", "Global.Yes");
  assert.strictEqual(lastCtx(r), "vehsettings/HUDDisplayInformation"); assert.strictEqual(F.M.top(), "vehsettings/HUDDisplayInformation");
  assert.strictEqual(F.st.vehsettings.GetHUDStreet.evData, "Street_On_Demand"); assert.strictEqual(F.st.vehsettings.GetHUDNavigation.evData, "Navigation_Maneuver");
  assert.strictEqual(F.st.vehsettings.HUDHeight.evData, 7);
  assert.strictEqual(back(), "vehsettings/HUDTab"); assert.strictEqual(back(), HOME);
  // Yes on a screen that is not a reset dialog still only goes Back
  hudTab(); click("vehsettings", "SetHudHeight", { evData: 7 }); click("vehsettings", "SelectDisplayInformation");
  assert.strictEqual(lastCtx(click("common", "Global.Yes")), "vehsettings/HUDTab"); assert.strictEqual(F.st.vehsettings.HUDHeight.evData, 7);
  console.log("hud_reset_dialogs_reset_and_leave_a_clean_stack");
})();

// Communication settings (B22): reached from the Communication menu by its Settings item; the rows, the volumes, the sort order list and the reset.
(function () {
  var F, r;
  function lastCtx(x) { var c = x.now.concat(x.later).filter(function (f) { return f.msgType === "ctxtChg"; }); return c.length ? target(c[c.length - 1]) : null; }
  function click(uia, id, p) { return sendTo(F.M, uia, id, p); }
  function back() { return lastCtx(ev(F.M, "common", "Global.GoBack")); }
  function sys(fr, id) { return plu(fr, "syssettings", id); }
  function comm() {
    F = fresh(); ev(F.M, "system", "SelectCommunication"); assert.strictEqual(F.M.top(), "system/Communication");
    r = ev(F.M, "system", "SelectSettings"); assert.strictEqual(F.M.top(), "syssettings/CommunicationSettings");
    return r;
  }
  var IDS = ["SMSNotify", "EmailNotify", "IncomingCallNotification", "AutoDownloadCallHistory", "AutoDownloadContacts", "AutoDownloadText", "AutoDownloadEmail",
    "RingToneType", "HandsfreeVolumeSetting", "RingtoneAndVRVolumeSetting", "PhoneVolumeControl", "VR_RingtoneVolumeControl", "ContactsSortOrder",
    "MobilePhone911SettingAvailableUnavailable", "MobileEmergencyNumber"];

  // the way in: the Communication menu Settings item; the same event from the Home coin still opens the Display tab
  r = comm();
  assert.strictEqual(lastCtx(r), "syssettings/CommunicationSettings");
  IDS.forEach(function (id) { assert.ok(sys(r.now.concat(r.later), id), id + " sent with the screen"); });
  assert.strictEqual(sys(r.later, "PhoneVolumeControl").phoneVolumeControl, "Enabled");
  assert.strictEqual(sys(r.later, "MobilePhone911SettingAvailableUnavailable").mobilePhone911Setting, "Available");
  assert.strictEqual(back(), "system/Communication"); assert.strictEqual(back(), HOME);
  F = fresh(); assert.strictEqual(lastCtx(ev(F.M, "system", "SelectSettings")), "syssettings/DisplayTab");
  IDS.forEach(function (id) { assert.ok(sys(ev(real(), "system", "SelectSettings").now, id), id + " preloaded"); });
  console.log("communication_settings_opens_from_the_communication_menu");

  // switches, with the stock field names, and the two volume steps
  comm();
  var SW = [["SetSMSNotify", "evData", "SMSNotify", "evData"], ["SetEmailNotify", "emailNotify", "EmailNotify", "emailNotify"],
    ["SetIncomingCallNotify", "incomingCallNotify", "IncomingCallNotification", "incomingCallNotify"],
    ["SetAutoDownloadCallHistory", "autoDownloadCallHistory", "AutoDownloadCallHistory", "autoDownloadCallHistory"],
    ["SetAutoDownloadContacts", "autoDownloadContacts", "AutoDownloadContacts", "autoDownloadContacts"],
    ["SetAutoDownloadText", "autoDownloadText", "AutoDownloadText", "SetAutoDownloadText"],   // the stock msg names its field with the event name
    ["SetAutoDownloadEmail", "autoDownloadEmail", "AutoDownloadEmail", "autoDownloadEmail"],
    ["SetMobileEmergencyNumber", "mobileEmergencyNumberEnable", "MobileEmergencyNumber", "mobileEmergencyNumberEnable"]];
  SW.forEach(function (c) {
    var was = F.st.syssettings[c[2]][c[3]], to = was === "On" ? "Off" : "On", pl = {}, bad = {};
    pl[c[1]] = to; bad[c[1]] = "Maybe";
    r = click("syssettings", c[0], pl);
    assert.strictEqual(sys(r.now, c[2])[c[3]], to, c[0]); assert.strictEqual(F.st.syssettings[c[2]][c[3]], to, c[0] + " stored");
    nofr(click("syssettings", c[0], bad), c[0] + " bad value"); nofr(click("syssettings", c[0], {}), c[0] + " no field");
    assert.strictEqual(F.st.syssettings[c[2]][c[3]], to, c[0] + " kept"); assert.strictEqual(F.M.top(), "syssettings/CommunicationSettings");
  });
  ["Inband", "Off", "Fixed"].forEach(function (v) { assert.strictEqual(sys(click("syssettings", "SetRingtone", { ringtone: v }).now, "RingToneType").ringtone, v); });
  nofr(click("syssettings", "SetRingtone", { ringtone: "Loud" }), "bad ringtone"); assert.strictEqual(F.st.syssettings.RingToneType.ringtone, "Fixed");
  r = click("syssettings", "SetCallVolume", { callVolume: 63, promptString: "x" }); assert.strictEqual(sys(r.now, "HandsfreeVolumeSetting").volumeHandsfreePhone, 63);
  r = click("syssettings", "SetCallVolume", { callVolume: 1, promptString: "x" }); assert.strictEqual(sys(r.now, "HandsfreeVolumeSetting").volumeHandsfreePhone, 1);
  nofr(click("syssettings", "SetCallVolume", { callVolume: 64 }), "volume above"); nofr(click("syssettings", "SetCallVolume", { callVolume: 0 }), "volume below");
  r = click("syssettings", "SetVoiceGuidanceRingVolume", { volume: 12, promptString: "x" }); assert.strictEqual(sys(r.now, "RingtoneAndVRVolumeSetting").volumeRingtoneAndVR, 12);
  nofr(click("syssettings", "SetVoiceGuidanceRingVolume", { volume: 2.5 }), "fraction");
  // the second read: leave, enter again, every value is where it was left
  var snap = JSON.stringify(F.st.syssettings);
  assert.strictEqual(back(), "system/Communication");
  r = ev(F.M, "system", "SelectSettings");
  assert.strictEqual(sys(r.later, "HandsfreeVolumeSetting").volumeHandsfreePhone, 1); assert.strictEqual(sys(r.later, "RingtoneAndVRVolumeSetting").volumeRingtoneAndVR, 12);
  assert.strictEqual(sys(r.later, "AutoDownloadText").SetAutoDownloadText, F.st.syssettings.AutoDownloadText.SetAutoDownloadText);
  assert.strictEqual(sys(r.later, "SMSNotify").evData, F.st.syssettings.SMSNotify.evData);
  assert.strictEqual(JSON.stringify(F.st.syssettings), snap);
  console.log("communication_settings_switches_and_volumes_stick");

  // sort order list, preset messages and the Bluetooth row: each opens, keeps the choice and Back returns
  comm();
  r = click("syssettings", "SelectContactsSortOrder"); assert.strictEqual(lastCtx(r), "syssettings/ContactsSortOrder");
  assert.strictEqual(sys(r.later, "ContactsSortOrder").contactsSortOrder, "LASTNameThenFirstName");
  r = click("syssettings", "SetContactsSortOrder", { contactsSortOrder: "FIRSTNameThenLastName" });
  assert.strictEqual(sys(r.now, "ContactsSortOrder").contactsSortOrder, "FIRSTNameThenLastName"); assert.strictEqual(F.M.top(), "syssettings/ContactsSortOrder");
  nofr(click("syssettings", "SetContactsSortOrder", { contactsSortOrder: "Random" }), "bad order");
  assert.strictEqual(back(), "syssettings/CommunicationSettings");
  assert.strictEqual(F.st.syssettings.ContactsSortOrder.contactsSortOrder, "FIRSTNameThenLastName");
  assert.strictEqual(sys(click("syssettings", "SelectContactsSortOrder").later, "ContactsSortOrder").contactsSortOrder, "FIRSTNameThenLastName");
  assert.strictEqual(back(), "syssettings/CommunicationSettings");
  r = click("syssettings", "SelectPresetMessages"); assert.strictEqual(lastCtx(r), "syssettings/PresetMessages");
  assert.strictEqual(back(), "syssettings/CommunicationSettings");
  r = click("syssettings", "SelectBluetooth"); assert.strictEqual(lastCtx(r), "btpairing/BTConnectionManager");
  assert.strictEqual(back(), "syssettings/CommunicationSettings");
  assert.strictEqual(back(), "system/Communication"); assert.strictEqual(back(), HOME);
  console.log("communication_settings_sub_screens_and_back_stack");

  // reset: the dialog opens; No leaves the settings; Yes puts the simulator defaults back, returns to the screen and the dialog is off the stack
  comm();
  click("syssettings", "SetSMSNotify", { evData: "Off" }); click("syssettings", "SetCallVolume", { callVolume: 7 });
  // the snapshot holds the default (On) for these four, so move them off it first
  click("syssettings", "SetIncomingCallNotify", { incomingCallNotify: "Off" }); click("syssettings", "SetAutoDownloadCallHistory", { autoDownloadCallHistory: "Off" });
  click("syssettings", "SetAutoDownloadText", { autoDownloadText: "Off" }); click("syssettings", "SetAutoDownloadEmail", { autoDownloadEmail: "Off" });
  ["IncomingCallNotification", "AutoDownloadCallHistory", "AutoDownloadText", "AutoDownloadEmail"].forEach(function (id) {
    assert.ok(JSON.stringify(F.st.syssettings[id]).indexOf("Off") > 0, id + " is off before the reset");
  });
  r = click("syssettings", "ResetComSettingsConf"); assert.strictEqual(lastCtx(r), "syssettings/CommunicationSettingsReset");
  var keep = JSON.stringify(F.st);
  assert.strictEqual(lastCtx(click("common", "Global.No")), "syssettings/CommunicationSettings"); assert.strictEqual(JSON.stringify(F.st), keep);
  click("syssettings", "ResetComSettingsConf");
  r = click("common", "Global.Yes");
  assert.strictEqual(lastCtx(r), "syssettings/CommunicationSettings"); assert.strictEqual(F.M.top(), "syssettings/CommunicationSettings");
  var D = { SMSNotify: ["evData", "On"], EmailNotify: ["emailNotify", "On"], IncomingCallNotification: ["incomingCallNotify", "On"],
    AutoDownloadCallHistory: ["autoDownloadCallHistory", "On"], AutoDownloadContacts: ["autoDownloadContacts", "On"], AutoDownloadText: ["SetAutoDownloadText", "On"],
    AutoDownloadEmail: ["autoDownloadEmail", "On"], RingToneType: ["ringtone", "Inband"], MobileEmergencyNumber: ["mobileEmergencyNumberEnable", "Off"],
    ContactsSortOrder: ["contactsSortOrder", "FIRSTNameThenLastName"], HandsfreeVolumeSetting: ["volumeHandsfreePhone", 32], RingtoneAndVRVolumeSetting: ["volumeRingtoneAndVR", 32] };
  Object.keys(D).forEach(function (id) {
    assert.strictEqual(F.st.syssettings[id][D[id][0]], D[id][1], id + " in the state");
    assert.strictEqual(sys(r.now.concat(r.later), id)[D[id][0]], D[id][1], id + " sent");
  });
  assert.strictEqual(F.st.syssettings.PhoneVolumeControl.phoneVolumeControl, "Enabled");   // a gate is not a setting
  assert.strictEqual(F.st.syssettings.MobilePhone911SettingAvailableUnavailable.mobilePhone911Setting, "Available");
  assert.strictEqual(F.st.presetMessages.length, 6);   // the preset list is content, not a setting
  assert.strictEqual(back(), "system/Communication");   // a second read: the dialog is not on the stack
  assert.strictEqual(sys(ev(F.M, "system", "SelectSettings").later, "SMSNotify").evData, "On");
  assert.strictEqual(back(), "system/Communication"); assert.strictEqual(back(), HOME);
  // Yes on the other dialogs of the app still only goes Back
  F = fresh(); ev(F.M, "system", "SelectSettings"); tabSys();
  function tabSys() { ev(F.M, "common", "Global.IntentSettingsTab", { payload: { settingsTab: "System" } }); click("syssettings", "SelectFactoryReset"); }
  keep = JSON.stringify(F.st);
  assert.strictEqual(lastCtx(click("common", "Global.Yes")), "syssettings/SystemTab"); assert.strictEqual(JSON.stringify(F.st), keep);
  console.log("communication_settings_reset_dialog_resets_and_leaves_a_clean_stack");
})();

// ---- last dead controls (B19): diagnostics ----
(function () {
  var F, r;
  function lastCtx(x) { var c = x.now.concat(x.later).filter(function (f) { return f.msgType === "ctxtChg"; }); return c.length ? target(c[c.length - 1]) : null; }
  function click(id, p) { return sendTo(F.M, "diag", id, p); }
  function dg(frames, id) { return ef(frames, "diag", id); }
  function openDiag() { F = fresh(); r = ev(F.M, "syssettings", "SelectDiagnostics"); assert.strictEqual(lastCtx(r), "diag/Diagnostics"); assert.strictEqual(F.M.top(), "diag/Diagnostics"); return r; }

  // entry frames: the test list, the mode and the idle button state
  openDiag();
  var c = F.M.connect().now;
  assert.deepStrictEqual(dg(c, "TestModeStatus"), [{ mode: "NormalTestMode" }]);
  assert.deepStrictEqual(dg(c, "TestInfo"), [{ testInfo: [{ TestID: 11, TestName: "Trouble codes" }, { TestID: 12, TestName: "Display check" }, { TestID: 13, TestName: "Audio path check" }], totalNoOfTest: 3, endOfList: true }]);
  var idle = dg(c, "GUIState")[0];
  assert.strictEqual(idle.exitText, "EXIT"); assert.strictEqual(idle.enterEnabled, true); assert.strictEqual(idle.keypadButtonsStatus.length, 10);
  assert.strictEqual(dg(c, "TestStatus").length, 0); assert.strictEqual(dg(c, "DataResponse").length, 0);
  assert.strictEqual(dg(F.M.show("diag/Diagnostics").later, "TestInfo").length, 1);

  // ReadDTC lists the stored codes and the screen goes to its running state
  r = click("ReadDTC", { testId: 11 });
  assert.strictEqual(F.st.diag.running, 11);
  assert.deepStrictEqual(dg(r.now, "TestStatus"), [{ teststatus: "Trouble codes - Running" }]);
  assert.deepStrictEqual(dg(r.now, "DataResponse"), [{ dataresponse: { response_message: "B1A02  Rear camera circuit open\nU0155  Cluster link timeout\nC1B40  Wheel speed signal implausible" }, endOfData: true }]);
  var run = dg(r.now, "GUIState")[0];
  assert.strictEqual(run.exitText, "END"); assert.strictEqual(run.enterEnabled, false); assert.strictEqual(run.clearEnabled, false); assert.strictEqual(run.keypadEnabled, false);
  assert.strictEqual(F.M.top(), "diag/Diagnostics");
  // a running test blocks a second one, Clear and the mode switch
  nofr(click("ReadDTC", { testId: 12 }), "second test"); nofr(click("ClearDTC"), "clear while running"); nofr(click("ActivateJCITest"), "mode while running");
  assert.strictEqual(F.st.diag.codes.length, 3);
  // the second read: a new page is told the running state and the data
  c = F.M.connect().now;
  assert.strictEqual(dg(c, "GUIState")[0].exitText, "END"); assert.strictEqual(dg(c, "TestStatus")[0].teststatus, "Trouble codes - Running");
  assert.ok(/B1A02/.test(dg(c, "DataResponse")[0].dataresponse.response_message));

  // EndTest ends it: the idle buttons come back, the data stays, the test can run again
  r = click("EndTest");
  assert.strictEqual(F.st.diag.running, null);
  assert.strictEqual(dg(r.now, "GUIState")[0].exitText, "EXIT"); assert.strictEqual(dg(r.now, "GUIState")[0].enterEnabled, true);
  assert.deepStrictEqual(dg(r.now, "TestStatus"), [{ teststatus: "Trouble codes - Ended" }]);
  nofr(click("EndTest"), "end with no test");
  assert.ok(/B1A02/.test(dg(F.M.connect().now, "DataResponse")[0].dataresponse.response_message));
  assert.strictEqual(dg(click("ReadDTC", { testId: 12 }).now, "DataResponse")[0].dataresponse.response_message, "Display check passed");
  click("EndTest");

  // ClearDTC empties the codes for real: the same test read again lists none
  r = click("ClearDTC");
  assert.deepStrictEqual(F.st.diag.codes, []);
  assert.deepStrictEqual(dg(r.now, "TestStatus"), [{ teststatus: "Trouble codes - Cleared" }]);
  assert.strictEqual(dg(r.now, "DataResponse")[0].dataresponse.response_message, "No trouble codes stored");
  r = click("ReadDTC", { testId: 11 });
  assert.strictEqual(dg(r.now, "DataResponse")[0].dataresponse.response_message, "No trouble codes stored");
  click("EndTest");

  // bad ids and payloads change nothing
  var keep = JSON.stringify(F.st);
  [undefined, null, {}, { testId: 99 }, { testId: "11" }, { testId: 1.5 }, { testId: 10010 }, { testId: null }].forEach(function (p) { nofr(click("ReadDTC", p), "ReadDTC " + JSON.stringify(p)); });
  assert.strictEqual(JSON.stringify(F.st), keep);

  // the JCI pair: the long press swaps the list and the mode, the second one swaps it back
  r = click("ActivateJCITest");
  assert.strictEqual(F.st.diag.mode, "JCITestMode");
  assert.deepStrictEqual(dg(r.now, "TestModeStatus"), [{ mode: "JCITestMode" }]);
  assert.strictEqual(dg(r.now, "TestInfo")[0].testInfo[0].TestID, 10010); assert.strictEqual(dg(r.now, "TestInfo")[0].totalNoOfTest, 2);
  assert.strictEqual(r.now.filter(function (f) { return f.msgId === "ClearScreen"; }).length, 1);
  nofr(click("ActivateJCITest"), "already JCI");
  nofr(click("ReadDTC", { testId: 11 }), "a normal id in JCI mode");
  assert.strictEqual(dg(click("ReadDTC", { testId: 10020 }).now, "DataResponse")[0].dataresponse.response_message, "Backlight ramp completed");
  nofr(click("DeactivateJCITest"), "mode switch while running");
  click("EndTest");
  assert.strictEqual(dg(F.M.connect().now, "TestModeStatus")[0].mode, "JCITestMode");
  r = click("DeactivateJCITest");
  assert.strictEqual(F.st.diag.mode, "NormalTestMode"); assert.strictEqual(dg(r.now, "TestInfo")[0].totalNoOfTest, 3);
  nofr(click("DeactivateJCITest"), "already Normal");

  // Deactivation leaves the screen and the session: nothing runs, the windows are empty, the Back stack is clean, the codes stay
  openDiag(); click("ActivateJCITest"); click("ReadDTC", { testId: 10020 }); assert.strictEqual(F.st.diag.running, 10020);
  r = click("Deactivation");
  assert.strictEqual(lastCtx(r), HOME); assert.strictEqual(F.M.top(), HOME);
  assert.strictEqual(F.st.diag.running, null); assert.strictEqual(F.st.diag.status, ""); assert.strictEqual(F.st.diag.data, ""); assert.strictEqual(F.st.diag.mode, "NormalTestMode");
  assert.strictEqual(F.st.diag.codes.length, 3);
  assert.deepStrictEqual(dg(r.now, "TestModeStatus"), [{ mode: "NormalTestMode" }]);
  assert.strictEqual(ev(F.M, "common", "Global.GoBack").now.length, 0);
  r = ev(F.M, "syssettings", "SelectDiagnostics"); assert.strictEqual(lastCtx(r), "diag/Diagnostics");
  assert.strictEqual(dg(r.later, "TestInfo")[0].totalNoOfTest, 3);
  // entered from a screen deeper in the stack, Deactivation lands on the screen it was opened from
  F = fresh(); ev(F.M, "system", "SelectApplications"); ev(F.M, "syssettings", "SelectDiagnostics");
  assert.strictEqual(lastCtx(click("Deactivation")), "system/Applications");
  assert.strictEqual(lastCtx(ev(F.M, "common", "Global.GoBack")), HOME);
  // opened by a jump onto an empty stack: Deactivation still goes somewhere
  F = fresh(); F.M.jump("diag/Diagnostics"); assert.strictEqual(lastCtx(click("Deactivation")), HOME);
  // unusable stored values send nothing
  F = fresh(); F.st.diag.codes = "bad"; assert.strictEqual(dg(F.M.connect().now, "TestInfo").length, 0); nofr(click("ReadDTC", { testId: 11 }), "bad state");
  console.log("diag_engine_read_clear_end_deactivate_and_jci_pair");
})();

// ---- last dead controls (B21): drive recording ----
(function () {
  var F, r;
  function lastCtx(x) { var c = x.now.concat(x.later).filter(function (f) { return f.msgType === "ctxtChg"; }); return c.length ? target(c[c.length - 1]) : null; }
  function click(id, p) { return sendTo(F.M, "vdt", id, p); }
  function vd(frames, id) { return ef(frames, "vdt", id); }
  function openList() {
    F = fresh(); ev(F.M, "system", "SelectApplications");
    r = ev(F.M, "system", "SelectDriveRecord"); assert.strictEqual(lastCtx(r), "vdt/DriveChartDetails"); assert.strictEqual(F.M.top(), "vdt/DriveChartDetails");
    return r;
  }
  function nums(frames) { return vd(frames, "DriveFileList")[0].FileList.Driver_Files.map(function (f) { return f.DrvLogNum; }); }

  openList();
  assert.strictEqual(F.st.vdt.recordingOn, false);
  // Start: a log row is added at the head, the list says so, and Stop is enabled
  r = click("SelectStartRecording");
  assert.strictEqual(F.st.vdt.recordingOn, true);
  assert.deepStrictEqual(nums(r.now), [4, 3, 2, 1]);
  assert.strictEqual(vd(r.now, "DriveFileList")[0].FileList.Log_Count, 4);
  assert.strictEqual(vd(r.now, "DriveFileList")[0].FileList.Driver_Files[0].DriverTimeStamp, 1767268800);
  assert.deepStrictEqual(vd(r.now, "activateDeactivate"), [{ recordingStatus: "MANUAL_RECORDING_ENABLE" }]);
  assert.strictEqual(F.M.top(), "vdt/DriveChartDetails");
  // a second Start is not a second recording
  nofr(click("SelectStartRecording"), "start while recording"); assert.strictEqual(F.st.vdt.files.length, 4);
  // the recording survives leaving the screen and coming back: same state, same list
  ev(F.M, "common", "Global.GoBack"); assert.strictEqual(F.M.top(), "system/Applications");
  ev(F.M, "system", "SelectDriveRecord");
  assert.strictEqual(F.st.vdt.recordingOn, true); assert.strictEqual(F.st.vdt.files.length, 4); assert.strictEqual(F.st.vdt.files[0].DrvLogNum, 4);
  // the log being written can be neither locked nor deleted
  nofr(click("SetProtectFilesOnOff", { logNumber: 4, onOffValue: "CMU_PROTECT_FILE_ON_REQUEST" }), "lock the log being written");
  nofr(click("SelectClearLogData", { driverID_logNumber: 4, deleteRequest: "CMU_FILE_DELETE_REQUEST" }), "delete the log being written");
  assert.strictEqual(F.st.vdt.files[0].Protected_Status, "false");
  assert.strictEqual(vd(click("SetProtectFilesOnOff", { logNumber: 3, onOffValue: "CMU_PROTECT_FILE_ON_REQUEST" }).now, "DriveFileList").length, 1);
  // Stop: the recording is complete, the log stays, the screen is told it is written
  r = click("SelectStopRecording");
  assert.strictEqual(F.st.vdt.recordingOn, false);
  assert.deepStrictEqual(nums(r.now), [4, 3, 2, 1]);
  assert.deepStrictEqual(vd(r.now, "activateDeactivate"), [{ recordingStatus: "FILE_WRITE_COMPLETE" }]);
  nofr(click("SelectStopRecording"), "stop with no recording");
  // the second read: a new page gets the stopped state and the written log
  r = F.M.connect().now;
  assert.deepStrictEqual(nums(r), [4, 3, 2, 1]); assert.strictEqual(F.st.vdt.recordingOn, false);
  // and the pair repeats with the next log number
  r = click("SelectStartRecording"); assert.deepStrictEqual(nums(r.now), [5, 4, 3, 2, 1]);
  click("SelectStopRecording");
  // a page lost mid-recording closes it: the screen cannot show a recording it never counted
  click("SelectStartRecording"); assert.strictEqual(F.st.vdt.recordingOn, true);
  r = F.M.connect().now;
  assert.strictEqual(F.st.vdt.recordingOn, false); assert.deepStrictEqual(nums(r), [6, 5, 4, 3, 2, 1]);
  assert.strictEqual(target(F.M.initGui().now[0]), "vdt/DriveChartDetails");
  click("SelectStartRecording"); F.M.initGui(); assert.strictEqual(F.st.vdt.recordingOn, false);
  // manual recording not allowed, or unusable stored values: Start does nothing
  F = fresh(); F.st.vdt.recording = false; nofr(click("SelectStartRecording"), "recording not allowed"); assert.strictEqual(F.st.vdt.recordingOn, false);
  F = fresh(); F.st.vdt.files = "bad"; nofr(click("SelectStartRecording"), "bad files");
  F = fresh(); F.st.system.clock = "now"; nofr(click("SelectStartRecording"), "bad clock"); assert.strictEqual(F.st.vdt.files.length, 3);
  console.log("vdt_recording_start_stop_pair_and_state_sticks");
})();

// ---- last dead controls (B20): the camera mini view ----
(function () {
  var F, r, keep, SCR = "backupparking/NoVideoSignalNotification";
  function lastCtx(x) { var c = x.now.concat(x.later).filter(function (f) { return f.msgType === "ctxtChg"; }); return c.length ? target(c[c.length - 1]) : null; }
  function click(id, p) { return sendTo(F.M, "backupparking", id, p); }
  function mv(frames) { return ef(frames, "backupparking", "MiniViewStatus"); }

  F = fresh(); F.M.jump(SCR); assert.strictEqual(F.M.top(), SCR);
  assert.deepStrictEqual(mv(F.M.connect().now), [{ miniViewPSD: "miniViewOff" }]);
  // the open animation ends with MiniViewOn; MiniViewOff closes it again, and each is answered with the status the screen needs
  r = click("MiniViewOn");
  assert.strictEqual(F.st.backupparking.miniView, true); assert.deepStrictEqual(mv(r.now), [{ miniViewPSD: "miniViewOn" }]);
  assert.strictEqual(F.M.top(), SCR); assert.strictEqual(lastCtx(r), null);
  // a repeat changes nothing but is still answered: the screen waits for the status after MiniViewOff
  r = click("MiniViewOn"); assert.deepStrictEqual(mv(r.now), [{ miniViewPSD: "miniViewOn" }]); assert.strictEqual(F.st.backupparking.miniView, true);
  // the second read: a new page is told the open state
  assert.deepStrictEqual(mv(F.M.connect().now), [{ miniViewPSD: "miniViewOn" }]);
  r = click("MiniViewOff");
  assert.strictEqual(F.st.backupparking.miniView, false); assert.deepStrictEqual(mv(r.now), [{ miniViewPSD: "miniViewOff" }]);
  assert.strictEqual(F.M.top(), SCR);
  r = click("MiniViewOff"); assert.deepStrictEqual(mv(r.now), [{ miniViewPSD: "miniViewOff" }]); assert.strictEqual(F.st.backupparking.miniView, false);
  assert.deepStrictEqual(mv(F.M.connect().now), [{ miniViewPSD: "miniViewOff" }]);
  // the state survives leaving the screen and coming back
  click("MiniViewOn");
  assert.strictEqual(lastCtx(ev(F.M, "common", "Global.GoBack")), HOME); assert.strictEqual(F.M.top(), HOME);
  F.M.jump(SCR); assert.strictEqual(F.st.backupparking.miniView, true);
  r = click("MiniViewOff"); assert.strictEqual(mv(r.now)[0].miniViewPSD, "miniViewOff");
  // the screen is leaveable after MiniViewOff, by Back and by Home
  assert.strictEqual(lastCtx(ev(F.M, "common", "Global.GoBack")), HOME);
  F.M.jump(SCR); click("MiniViewOn"); assert.strictEqual(lastCtx(ev(F.M, "common", "Global.IntentHome")), HOME);
  // the button exists on two screens only; from any other the events change nothing
  F = fresh(); F.M.show(HOME); keep = JSON.stringify(F.st);
  nofr(click("MiniViewOn"), "mini view from Home"); nofr(click("MiniViewOff"), "mini view off from Home"); assert.strictEqual(JSON.stringify(F.st), keep);
  F = fresh(); F.M.jump("backupparking/BUCAndPSMDisplay"); assert.deepStrictEqual(mv(click("MiniViewOn").now), [{ miniViewPSD: "miniViewOn" }]);
  // an unusable stored value is not sent
  F = fresh(); F.st.backupparking.miniView = "on"; assert.strictEqual(mv(F.M.connect().now).length, 0); F.M.jump(SCR); nofr(click("MiniViewOn"), "bad state");
  console.log("camera_mini_view_pair_answers_and_state_sticks");
})();

// ---- last dead controls (B23): the emergency call ----
(function () {
  var F, r, CONN = "mobile911/Active911CallConnected", CONNING = "mobile911/Active911CallConnecting", HAND = "mobile911/CallOnMobileDevice",
    NOTICE = "mobile911/CollisionDetectedDialog", RETRY = "mobile911/NoConnectionUsePhoneAlert";
  function lastCtx(x) { var c = x.now.concat(x.later).filter(function (f) { return f.msgType === "ctxtChg"; }); return c.length ? target(c[c.length - 1]) : null; }
  function click(id, p) { return sendTo(F.M, "mobile911", id, p); }
  function m9(frames, id) { return frames.filter(function (f) { return f.uiaId === "mobile911" && f.msgId === id; }).length; }
  function back() { return lastCtx(ev(F.M, "common", "Global.GoBack")); }
  function empty() { assert.strictEqual(ev(F.M, "common", "Global.GoBack").now.length, 0, "nothing below Home"); }

  // the call screens put the call up at once, and the elapsed counter starts with it
  F = fresh(); r = F.M.jump(CONN);
  assert.strictEqual(F.M.top(), CONN); assert.deepStrictEqual(F.st.mobile911.call, { audio: "Vehicle", barged: false });
  assert.strictEqual(m9(r.now.concat(r.later), "StartElapsedTimeCount"), 1);
  assert.strictEqual(m9(F.M.show(CONN).later, "StartElapsedTimeCount"), 0);   // a second look does not restart it
  // Barge in records itself and answers nothing; the screen stays and a repeat changes nothing
  nofr(click("BargeIntoCall"), "barge frames"); assert.strictEqual(F.st.mobile911.call.barged, true); assert.strictEqual(F.M.top(), CONN);
  var keep = JSON.stringify(F.st); click("BargeIntoCall"); assert.strictEqual(JSON.stringify(F.st), keep);
  // Transfer moves the call to the phone and the handset screen replaces the call screen; the other direction undoes it
  r = click("TransferToHandset");
  assert.strictEqual(lastCtx(r), HAND); assert.strictEqual(F.M.top(), HAND); assert.strictEqual(F.st.mobile911.call.audio, "Handset");
  nofr(click("BargeIntoCall"), "barge on the handset screen"); nofr(click("TransferToHandset"), "to the handset from the handset screen");
  r = click("TransferFromHandset");
  assert.strictEqual(lastCtx(r), CONN); assert.strictEqual(F.st.mobile911.call.audio, "Vehicle"); assert.strictEqual(F.st.mobile911.call.barged, true);
  nofr(click("TransferFromHandset"), "from the handset on the call screen");
  // the second read: the screens come back from the state, with no new call and the audio as it was left
  click("TransferToHandset");
  assert.strictEqual(m9(F.M.show(HAND).later, "StartElapsedTimeCount"), 0); assert.strictEqual(F.st.mobile911.call.audio, "Handset");
  // Hang up from the handset screen: the call ends, every screen is gone, and the stack below is clean
  r = click("HangUp");
  assert.strictEqual(F.st.mobile911.call, null); assert.strictEqual(m9(r.now, "EndElapsedTimeCount"), 1);
  assert.strictEqual(lastCtx(r), HOME); assert.strictEqual(F.M.top(), HOME); empty();
  click("HangUp"); assert.strictEqual(F.M.top(), HOME); assert.strictEqual(F.st.mobile911.call, null);   // a repeat ends nothing

  // from deep in the stack, with the notice and a transfer between: one HangUp lands on the screen the call was opened from
  F = fresh(); ev(F.M, "system", "SelectApplications"); F.M.jump(NOTICE); F.M.jump(CONNING);
  assert.strictEqual(F.M.top(), CONNING); assert.strictEqual(F.st.mobile911.call.audio, "Vehicle");
  click("TransferToHandset"); assert.strictEqual(F.M.top(), HAND);
  click("TransferFromHandset");
  r = click("HangUp");
  assert.strictEqual(lastCtx(r), "system/Applications"); assert.strictEqual(F.M.top(), "system/Applications");
  assert.strictEqual(back(), HOME); empty();

  // Back on a call screen ends the call as well, so no call is left without a screen
  F = fresh(); F.M.jump(CONN); r = ev(F.M, "common", "Global.GoBack");
  assert.strictEqual(lastCtx(r), HOME); assert.strictEqual(F.st.mobile911.call, null); assert.strictEqual(m9(r.now, "EndElapsedTimeCount"), 1); empty();
  F = fresh(); F.M.jump(HAND); assert.strictEqual(back(), HOME); assert.strictEqual(F.st.mobile911.call, null);

  // the handset screen with no call, or a call on the other audio: the screen shown is the truth
  F = fresh(); r = F.M.jump(HAND); assert.deepStrictEqual(F.st.mobile911.call, { audio: "Handset", barged: false }); assert.strictEqual(m9(r.now.concat(r.later), "StartElapsedTimeCount"), 1);
  F = fresh(); F.M.jump(CONN); F.M.jump(HAND); assert.strictEqual(F.st.mobile911.call.audio, "Handset");

  // the notice: Cancel Call closes it and starts no call; a call up under it is ended too
  F = fresh(); F.M.jump(NOTICE); keep = JSON.stringify(F.st);
  r = click("HangUp"); assert.strictEqual(lastCtx(r), HOME); assert.strictEqual(JSON.stringify(F.st), keep); assert.strictEqual(m9(r.now, "EndElapsedTimeCount"), 0);
  F = fresh(); F.M.jump(NOTICE); F.M.jump(CONN); click("HangUp"); assert.strictEqual(F.M.top(), HOME); empty();

  // Retry: the alert is replaced by the call screen, which is leaveable
  F = fresh(); F.M.jump(RETRY); assert.strictEqual(F.st.mobile911.call, null);
  assert.strictEqual(back(), HOME); assert.strictEqual(F.st.mobile911.call, null);   // the alert's Back button
  F = fresh(); F.M.jump(RETRY); r = click("SelectRetry");
  assert.strictEqual(lastCtx(r), CONN); assert.strictEqual(F.M.top(), CONN); assert.deepStrictEqual(F.st.mobile911.call, { audio: "Vehicle", barged: false });
  assert.strictEqual(m9(r.now, "StartElapsedTimeCount"), 1);
  assert.strictEqual(lastCtx(click("HangUp")), HOME); empty();
  F = fresh(); F.M.jump(CONN); nofr(click("SelectRetry"), "retry from the call screen");
  F = fresh(); nofr(click("SelectRetry"), "retry from Home");
  F = fresh(); nofr(click("TransferToHandset"), "transfer from Home"); nofr(click("BargeIntoCall"), "barge from Home"); assert.strictEqual(F.st.mobile911.call, null);

  // the other alerts and dialogs hang up too, and a stored value that is unusable falls back to the plain Back
  F = fresh(); F.M.jump("mobile911/PhoneNotFound"); assert.strictEqual(lastCtx(click("HangUp")), HOME);
  F = fresh(); F.st.mobile911 = null; F.M.jump(NOTICE); assert.strictEqual(lastCtx(click("HangUp")), HOME);
  F = fresh(); F.st.mobile911.call = { audio: "Moon" }; F.M.jump(NOTICE); assert.strictEqual(lastCtx(click("HangUp")), HOME);
  console.log("emergency_call_answers_at_once_transfers_and_every_end_leaves_a_clean_stack");
})();

// ---- last dead controls (B2, B4): the Home long press and the Tune dial centre press ----
(function () {
  var F, r;
  function lastCtx(x) { var c = x.now.concat(x.later).filter(function (f) { return f.msgType === "ctxtChg"; }); return c.length ? target(c[c.length - 1]) : null; }
  // Home long press: Home with a clean stack, from a deep screen and from Home itself
  F = fresh(); ev(F.M, "system", "SelectApplications"); ev(F.M, "system", "SelectDriveRecord");
  assert.strictEqual(F.M.top(), "vdt/DriveChartDetails");
  var keep = JSON.stringify(F.st);
  r = ev(F.M, "common", "Global.IntentHomeLongPress");
  assert.strictEqual(lastCtx(r), HOME); assert.strictEqual(F.M.top(), HOME); assert.strictEqual(JSON.stringify(F.st), keep);
  assert.strictEqual(ev(F.M, "common", "Global.GoBack").now.length, 0, "no stack left");
  assert.strictEqual(lastCtx(ev(F.M, "common", "Global.IntentHomeLongPress")), HOME);
  // the Tune dial centre press, both bands: back to NowPlaying, the tuned station and the stack as they were
  [["fmradio", "SelectRadioFM", "SelectTune"], ["amradio", "SelectRadioAM", "SelectTune"]].forEach(function (b) {
    F = fresh(); ev(F.M, "system", b[1]); ev(F.M, b[0], b[2]);
    assert.strictEqual(F.M.top(), b[0] + "/Tune", b[0]);
    sendTo(F.M, b[0], "TuneUp", { stepCount: 1 });
    var tuned = F.st[b[0]].freq, snap = JSON.stringify(F.st);
    r = ev(F.M, b[0], "StationFrequencyShortPress");
    assert.strictEqual(lastCtx(r), b[0] + "/NowPlaying", b[0]); assert.strictEqual(F.M.top(), b[0] + "/NowPlaying", b[0]);
    assert.strictEqual(F.st[b[0]].freq, tuned, b[0]); assert.strictEqual(JSON.stringify(F.st), snap, b[0]);
    assert.strictEqual(lastCtx(ev(F.M, "common", "Global.GoBack")), HOME, b[0]);
  });
  console.log("home_long_press_and_tune_dial_centre_press_have_an_outcome");
})();


// ---- fix round: the emergency call ends when a call screen is left by Home ----
(function () {
  var F, r, CONN = "mobile911/Active911CallConnected", HAND = "mobile911/CallOnMobileDevice";
  function lastCtx(x) { var c = x.now.concat(x.later).filter(function (f) { return f.msgType === "ctxtChg"; }); return c.length ? target(c[c.length - 1]) : null; }
  function ends(frames) { return frames.filter(function (f) { return f.uiaId === "mobile911" && f.msgId === "EndElapsedTimeCount"; }).length; }
  ["Global.IntentHome", "Global.IntentHomeLongPress"].forEach(function (id) {
    [CONN, HAND].forEach(function (scr) {
      F = fresh(); ev(F.M, "system", "SelectApplications"); F.M.jump(scr);
      assert.notStrictEqual(F.st.mobile911.call, null, scr);
      r = ev(F.M, "common", id);
      assert.strictEqual(lastCtx(r), HOME, id + " " + scr); assert.strictEqual(F.st.mobile911.call, null, id + " " + scr);
      assert.strictEqual(ends(r.now), 1, id + " " + scr);
    });
  });
  // Home from a screen that is not a call screen touches no call and sends nothing of this app
  F = fresh(); F.M.jump("mobile911/CollisionDetectedDialog"); r = ev(F.M, "common", "Global.IntentHome");
  assert.strictEqual(lastCtx(r), HOME); assert.strictEqual(ends(r.now), 0);
  console.log("emergency_call_ends_when_a_call_screen_is_left_by_home");
})();

// ---- fix round: the diagnostics screen comes back whole ----
(function () {
  var F, r;
  function dg(frames, id) { return ef(frames, "diag", id); }
  function sent(x) { return x.now.concat(x.later).filter(function (f) { return f.uiaId === "diag" && f.msgType === "msg"; }).map(function (f) { return f.msgId; }); }
  // a test is running and its status and data are on the screen; Home leaves, the way back in sends everything the screen needs
  F = fresh(); ev(F.M, "syssettings", "SelectDiagnostics"); sendTo(F.M, "diag", "ReadDTC", { testId: 11 });
  assert.notStrictEqual(F.st.diag.running, null);
  ev(F.M, "common", "Global.IntentHome");
  r = ev(F.M, "syssettings", "SelectDiagnostics");
  assert.deepStrictEqual(sent(r), ["TestModeStatus", "TestInfo", "GUIState", "TestStatus", "DataResponse"]);
  assert.strictEqual(dg(r.later, "GUIState")[0].exitText, "END");
  // an idle session re-entered after Deactivation: mode, list and key state, and no status or data lines
  sendTo(F.M, "diag", "EndTest"); sendTo(F.M, "diag", "Deactivation");
  r = ev(F.M, "syssettings", "SelectDiagnostics");
  assert.deepStrictEqual(sent(r).slice(0, 3), ["TestModeStatus", "TestInfo", "GUIState"]);
  assert.strictEqual(dg(r.later, "TestInfo")[0].totalNoOfTest, 3);
  console.log("diagnostics_entry_sends_the_whole_screen");
})();

// ---- fix round: the alerts and the phone search leave with Back and Cancel ----
(function () {
  var F, r, CONN = "mobile911/Active911CallConnected", SEARCH = "mobile911/SearchingFor911Phone", RETRYING = "mobile911/NoConnectionRetryingAlert";
  function lastCtx(x) { var c = x.now.concat(x.later).filter(function (f) { return f.msgType === "ctxtChg"; }); return c.length ? target(c[c.length - 1]) : null; }
  [[SEARCH, "Global.Cancel"], [SEARCH, "Global.GoBack"], [RETRYING, "Global.GoBack"], [RETRYING, "Global.Cancel"]].forEach(function (c) {
    // opened over the screen it came from, with a call up below it: the call and the screen below are left as they were
    F = fresh(); ev(F.M, "system", "SelectApplications"); F.M.jump(CONN); F.M.jump(c[0]);
    assert.strictEqual(F.M.top(), c[0]); var keep = JSON.stringify(F.st);
    r = ev(F.M, "common", c[1]);
    assert.strictEqual(lastCtx(r), CONN, c.join(" ")); assert.strictEqual(F.M.top(), CONN, c.join(" "));
    assert.strictEqual(JSON.stringify(F.st), keep, c.join(" "));
    // a second press leaves the call screen below (and ends its call), a third goes Home: no dead end
    assert.strictEqual(lastCtx(ev(F.M, "common", "Global.GoBack")), "system/Applications", c.join(" ")); assert.strictEqual(F.st.mobile911.call, null);
    assert.strictEqual(lastCtx(ev(F.M, "common", "Global.GoBack")), HOME, c.join(" "));
    // opened on its own: it goes Home
    F = fresh(); F.M.jump(c[0]); assert.strictEqual(lastCtx(ev(F.M, "common", c[1])), HOME, c.join(" "));
    assert.strictEqual(F.st.mobile911.call, null, c.join(" "));
  });
  console.log("phone_search_and_retry_alert_leave_with_back_and_cancel");
})();

// ---- final review: the screen stack and the payloads the fixes changed ----
(function () {
  // a folder level keeps one screen on the stack, so Back leaves the tree instead of redrawing the same folder
  var U = usb(), r;
  ev(U.M, "usbaudio", "BrowseFolders");
  press(U, "BrowseFolder", { folderId: 2, folderName: "Albums" }, "Folders", "FolderSongs");
  press(U, "BrowseFolder", { folderId: 5, folderName: "Long Road Home" }, "Folders", "FolderSongs");
  assert.strictEqual(U.M.top(), "usbaudio/Folders");
  r = ev(U.M, "common", "Global.GoBack");
  assert.strictEqual(target(ctxtOf(r)), "usbaudio/NowPlaying");   // the screen the browse list was opened from
  console.log("usb_folder_levels_share_one_screen_on_the_stack");
})();

(function () {
  // the view button of a two-view app swaps the screen instead of growing the Back stack
  [["ecoenergy", "ecoenergy/FuelConsumption"], ["idm", "idm/Simple"]].forEach(function (c) {
    var F = fresh(), r;
    ev(F.M, "system", "SelectApplications");
    F.M.jump(c[1]);
    var below = "system/Applications";
    ev(F.M, c[0], "SelectSwitchView"); ev(F.M, c[0], "SelectSwitchView"); ev(F.M, c[0], "SelectSwitchView");
    r = ev(F.M, "common", "Global.GoBack");
    assert.strictEqual(target(ctxtOf(r)), below, c[0]);
  });
  console.log("view_button_swaps_the_screen_and_keeps_the_back_stack");
})();

(function () {
  // leaving JCI test mode clears the screen, as entering it does, and the inbox payload names the account it lists
  var F = fresh(), r;
  F.M.jump("diag/Diagnostics");
  ev(F.M, "diag", "ActivateJCITest");
  r = ev(F.M, "diag", "DeactivateJCITest");
  assert.strictEqual(fids(r.now.concat(r.later))[0], "ClearScreen");
  F = fresh();
  ev(F.M, "system", "SelectEmail");
  F.st.email.account = F.st.email.accounts[0].id;
  r = ev(F.M, "email", "SelectImportEmail");
  assert.strictEqual(pl(r.now.concat(r.later), "AppDownloadedMessagesPayload").messageList.instanceID, F.st.email.accounts[0].id);
  console.log("jci_test_exit_clears_the_screen_and_the_inbox_payload_names_its_account");
})();

(function () {
  // Home, the most visited screen: its ctx sends the clock and the now playing source
  var F = fresh(), r = F.M.show(HOME);
  assert.deepStrictEqual(plu(r.later, "syssettings", "SendCurrentTimeEpoch"), { u32TimestampSec: F.st.system.clock });
  assert.ok(plu(r.later, "system", "StatusUpdateAudioSource"));
  F.st.system.clock = F.st.system.clock + 3600;
  assert.deepStrictEqual(plu(F.M.show(HOME).later, "syssettings", "SendCurrentTimeEpoch"), { u32TimestampSec: F.st.system.clock });
  console.log("home_screen_sends_the_clock_and_the_audio_source");
})();

console.log("ok");
