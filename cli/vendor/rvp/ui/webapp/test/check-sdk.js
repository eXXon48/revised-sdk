// headless logic check for deploy/sdk.js (registry, rows, overlay lifecycle). Not deployed.
// run: node ui/webapp/test/check-sdk.js ui/deploy/sdk.js
var assert = require("assert"), path = require("path"), fs = require("fs"), vm = require("vm");
var SRC = path.resolve(process.argv[2] || path.join(__dirname, "..", "..", "deploy", "sdk.js"));
var code = fs.readFileSync(SRC, "utf8");
assert(!fs.readFileSync(SRC).some(function (b) { return b > 127; }), "sdk.js must be ASCII-only");

function Node(tag) { this.tagName = tag; this.children = []; this.parentNode = null; this.className = ""; this.style = {}; this.textContent = ""; this.id = ""; this.scrollTop = 0; this.scrollHeight = 1000; this.clientHeight = 400; this.ev = {}; }
Node.prototype.appendChild = function (c) { c.parentNode = this; this.children.push(c); return c; };
Node.prototype.removeChild = function (c) { this.children.splice(this.children.indexOf(c), 1); c.parentNode = null; };
Node.prototype.addEventListener = function (t, f) { this.ev[t] = f; };
Object.defineProperty(Node.prototype, "innerHTML", { set: function () { this.children = []; }, get: function () { return ""; } });
function find(n, id) { if (n.id === id) return n; for (var i = 0; i < n.children.length; i++) { var r = find(n.children[i], id); if (r) return r; } return null; }
function inside(n, anc) { while (n) { if (n === anc) return true; n = n.parentNode; } return false; }

var logs, frames, body, head, fw, sysApp, calls, wl, intervals, sb;
function mkList(name) { return function () { return { itemCount: 1, items: [{ stock: name }] }; }; }
function load(lateFw) {   // lateFw: window.framework appears only after the first waitFor poll
  logs = []; frames = []; calls = []; wl = {}; intervals = []; body = new Node("body"); head = new Node("head");
  global.window = { log: { info: function (m) { logs.push(m); } }, requestAnimationFrame: function (f) { frames.push(f); },
    addEventListener: function (t, f, cap) { assert.strictEqual(cap, true, "capture"); assert(!wl[t], "one " + t + " listener"); wl[t] = f; } };
  global.document = { body: body, head: head, createElement: function (t) { return new Node(t); }, getElementById: function (id) { return find(body, id); } };
  global.setInterval = function (f) { intervals.push(f); try { f(); } catch (e) {} return 1; };   // waitFor polls once at once
  global.clearInterval = function () {};
  global.setTimeout = function (f) { frames.push(f); return 1; };
  sysApp = { _currentContext: { ctxtId: "Applications" }, _buildApplicationsDataList: mkList("a"), _buildEntertainmentDataList: mkList("e") };
  fw = { sendEventToMmui: function () { calls.push([].slice.call(arguments)); }, getAppInstance: function (id) { return id === "system" ? sysApp : null; },
    _contextChange: function (o) { calls.push(["ctx", o.ctxtId]); },
    _focusStackChange: function (l) { this._focusStack = l; },
    _appInstances: {}, _initApp: function (id) { this._appInstances[id] = emnaviFake(); } };
  sb = { divElt: new Node("div"), _appNameDiv: new Node("div"), homeBtn: { divElt: new Node("div") }, log: [],
    showHomeBtn: function (v) { this.log.push(["home", v]); this.homeBtn.divElt.style.display = v ? "block" : "none"; },
    setAppName: function (t) {   // as the stock one: a .png is a picture instead of a text
      var pic = t && t.indexOf(".png") >= 0;
      this.log.push(["name", t]); this._appNameDiv.textContent = pic ? "" : t || ""; this._appNameDiv.style.backgroundImage = pic ? "url(" + t + ")" : "none";
    },
    setSbnDisplayed: function (f) { this.log.push(["sbn", f]); },
    _homeBtnSelected: function () { this.log.push(["homeSel"]); } };
  sb.homeBtn.divElt.style.display = "none";
  fw.common = { statusBar: sb };
  if (!lateFw) window.framework = fw;
  vm.runInThisContext(code, { filename: SRC });
}
function scripts() { return head.children.filter(function (c) { return c.tagName === "script"; }); }
function regScript() { return scripts()[0]; }
var STORE = { pkg: "cmu-re-store", id: "store", section: "applications", label: "Revised Store", base: "/data_persist/cmu-re/pkg/cmu-re-store/ui/", main: "controls.js", listen: false };
var P1 = { pkg: "p1", id: "dash", section: "applications", label: "Dash", base: "/p1/ui/", main: "m.js", listen: false };
var P2 = { pkg: "p2", id: "ent", section: "entertainment", label: "Ent", base: "/p2/ui/", main: "e.js", listen: false };
function reg(entries) { window.RevisedHMI_registry({ apiVersion: 1, entries: entries }); regScript().onload(); }
function rows(fn, ctxt) { sysApp._currentContext.ctxtId = ctxt; return sysApp[fn](); }
function rowOf(e) { return { appData: { appName: "rvp:" + e.pkg + "/" + e.id, isVisible: true, audioSourceId: "None", mmuiEvent: "RvpOpen:" + e.pkg + "/" + e.id },
  text1Id: null, text1: e.label, disabled: false, itemStyle: "style01", hasCaret: e.section === "applications" }; }
function key(code, phase) {   // fire a window capture keydown/keyup; report what was swallowed
  var ev = { keyCode: code, pd: 0, sp: 0, sip: 0, preventDefault: function () { this.pd++; }, stopPropagation: function () { this.sp++; }, stopImmediatePropagation: function () { this.sip++; } };
  wl[phase === "up" ? "keyup" : "keydown"](ev);
  ev.swallowed = ev.pd > 0 && ev.sp > 0 && ev.sip > 0;
  return ev;
}
function openApp(entry, app) {   // select the row, run main (optionally registering), fire onload
  var key = entry.pkg + "/" + entry.id;
  fw.sendEventToMmui("system", "RvpOpen:" + key);
  var s = scripts()[scripts().length - 1];
  assert.strictEqual(s.src, entry.base + entry.main);
  if (app) window.RevisedHMI.register(key, app);
  s.onload();
}

// registry path constant
load(); assert.strictEqual(regScript().src, "/data_persist/cmu-re/pkg/.state/registry.js");
assert.strictEqual(window.RevisedHMI.apiVersion, 2);

// rows_by_section
load(); reg([STORE, P2]);   // applications entry is the store itself: a registry without it gets the fallback row added
var a = rows("_buildApplicationsDataList", "Applications");
assert.strictEqual(a.items.length, 2); assert.deepStrictEqual(a.items[1], rowOf(STORE)); assert.strictEqual(a.itemCount, 2);
a = rows("_buildApplicationsDataList", "Entertainment"); assert.strictEqual(a.items.length, 1);
var e = rows("_buildEntertainmentDataList", "Entertainment");
assert.strictEqual(e.items.length, 2); assert.deepStrictEqual(e.items[1], rowOf(P2)); assert.strictEqual(e.itemCount, 2);
assert.strictEqual(rows("_buildEntertainmentDataList", "Applications").items.length, 1);
assert.strictEqual(rows("_buildApplicationsDataList", "VehicleStatusMonitor").items.length, 1);
assert.strictEqual(rows("_buildEntertainmentDataList", "VehicleStatusMonitor").items.length, 1);

// fallback_store_row
function storeRows() { return rows("_buildApplicationsDataList", "Applications").items.filter(function (r) { return r.appData && r.appData.mmuiEvent === "RvpOpen:cmu-re-store/store"; }); }
load(); regScript().onerror();   // pkg/.state missing -> the v1 location is tried next
assert.strictEqual(scripts()[1].src, "/data_persist/cmu-re/ui/registry.js");
scripts()[1].onerror(); assert.strictEqual(storeRows().length, 1);
assert.deepStrictEqual(storeRows()[0], rowOf(STORE));
load(); regScript().onerror(); scripts()[1].onload(); assert.strictEqual(storeRows().length, 1);
load(); regScript().onload(); assert.strictEqual(storeRows().length, 1);
load(); reg([P1]); assert.strictEqual(storeRows().length, 1);
load(); reg([STORE, P1]); assert.strictEqual(storeRows().length, 1);

// select_opens_lazy
load(); reg([P1]);
var opened = [], appObj = { open: function (c) { opened.push(c); } };
fw.sendEventToMmui("system", "other:evt", 3);
assert.deepStrictEqual(calls, [["system", "other:evt", 3]]);
calls.length = 0;
fw.sendEventToMmui("system", "RvpOpen:p1/dash");
assert.strictEqual(calls.length, 0); assert.strictEqual(scripts().length, 2);
var s = scripts()[1]; assert.strictEqual(s.src, "/p1/ui/m.js");
window.RevisedHMI.register("p1/dash", appObj); s.onload();
assert.strictEqual(opened.length, 1);
var ov = find(body, "rvp-overlay"); assert(ov);
assert(inside(opened[0].root, ov)); assert.strictEqual(opened[0].assets, "/p1/ui/");
assert.strictEqual(find(body, "rvp-inj-title").textContent, "Dash");
opened[0].setTitle("X"); assert.strictEqual(find(body, "rvp-inj-title").textContent, "X");
assert(find(body, "rvp-sdk-back"));

// header_clock: the HMI's local time in the HMI's format; empty while the HMI has no time
[["24hrs", "09:05"], ["12hrs", "9:05"], ["24hrs", "", 0]].forEach(function (c) {
  load(); reg([P1]);
  fw.common.getCurrentTime = function () { return c[2] === 0 ? 0 : new Date(2026, 11, 18, 9, 5).getTime(); };
  fw.localize = { getTimeFormat: function () { return c[0]; } };
  openApp(P1, { open: function () {}, close: function () {} });
  assert.strictEqual(find(body, "rvp-inj-title").parentNode.children[2].textContent, c[1]);
});

// main_without_register
load(); reg([P1]); var n0 = logs.length;
openApp(P1, null);
assert.strictEqual(find(body, "rvp-overlay"), null); assert.strictEqual(logs.length - n0, 1);
assert.strictEqual(rows("_buildApplicationsDataList", "Applications").items.length, 3);

// context_change_closes
load(); reg([P1]); var closed = 0;
openApp(P1, { open: function () {}, close: function () { closed++; } });
calls.length = 0;
fw._contextChange({ ctxtId: "Idle", uiaId: "system" });
assert(find(body, "rvp-overlay")); assert.strictEqual(closed, 0);
fw._contextChange({ ctxtId: "Home", uiaId: "system" });
assert.strictEqual(find(body, "rvp-overlay"), null); assert.strictEqual(closed, 1);
assert.deepStrictEqual(calls.slice(-1), [["ctx", "Home"]]);

// one_overlay
load(); reg([P1, P2]); var order = [];
window.RevisedHMI.register("p1/dash", { open: function () { order.push("o1"); }, close: function () { order.push("c1"); } });
window.RevisedHMI.register("p2/ent", { open: function () { order.push("o2"); }, close: function () { order.push("c2"); } });
window.RevisedHMI.open("p1/dash"); window.RevisedHMI.open("p2/ent");
assert.deepStrictEqual(order, ["o1", "c1", "o2"]);
assert.strictEqual(body.children.length, 1);

// header_slot
load(); reg([P1]); var ctxs = [];
window.RevisedHMI.register("p1/dash", { open: function (c) { ctxs.push(c); c.headerSlot.appendChild(new Node("b")); } });
window.RevisedHMI.open("p1/dash");
var hdr = find(body, "rvp-inj-title").parentNode, slot = ctxs[0].headerSlot;
assert.strictEqual(slot.parentNode, hdr);
var after = hdr.children[hdr.children.indexOf(slot) + 1];
assert(after && after !== find(body, "rvp-sdk-back") && after !== find(body, "rvp-inj-title"), "clock follows slot");
assert.strictEqual(slot.children.length, 1);
fw._contextChange({ ctxtId: "Home" }); assert.strictEqual(slot.children.length, 0);
window.RevisedHMI.open("p1/dash");
assert.notStrictEqual(ctxs[1].headerSlot, slot); assert.strictEqual(ctxs[1].headerSlot.children.length, 1);

// scroll_to_batched_clamped
load(); reg([P1]); var sc;
window.RevisedHMI.register("p1/dash", { open: function (c) { sc = c; } });
window.RevisedHMI.open("p1/dash");
var port = sc.root.parentNode; port.scrollHeight = 1000; port.clientHeight = 400;
frames.length = 0;
sc.scrollTo(50); sc.scrollTo(120);
assert.strictEqual(port.scrollTop, 0); assert.strictEqual(frames.length, 1);
frames.shift()(); assert.strictEqual(port.scrollTop, 120);
sc.scrollTo(-5); frames.shift()(); assert.strictEqual(port.scrollTop, 0);
sc.scrollTo(99999); frames.shift()(); assert.strictEqual(port.scrollTop, 600);
// drag without hooks shares the one pending apply
sc.scrollTo(100); port.ev.mousedown({ clientY: 300, type: "mousedown" }); port.ev.mousemove({ clientY: 250 });
assert.strictEqual(frames.length, 1); frames.shift()(); assert.strictEqual(port.scrollTop, 150);
find(body, "rvp-overlay").ev.mouseup({});

// one_scroll_owner: whatever open() returns, the SDK drag scrolls the port itself (no app hooks)
load(); reg([P1]); var hk = [], sh;
window.RevisedHMI.register("p1/dash", { open: function (c) { sh = c; return { dragStart: function (y) { hk.push("s" + y); }, dragTo: function (y) { hk.push("t" + y); }, dragStop: function () { hk.push("e"); } }; } });
window.RevisedHMI.open("p1/dash"); port = sh.root.parentNode; frames.length = 0;
port.ev.mousedown({ clientY: 300, type: "mousedown" }); port.ev.mousemove({ clientY: 250 });
assert.strictEqual(sh.root.className.indexOf("rvp-dragging") >= 0, true, "content flagged while dragging");
assert.strictEqual(frames.length, 1); frames.shift()(); assert.strictEqual(port.scrollTop, 50);
assert.deepStrictEqual(hk, [], "app drag hooks are never called");
// drag_end_on_overlay: the release lands outside the scrollport (finger slid onto the header)
assert.strictEqual(port.ev.mouseup, undefined, "release not bound on the scrollport only");
var ovl = find(body, "rvp-overlay"); ovl.ev.mouseup({});
assert.strictEqual(sh.root.className.indexOf("rvp-dragging"), -1, "drag ended");
port.ev.mousemove({ clientY: 100 }); assert.strictEqual(frames.length, 0, "no scroll after the release");
port.ev.touchstart({ touches: [{ clientY: 300 }], type: "touchstart" }); ovl.ev.touchend({});
port.ev.touchmove({ touches: [{ clientY: 100 }] }); assert.strictEqual(frames.length, 0, "touchend on the overlay ends the drag");
sh.scrollTo(70); frames.shift()(); assert.strictEqual(port.scrollTop, 70);

// key_listeners_everywhere
load(); reg([P1]); var kl = [];
window.RevisedHMI.on("key", function (k) { kl.push(k); });
var ke = key(77, "down"); key(77, "up");
assert.deepStrictEqual(kl, [{ key: 77, phase: "down" }, { key: 77, phase: "up" }]);
assert.strictEqual(ke.pd + ke.sp + ke.sip, 0);

// unconsumed_knob_key_swallowed / consumed_back_keeps_overlay
load(); reg([P1]); var kf, seen = [], kl2 = [];
window.RevisedHMI.on("key", function (k) { kl2.push(k.key); });
window.RevisedHMI.register("p1/dash", { open: function (c) { c.onKey(function (k) { seen.push(k); return kf(k); }); } });
window.RevisedHMI.open("p1/dash"); kf = function () { return false; };
"77 78 13 37 38 39 40".split(" ").forEach(function (c) { assert(key(+c, "down").swallowed, "knob down " + c); assert(key(+c, "up").swallowed, "knob up " + c); });
assert(!key(65, "down").swallowed); assert(!key(65, "up").swallowed);
assert(!key(77, "up").swallowed, "up without swallowed down passes");
assert.deepStrictEqual(seen[0], { key: 77, phase: "down" });
seen.length = 0; kl2.length = 0;
assert(key(77, "down").swallowed); assert(find(body, "rvp-overlay")); key(77, "up");
assert.deepStrictEqual(kl2, [77, 77]); assert.deepStrictEqual(seen, [{ key: 77, phase: "down" }, { key: 77, phase: "up" }]);
assert(key(8, "down").swallowed); assert.strictEqual(find(body, "rvp-overlay"), null);
assert(key(8, "up").swallowed, "back up swallowed after close"); assert(!key(8, "up").swallowed, "held cleared");
assert(!key(77, "down").swallowed, "no overlay: nothing swallowed");
// keyup_leak_back_and_enter
assert(!key(13, "up").swallowed, "enter up, no overlay, passes");
window.RevisedHMI.open("p1/dash"); kf = function (k) { return k.key === 8; };
assert(key(8, "down").swallowed); assert(find(body, "rvp-overlay"));
fw._contextChange({ ctxtId: "Home" });

// throwing_onKey_disabled
load(); reg([P1]); var tk = 0;
window.RevisedHMI.register("p1/dash", { open: function (c) { c.onKey(function () { tk++; throw new Error("k"); }); } });
window.RevisedHMI.open("p1/dash");
assert(key(13, "down").swallowed, "knob swallowed despite throw"); assert.strictEqual(find(body, "rvp-overlay"), null);
assert(key(13, "up").swallowed); assert.strictEqual(tk, 1);
window.RevisedHMI.open("p1/dash"); assert.strictEqual(find(body, "rvp-overlay"), null); assert.strictEqual(tk, 1);

// header_back_routes_through_onKey
load(); reg([P1]); var hb, hseen = [];
window.RevisedHMI.register("p1/dash", { open: function (c) { c.onKey(function (k) { hseen.push(k); return hb; }); } });
window.RevisedHMI.open("p1/dash"); hb = true; find(body, "rvp-sdk-back").onclick();
assert.deepStrictEqual(hseen, [{ key: 8, phase: "down" }]); assert(find(body, "rvp-overlay"));
hb = false; find(body, "rvp-sdk-back").onclick();
assert.strictEqual(hseen.length, 2); assert.strictEqual(find(body, "rvp-overlay"), null);

// screen_listener
load(); reg([P1]); var scr = [];
window.RevisedHMI.on("screen", function (s) { scr.push(s); });
fw._contextChange({ ctxtId: "Idle", uiaId: "system"}); assert.strictEqual(scr.length, 0);
fw._contextChange({ ctxtId: "Home", uiaId: "system" });
assert.deepStrictEqual(scr, [{ uiaId: "system", ctxtId: "Home" }]);

// throwing_open_cleans_up
load(); reg([P1]); var ck = 0;
window.RevisedHMI.register("p1/dash", { open: function () { ck++; throw new Error("boom"); } });
var n1 = logs.length; window.RevisedHMI.open("p1/dash");
assert.strictEqual(find(body, "rvp-overlay"), null); assert.strictEqual(logs.length - n1, 1);
assert(/^\[rvp-sdk p1\/dash\]/.test(logs[logs.length - 1]), logs[logs.length - 1]);
assert(!key(77, "down").swallowed);
n1 = logs.length; window.RevisedHMI.open("p1/dash");
assert.strictEqual(ck, 1); assert.strictEqual(find(body, "rvp-overlay"), null);
assert(/disabled/.test(logs.slice(n1).join("|")));

// throwing_listener_disabled
load(); reg([P1]); var bad = 0, good = 0;
window.RevisedHMI.on("key", function () { bad++; throw new Error("x"); });
window.RevisedHMI.on("key", function () { good++; });
key(77, "down"); key(77, "down");
assert.strictEqual(bad, 1); assert.strictEqual(good, 2);

// listen_loaded_at_ready: registry first, framework late -> the listen main loads at "ready"
load(true); var L = { pkg: "p3", id: "bg", section: "applications", label: "Bg", base: "/p3/ui/", main: "b.js", listen: true }, rd = 0, seenScripts = -1;
window.RevisedHMI.on("ready", function () { rd++; seenScripts = scripts().length; });
window.RevisedHMI_registry({ apiVersion: 1, entries: [L, P1] });
regScript().onload();
assert.strictEqual(scripts().length, 1, "registry loaded, framework not ready: no listen main yet"); assert.strictEqual(rd, 0);
window.framework = fw; intervals.forEach(function (f) { f(); });
assert.strictEqual(scripts().length, 2); assert.strictEqual(scripts()[1].src, "/p3/ui/b.js");
assert.strictEqual(rd, 1); assert.strictEqual(seenScripts, 2, "main loaded before ready fires");
regScript().onload(); assert.strictEqual(rd, 1); assert.strictEqual(scripts().length, 2, "loaded once");

// key_event_copies: a listener cannot change what the next listener or the app sees
load(); reg([P1]); var ks = [], ka = [];
window.RevisedHMI.on("key", function (k) { k.key = 99; k.phase = "x"; });
window.RevisedHMI.on("key", function (k) { ks.push(k.key + k.phase); k.key = 98; });
window.RevisedHMI.register("p1/dash", { open: function (c) { c.onKey(function (k) { ka.push(k.key + k.phase); return true; }); } });
window.RevisedHMI.open("p1/dash"); key(77, "down");
assert.deepStrictEqual(ks, ["77down"]); assert.deepStrictEqual(ka, ["77down"]);

// held_cleared_on_close_and_blur: a swallowed down whose up never came must not eat a later stock up
load(); reg([P1]);
window.RevisedHMI.register("p1/dash", { open: function (c) { c.onKey(function () { return true; }); } });
window.RevisedHMI.open("p1/dash");
assert(key(13, "down").swallowed); fw._contextChange({ ctxtId: "Home" });
assert(!key(13, "up").swallowed, "overlay closed by the HMI: held cleared");
window.RevisedHMI.open("p1/dash");
assert(key(77, "down").swallowed); wl.blur();
assert(!key(77, "up").swallowed, "window blur: held cleared");
fw._contextChange({ ctxtId: "Home" });

// log_tags_caller
load(); reg([P1]); var nl = logs.length;
window.RevisedHMI.log("a"); window.RevisedHMI.log("b", "p9/x");
window.RevisedHMI.register("p1/dash", { open: function () {} }); window.RevisedHMI.open("p1/dash");
window.RevisedHMI.log("c");
var lg = logs.slice(nl).filter(function (l) { return / [abc]$/.test(l); });
assert.deepStrictEqual(lg, ["[rvp-sdk] a", "[rvp-sdk p9/x] b", "[rvp-sdk p1/dash] c"]);

// service: start/state/on, live claims re-sent on catalog
load(); reg([P1]); var sent = [], fr = [];
window.__rvpDaemon = { send: function (e) { sent.push(e); }, onFrame: function (f) { fr.push(f); return function () {}; } };
window.RevisedHMI.register("p1/dash", { open: function () {} }); window.RevisedHMI.open("p1/dash");
var sv = window.RevisedHMI.service("cam"), sv2 = window.RevisedHMI.service("aux"), sts = [];
sv.on("state", function (st) { sts.push(st); });
// service.start sends control service with pkg from key
sv.start(); assert.deepStrictEqual(sent, [{ control: "service", action: "start", value: { pkg: "p1", name: "cam" } }]);
assert.strictEqual(sv.state(), "unknown");
// state updates from t:service frame
fr[0]({ t: "service", name: "cam", state: "running" }); fr[0]({ t: "service", name: "other", state: "stopped" });
assert.strictEqual(sv.state(), "running"); assert.deepStrictEqual(sts, [{ state: "running" }]);
// an error frame has no state: listener gets only the error, last known state stays
fr[0]({ t: "service", name: "cam", error: "boom" });
assert.deepStrictEqual(sts[1], { error: "boom" }); assert.strictEqual(sv.state(), "running");
// on() returns an unsubscribe: no more calls after it
var n2 = 0, off2 = sv.on("state", function () { n2++; }); fr[0]({ t: "service", name: "cam", state: "stopped" });
off2(); fr[0]({ t: "service", name: "cam", state: "running" }); assert.strictEqual(n2, 1); sts.length = 2;
// catalog frame re-sends only live claims
sv2.start(); sv2.stop(); sent.length = 0; fr[0]({ t: "catalog" });
assert.deepStrictEqual(sent, [{ control: "service", action: "start", value: { pkg: "p1", name: "cam" } }]);
// stop removes the claim from the re-send set
sv.stop(); assert.strictEqual(sent[1].action, "stop"); sent.length = 0; fr[0]({ t: "catalog" }); assert.strictEqual(sent.length, 0);
// service without an open app or key logs a warning
fw._contextChange({ ctxtId: "Home" }); nl = logs.length; window.RevisedHMI.service("x");
assert(logs.slice(nl).some(function (l) { return /service\("x"\): no app open/.test(l); }), "pkg-less service warns");
delete window.__rvpDaemon;

// store_ui_report: the store page tells the daemon once per page life whether it loaded (OTA trial)
function storeRun(app, failLoad) {
  load(); reg([STORE]); var out = [];
  window.__rvpDaemon = { send: function (e) { out.push(e); }, onFrame: function () { return function () {}; } };
  fw.sendEventToMmui("system", "RvpOpen:cmu-re-store/store");
  var s = scripts()[scripts().length - 1];
  if (app) window.RevisedHMI.register("cmu-re-store/store", app);
  if (failLoad) s.onerror(); else s.onload();
  delete window.__rvpDaemon;
  return out;
}
assert.deepStrictEqual(storeRun({ open: function () {} }), [{ control: "store", action: "ui-ok" }]);
assert.deepStrictEqual(storeRun(null), [{ control: "store", action: "ui-bad", value: { error: "main loaded but did not call RevisedHMI.register" } }]);
assert.deepStrictEqual(storeRun(null, true), [{ control: "store", action: "ui-bad", value: { error: "FAILED to load /data_persist/cmu-re/pkg/cmu-re-store/ui/controls.js" } }]);
// a second open in the same page life sends nothing; other apps never report
load(); reg([STORE, P1]); var o2 = [];
window.__rvpDaemon = { send: function (e) { o2.push(e); }, onFrame: function () { return function () {}; } };
openApp(STORE, { open: function () {} }); fw._contextChange({ ctxtId: "Home" });
window.RevisedHMI.open("cmu-re-store/store"); openApp(P1, { open: function () {} });
assert.deepStrictEqual(o2, [{ control: "store", action: "ui-ok" }]);
delete window.__rvpDaemon;

// chrome_statusbar: transparent overlay under the stock status bar
var NAV = { pkg: "nv", id: "navi", section: "applications", label: "Navigation", base: "/nv/ui/", main: "n.js", listen: false, chrome: "statusbar" };
load(); reg([NAV]); var nctx = null, nclosed = 0;
var origSbn = sb.setSbnDisplayed, origSel = sb._homeBtnSelected;
openApp(NAV, { open: function (c) { nctx = c; }, close: function () { nclosed++; } });
ov = find(body, "rvp-overlay"); assert(ov, "statusbar overlay");
assert.strictEqual(ov.style.zIndex, "9"); assert.strictEqual(ov.style.background, "transparent");
assert.strictEqual(find(body, "rvp-inj-title"), null, "no own header"); assert.strictEqual(find(body, "rvp-sdk-back"), null);
assert(inside(nctx.root, ov)); assert.strictEqual(nctx.root.style.top, "64px"); assert.strictEqual(nctx.headerSlot, null);
var cs = find(head, "rvp-chrome-sb"); assert(cs, "hide style added");
assert(cs.textContent.indexOf("div[class*=Tmplt]") >= 0 && cs.textContent.indexOf("CommonBgImg") >= 0);
assert.deepStrictEqual(sb.log[0], ["home", true]); assert.strictEqual(sb.divElt.style.background, "transparent");
nctx.setTitle("Nav"); assert.deepStrictEqual(sb.log[sb.log.length - 1], ["name", "Nav"]);
sb.setSbnDisplayed(true); assert.strictEqual(sb.divElt.style.background, "", "SBN: stock grey bar");
assert.deepStrictEqual(sb.log[sb.log.length - 1], ["sbn", true], "original still called");
sb.setSbnDisplayed(false); assert.strictEqual(sb.divElt.style.background, "transparent");
fw._contextChange({ ctxtId: "Home", uiaId: "system" });
assert.strictEqual(nclosed, 1); assert.strictEqual(find(head, "rvp-chrome-sb"), null, "style removed");
assert.strictEqual(sb.setSbnDisplayed, origSbn); assert.strictEqual(sb._homeBtnSelected, origSel);
assert.strictEqual(sb.divElt.style.background, ""); assert.strictEqual(sb.homeBtn.divElt.style.display, "none", "Home button as before");
// the Home button closes the app, then does its stock job
load(); reg([NAV]); nclosed = 0;
openApp(NAV, { open: function () {}, close: function () { nclosed++; } });
sb._homeBtnSelected(); assert.strictEqual(nclosed, 1); assert.deepStrictEqual(sb.log[sb.log.length - 1], ["homeSel"]);
assert.strictEqual(find(body, "rvp-overlay"), null);
// the title an app has set goes with the app; one the system has set meanwhile stays
function nameNow() { return [sb._appNameDiv.textContent, sb._appNameDiv.style.backgroundImage]; }
function titled(stock, run) {   // the name after an app that ran over a screen called stock
  load(); reg([NAV]); sb.setAppName(stock);
  openApp(NAV, { open: function (c) { nctx = c; } }); run(nctx); nctx.close();
  assert.strictEqual(find(body, "rvp-overlay"), null);
  return nameNow();
}
assert.deepStrictEqual(titled("Applications", function (c) { c.setTitle("Nav"); c.setTitle("Route"); }), ["Applications", "none"]);
assert.deepStrictEqual(titled(null, function (c) { c.setTitle("Nav"); }), ["", "none"], "Home has no name");
assert.deepStrictEqual(titled("a.png", function (c) { c.setTitle("Nav"); }), ["", "url(a.png)"], "a stock name that is a picture");
assert.deepStrictEqual(titled("Applications", function (c) { c.setTitle("b.png"); }), ["Applications", "none"], "an app title that is a picture");
assert.deepStrictEqual(titled("Applications", function (c) { c.setTitle("Nav"); sb.setAppName("Radio"); }), ["Radio", "none"]);
assert.deepStrictEqual(titled("Applications", function (c) { c.setTitle("Nav"); sb.setAppName("Radio"); c.setTitle("Route"); }), ["Radio", "none"]);
assert.deepStrictEqual(titled("Applications", function () { sb.setAppName("Radio"); }), ["Radio", "none"], "no title set by the app");
// no stock status bar: the app still opens
load(); reg([NAV]); delete fw.common; nctx = null;
openApp(NAV, { open: function (c) { nctx = c; } }); assert(nctx); nctx.setTitle("x");
// plain entries unchanged
load(); reg([P1]); openApp(P1, { open: function () {} });
assert.strictEqual(find(body, "rvp-overlay").style.zIndex, "99999"); assert(find(body, "rvp-inj-title")); assert.strictEqual(sb.log.length, 0);

// takeover_navigation: Home -> Navigation opens the takeover entry instead of the stock app
var NAVT = { pkg: "nv", id: "navi", section: "applications", label: "Navigation", base: "/nv/ui/", main: "n.js", listen: false, takeover: "navigation" };
load(); reg([P1, NAVT]); calls.length = 0;
fw.sendEventToMmui("system", "SelectNavigation");
assert.strictEqual(calls.length, 0, "MMUI not called");
assert.strictEqual(scripts()[scripts().length - 1].src, "/nv/ui/n.js", "takeover entry loading");
load(); reg([P1]); calls.length = 0;
fw.sendEventToMmui("system", "SelectNavigation");
assert.deepStrictEqual(calls, [["system", "SelectNavigation"]], "no takeover: stock");
load(); reg([NAVT]); calls.length = 0;
fw.sendEventToMmui("system", "SelectEntertainment"); fw.sendEventToMmui("common", "SelectNavigation");
assert.deepStrictEqual(calls, [["system", "SelectEntertainment"], ["common", "SelectNavigation"]], "others reach MMUI");
// nav_key_compass: the NAV key opens the stock emnavi app in Compass. With a navigation takeover
// that context is an empty template whose ready callback opens the takeover; emnavi's own changes
// keep it, another app's screen closes it. stockCompass(true) and no takeover give the stock compass.
function emnaviFake() {
  var a = { ready: 0, sbn: [], _currentContextTemplate: {},
    _populateCompass: function () { return this._currentContextTemplate.compassCtrl.x; } };
  a._contextTable = { Compass: { sbNameId: "Compass", template: "CompassTmplt", readyFunction: function () { a.ready++; } } };
  a._messageTable = { TimedSbn_SDCardStatus: function (m) { a.sbn.push(m.params.payload.status); } };
  return a;
}
function sdMsg(st) { return { msgId: "TimedSbn_SDCardStatus", params: { payload: { status: st } } }; }
load(); reg([P1, NAVT]); calls.length = 0; fw._focusStack = [{ id: "system" }];
fw._initApp("emnavi"); var emn = fw._appInstances.emnavi, cps = emn._contextTable.Compass;
assert.strictEqual(cps.template, "NoCtrlTmplt", "compass captured");
fw._contextChange({ ctxtId: "Compass", uiaId: "emnavi" });
assert.deepStrictEqual(calls, [["ctx", "Compass"]], "emnavi context still runs");
assert(!scripts().some(function (x) { return x.src === "/nv/ui/n.js"; }), "opens on ready, not on change");
cps.readyFunction();
var navS = scripts()[scripts().length - 1]; assert.strictEqual(navS.src, "/nv/ui/n.js", "takeover opens on the captured compass");
window.RevisedHMI.register("nv/navi", { open: function () {} }); navS.onload();
assert(find(body, "rvp-overlay"), "overlay open");
assert.strictEqual(emn.ready, 0, "stock compass ready not run");
assert.strictEqual(emn._populateCompass(), undefined, "GPS refresh skipped without the compass control");
fw._focusStackChange([{ id: "emnavi" }, { id: "system" }]);
fw._contextChange({ ctxtId: "Compass", uiaId: "emnavi" }); emn._contextTable.Compass.readyFunction();
assert(find(body, "rvp-overlay"), "emnavi changes keep it");
assert.strictEqual(scripts().filter(function (x) { return x.src === "/nv/ui/n.js"; }).length, 1, "not reopened");
fw._focusStackChange([{ id: "fmradio" }, { id: "emnavi" }]);
assert.strictEqual(find(body, "rvp-overlay"), null, "another app closes it");
// NAV key with another entry's overlay open (the Store): the takeover replaces it
openApp(P1, { open: function () {} });
var p1Ov = find(body, "rvp-overlay"); assert(p1Ov, "other overlay open");
emn._contextTable.Compass.readyFunction();
assert(find(body, "rvp-overlay") && find(body, "rvp-overlay") !== p1Ov, "takeover replaced the other overlay");
fw._focusStackChange([{ id: "fmradio" }, { id: "emnavi" }]);
window.RevisedHMI.stockCompass(true);
assert.strictEqual(emn._contextTable.Compass.template, "CompassTmplt", "stockCompass lets the compass through");
emn._contextTable.Compass.readyFunction(); assert.strictEqual(emn.ready, 1);
window.RevisedHMI.stockCompass(false);
assert.strictEqual(emn._contextTable.Compass.template, "NoCtrlTmplt");
load(); reg([P1]); fw._initApp("emnavi");
assert.strictEqual(fw._appInstances.emnavi._contextTable.Compass.template, "CompassTmplt", "no takeover: stock compass");
// an emnavi created before the SDK is patched at framework ready
load(true); fw._appInstances.emnavi = emnaviFake(); window.framework = fw; intervals.forEach(function (f) { f(); }); reg([NAVT]);
assert.strictEqual(fw._appInstances.emnavi._contextTable.Compass.template, "NoCtrlTmplt", "existing instance patched");
// sd_invalid_notice: dropped with a navigation takeover, shown without one; other statuses pass
load(); reg([NAVT]); fw._initApp("emnavi"); emn = fw._appInstances.emnavi;
emn._messageTable.TimedSbn_SDCardStatus(sdMsg("Invalid")); emn._messageTable.TimedSbn_SDCardStatus(sdMsg("Inserted"));
assert.deepStrictEqual(emn.sbn, ["Inserted"], "invalid card notice dropped");
load(); reg([P1]); fw._initApp("emnavi"); emn = fw._appInstances.emnavi;
emn._messageTable.TimedSbn_SDCardStatus(sdMsg("Invalid"));
assert.deepStrictEqual(emn.sbn, ["Invalid"], "no takeover: notice shown");

// focus_returned_after_steal: a stock back button tapped in the overlay stole the knob focus;
// closing the overlay hands it back to the screen. Without a steal the screen is left alone.
function focusFakes() {
  var ev = [], lb = { btnInstance: { hasFocus: false }, handleControllerEvent: function (e) { ev.push("lb:" + e); if (e === "lostFocus") this.btnInstance.hasFocus = false; } };
  fw.common.leftBtn = lb;
  fw.common._cachedTemplate = { handleControllerEvent: function (e) { ev.push("t:" + e); } };
  fw.common.stealFocus = function () { ev.push("steal"); fw.common._cachedTemplate.handleControllerEvent("lostFocus"); lb.btnInstance.hasFocus = true; };
  return ev;
}
load(); reg([P1]); var fev = focusFakes(), stockSteal = fw.common.stealFocus;
openApp(P1, { open: function () {} });
fw.common.stealFocus();
fw._contextChange({ ctxtId: "Home", uiaId: "system" });
assert.deepStrictEqual(fev, ["steal", "t:lostFocus", "lb:lostFocus", "t:acceptFocusInit"]);
assert.strictEqual(fw.common.stealFocus, stockSteal, "stealFocus restored");
load(); reg([P1]); fev = focusFakes();
openApp(P1, { open: function () {} });
fw._contextChange({ ctxtId: "Home", uiaId: "system" });
assert.deepStrictEqual(fev, [], "no steal: no focus events");

// background_context_keeps_overlay: an app off the focus stack changes context (contacts after a
// phone import) without a screen change; the focused app's context or a new top does change it
load(); reg([P1]); var bg = 0; fw._focusStack = [{ id: "system" }];
openApp(P1, { open: function () {}, close: function () { bg++; } });
fw._contextChange({ ctxtId: "Contacts", uiaId: "contacts" });
fw._focusStackChange([{ id: "system" }, { id: "fmradio" }]);
assert(find(body, "rvp-overlay")); assert.strictEqual(bg, 0);
fw._contextChange({ ctxtId: "DisplayTab", uiaId: "syssettings" });
assert(find(body, "rvp-overlay"));
fw._focusStackChange([{ id: "syssettings" }, { id: "system" }]);
assert.strictEqual(find(body, "rvp-overlay"), null); assert.strictEqual(bg, 1);
openApp(P1, { open: function () {}, close: function () { bg++; } });
fw._contextChange({ ctxtId: "SoundTab", uiaId: "syssettings" });
assert.strictEqual(find(body, "rvp-overlay"), null); assert.strictEqual(bg, 2);

// reverse_camera_reopens: backupparking closes the open app and, once the screen under it is back,
// the app opens again; another screen first, or an app opened meanwhile, drops the reopen
function flush() { var f = frames; frames = []; f.forEach(function (x) { x(); }); }
load(); reg([P1, NAVT]); var opens = 0, P1APP = { open: function () { opens++; } };
fw._focusStack = [{ id: "system" }]; fw._contextChange({ ctxtId: "Applications", uiaId: "system" });
openApp(P1, P1APP); assert.strictEqual(opens, 1);
fw._focusStackChange([{ id: "backupparking" }, { id: "system" }]);
assert.strictEqual(find(body, "rvp-overlay"), null, "the camera closes it");
fw._contextChange({ ctxtId: "TVMCameraDisplay", uiaId: "backupparking" }); flush();
assert.strictEqual(opens, 1, "not while the camera is up");
fw._focusStackChange([{ id: "system" }, { id: "backupparking" }]);
fw._contextChange({ ctxtId: "Applications", uiaId: "system" });
assert.strictEqual(opens, 1, "debounced"); flush();
assert.strictEqual(opens, 2, "reopened"); assert(find(body, "rvp-overlay"));
// camera, then another screen: stays closed
fw._focusStackChange([{ id: "backupparking" }, { id: "system" }]);
fw._focusStackChange([{ id: "fmradio" }, { id: "backupparking" }]); flush();
assert.strictEqual(opens, 2); assert.strictEqual(find(body, "rvp-overlay"), null);
fw._focusStackChange([{ id: "system" }, { id: "fmradio" }]); flush();
assert.strictEqual(opens, 2, "an old screen later does not reopen it");
// the takeover reopens by itself on the compass; that open clears the pending reopen
fw._initApp("emnavi"); var em2 = fw._appInstances.emnavi;
fw._focusStackChange([{ id: "emnavi" }, { id: "system" }]); em2._contextTable.Compass.readyFunction();
var nvS = scripts()[scripts().length - 1]; window.RevisedHMI.register("nv/navi", { open: function () {} }); nvS.onload();
fw._focusStackChange([{ id: "backupparking" }, { id: "emnavi" }]);
fw._focusStackChange([{ id: "emnavi" }, { id: "backupparking" }]); em2._contextTable.Compass.readyFunction();
assert(find(body, "rvp-overlay"), "takeover back");
fw._focusStackChange([{ id: "system" }, { id: "emnavi" }]); flush();
assert.strictEqual(find(body, "rvp-overlay"), null, "Home later: nothing reopens");

console.log("check-sdk ok");
