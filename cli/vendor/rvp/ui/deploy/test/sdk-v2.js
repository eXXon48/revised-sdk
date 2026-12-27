// headless check for the Home API v2 of deploy/sdk.js (widgets, layouts, palette, data topics,
// host interface). Not deployed.
// run: node ui/deploy/test/sdk-v2.js   [path/to/sdk.js]
var assert = require("assert"), path = require("path"), fs = require("fs"), vm = require("vm");
var SRC = path.resolve(process.argv[2] || path.join(__dirname, "..", "sdk.js"));
var code = fs.readFileSync(SRC, "utf8");

function Node(tag) { this.tagName = tag; this.children = []; this.parentNode = null; this.style = {}; this.textContent = ""; this.id = ""; this.ev = {}; }
Node.prototype.appendChild = function (c) { c.parentNode = this; this.children.push(c); return c; };
Node.prototype.removeChild = function (c) { this.children.splice(this.children.indexOf(c), 1); c.parentNode = null; };
Node.prototype.addEventListener = function (t, f) { this.ev[t] = f; };
Object.defineProperty(Node.prototype, "innerHTML", { set: function () { this.children = []; }, get: function () { return ""; } });

var logs, head, R;
function load() {
  logs = []; head = new Node("head");
  global.window = { log: { info: function (m) { logs.push(m); } }, requestAnimationFrame: function () {}, addEventListener: function () {} };
  global.document = { body: new Node("body"), head: head, createElement: function (t) { return new Node(t); }, getElementById: function () { return null; } };
  global.setInterval = function (f) { try { f(); } catch (e) {} return 1; };   // waitFor polls once at once
  global.clearInterval = function () {};
  global.setTimeout = function () { return 1; };
  window.framework = { sendEventToMmui: function () {}, getAppInstance: function () { return null; }, _contextChange: function () {} };
  vm.runInThisContext(code, { filename: SRC });
  R = window.RevisedHMI;
}
function scripts() { return head.children.filter(function (c) { return c.tagName === "script"; }).map(function (s) { return s.src; }); }
function k(w) { return w.key; }

var APP_A = { pkg: "a", id: "app", section: "applications", label: "A", base: "/a/ui/", main: "app.js", listen: false };
var BG_B = { pkg: "b", id: "bg", section: "none", label: "B", base: "/b/ui/", main: "home.js", listen: true };
var REG = { apiVersion: 2, entries: [APP_A, BG_B],
  home: [{ pkg: "a", id: "one", title: "One", coin: "entertainment", sizes: ["tall", "line"], base: "/a/ui/", main: "home.js" },
    { pkg: "a", id: "aux", title: "Aux", sizes: ["small"], base: "/a/ui/", main: "home.js" },
    { pkg: "b", id: "two", title: "Two", sizes: ["tall"], base: "/b/ui/", main: "home.js" }],
  layouts: [{ pkg: "l", id: "grid", title: "Grid", base: "/l/ui/", main: "layout.js" }],
  palette: null };
function boot(reg) { load(); window.RevisedHMI_registry(reg); var s = head.children[0]; s.onload(); }

// ---- api version, boot loading -----------------------------------------------
boot(REG);
assert.strictEqual(R.apiVersion, 2);
// registry first, then each distinct main once (b's listen main is the same file as its widget main)
assert.deepStrictEqual(scripts().slice(1).sort(), ["/a/ui/home.js", "/b/ui/home.js", "/l/ui/layout.js"]);

// ---- palette -----------------------------------------------------------------
var RED = { accent: "#E11218", accentDark: "#900B0F", accentLight: "#F03A3F", accentDeep: "#5A070A", focus: "#FF2A30", glow: "#B50E13" };
assert.deepStrictEqual(R.palette(), RED);
R.palette().accent = "#000000"; assert.strictEqual(R.palette().accent, "#E11218");   // a fresh copy each time
var BLUE = { accent: "#1260E1", accentDark: "#0B3A90", accentLight: "#3F7FF0", accentDeep: "#07205A", focus: "#2A70FF", glow: "#0E4BB5" };
boot({ apiVersion: 2, entries: [], home: [], layouts: [], palette: BLUE });
assert.deepStrictEqual(R.palette(), BLUE);
// a v1 registry: no home, layouts or palette
boot({ apiVersion: 1, entries: [APP_A] });
assert.deepStrictEqual(R.palette(), RED); assert.deepStrictEqual(R.host.widgets("tall"), []); assert.strictEqual(R.host.layout(), null);

// ---- widget registration, order, shape, "home" event -------------------------
boot(REG);
var homeEv = 0; R.on("home", function (ev) { assert.deepStrictEqual(ev, {}); homeEv++; });
var rendered = [], impl1 = { render: function (c) { rendered.push(c); } }, impl2 = { render: function () {} };
R.home("b/two", impl2); assert.strictEqual(homeEv, 1);
assert.deepStrictEqual(R.host.widgets("tall").map(k), ["b/two"]);
R.home("a/one", impl1); assert.strictEqual(homeEv, 2);
assert.deepStrictEqual(R.host.widgets("tall").map(k), ["a/one", "b/two"]);   // registry order, not registration order
assert.deepStrictEqual(R.host.widgets("tall")[0], { key: "a/one", title: "One", coin: "entertainment", sizes: ["tall", "line"] });
assert.deepStrictEqual(R.host.widgets("line").map(k), ["a/one"]);
assert.deepStrictEqual(R.host.widgets("small"), []);   // a/aux declared but not registered
var n0 = logs.length; R.home("x/undeclared", impl2);
assert.strictEqual(homeEv, 2); assert.strictEqual(logs.length, n0 + 1);
assert.strictEqual(R.host.mountWidget("x/undeclared", new Node("div"), "tall"), null);

// ---- mountWidget: ctx, availability, lines ----------------------------------
var el = new Node("div"), h = R.host.mountWidget("a/one", el, "tall");
assert(h); assert.strictEqual(rendered.length, 1);
var ctx = rendered[0];
assert.strictEqual(ctx.root, el); assert.strictEqual(ctx.shape, "tall"); assert.strictEqual(ctx.assets, "/a/ui/");
assert.deepStrictEqual(ctx.palette, RED);
assert.strictEqual(h.available(), true);
var avail = []; h.onAvailable(function (v) { avail.push(v); });
ctx.available(false); assert.strictEqual(h.available(), false); assert.deepStrictEqual(avail, [false]);
ctx.available(false); assert.deepStrictEqual(avail, [false]);   // no change, no call
ctx.available(true); assert.deepStrictEqual(avail, [false, true]);
el.appendChild(new Node("span"));
ctx.lines(["Track", "Artist"]);
assert.deepStrictEqual(el.children.map(function (c) { return c.tagName + ":" + c.textContent; }), ["div:Track", "div:Artist"]);
ctx.title("Now playing"); assert.strictEqual(h.title(), "Now playing");
// ctx.service claims under the widget's package
var sent = []; window.__rvpDaemon = { send: function (m) { sent.push(m); }, onFrame: function () {} };
ctx.service("svc").start(); assert.deepStrictEqual(sent[0].value, { pkg: "a", name: "svc" });
delete window.__rvpDaemon;

// show/hide/press reach the impl; press without impl.press opens the package's first entry
var calls = []; impl1.show = function () { calls.push("show"); }; impl1.hide = function () { calls.push("hide"); };
h.show(); h.hide(); assert.deepStrictEqual(calls, ["show", "hide"]);
var appOpened = 0; R.register("a/app", { open: function () { appOpened++; } });
h.press(); assert.strictEqual(appOpened, 1);
impl1.press = function () { calls.push("press"); }; h.press();
assert.strictEqual(appOpened, 1); assert.deepStrictEqual(calls, ["show", "hide", "press"]);

// press on a widget whose package has only a background entry (no app row) opens nothing
var bgOpened = 0; R.register("b/bg", { open: function () { bgOpened++; } });
var nScripts = scripts().length;
R.host.mountWidget("b/two", new Node("div"), "tall").press();
assert.strictEqual(bgOpened, 0); assert.strictEqual(scripts().length, nScripts);

// ---- a throwing widget is restarted three times, then shows a note in its card ----
function note(e) { return e.children.length === 1 ? e.children[0].textContent : null; }
var renders = 0;
R.home("a/aux", { render: function () { renders++; throw new Error("boom"); } });
var ev0 = homeEv, auxEl = new Node("div");
var hAux = R.host.mountWidget("a/aux", auxEl, "small");
assert.strictEqual(renders, 4);   // the first run and three restarts
assert(hAux); assert.strictEqual(note(auxEl), "Aux cannot start");
assert.strictEqual(auxEl.style.position, "relative");
assert.strictEqual(hAux.available(), true);
hAux.show(); hAux.hide(); hAux.press(); hAux.unmount();   // the note's handle does nothing
assert.strictEqual(homeEv, ev0 + 1);
assert.deepStrictEqual(R.host.widgets("small").map(k), ["a/aux"]);   // the card keeps its place
assert(logs.some(function (m) { return m.indexOf("a/aux") >= 0 && m.indexOf("restart 3/3") >= 0; }));
assert(logs.some(function (m) { return m.indexOf("a/aux") >= 0 && m.indexOf("disabled") >= 0; }));
// mounted again later: the note at once, no render
var aux2 = new Node("div"); aux2.style.position = "absolute";
assert(R.host.mountWidget("a/aux", aux2, "small")); assert.strictEqual(renders, 4);
assert.strictEqual(note(aux2), "Aux cannot start"); assert.strictEqual(aux2.style.position, "absolute");
// a widget that throws once is restarted in place: same handle, shown again, no "home"
var tries = 0, showsOk = [], ctxs = [];
R.home("b/two", { render: function (c) { ctxs.push(c); }, show: function () { tries++; if (tries === 1) throw new Error("show"); showsOk.push(tries); } });
var twoEl = new Node("div"), h2 = R.host.mountWidget("b/two", twoEl, "tall"); ev0 = homeEv;
twoEl.appendChild(new Node("span"));
h2.show();
assert.strictEqual(ctxs.length, 2); assert.deepStrictEqual(showsOk, [2]); assert.strictEqual(homeEv, ev0);
assert.strictEqual(twoEl.children.length, 0);   // cleared for the new run
assert.deepStrictEqual(R.host.widgets("tall").map(k), ["a/one", "b/two"]);
ctxs[0].lines(["stale"]); assert.strictEqual(twoEl.children.length, 0);   // the old run's ctx is cut off
ctxs[1].lines(["fresh"]); assert.strictEqual(twoEl.children.length, 1);
// a line widget that gives up is dropped, as before
var lineRenders = 0;
R.home("a/one", { render: function () { lineRenders++; throw new Error("line"); } });
assert.strictEqual(R.host.mountWidget("a/one", new Node("div"), "line"), null);
assert.strictEqual(lineRenders, 4);
assert.deepStrictEqual(R.host.widgets("line"), []);
assert.deepStrictEqual(R.host.widgets("tall").map(k), ["a/one", "b/two"]);   // its card shape keeps the note

// ---- data topics ---------------------------------------------------------------
boot(REG);
var prov = { starts: 0, stops: 0, push: null };
var got1 = [], got2 = [];
var off1 = R.data("nowplaying", function (v) { got1.push(v); });   // before the provider: silent
assert.deepStrictEqual(got1, []);
R.provide("nowplaying", { start: function (push) { prov.starts++; prov.push = push; }, stop: function () { prov.stops++; } });
assert.strictEqual(prov.starts, 1);   // a subscriber was already waiting
n0 = logs.length; R.provide("nowplaying", { start: function () { throw new Error("second"); }, stop: function () {} });
assert.strictEqual(logs.length, n0 + 1);   // second provider logged and ignored
prov.push({ title: "T1" }); assert.deepStrictEqual(got1, [{ title: "T1" }]);
var off2 = R.data("nowplaying", function (v) { got2.push(v); });
assert.deepStrictEqual(got2, [{ title: "T1" }]); assert.strictEqual(prov.starts, 1);   // last value replayed, no second start
off1(); assert.strictEqual(prov.stops, 0);
prov.push(null); assert.deepStrictEqual(got1, [{ title: "T1" }]); assert.deepStrictEqual(got2, [{ title: "T1" }, null]);
off2(); assert.strictEqual(prov.stops, 1);   // stop after the last off
off2(); assert.strictEqual(prov.stops, 1);
R.data("nowplaying", function () {}); assert.strictEqual(prov.starts, 2);   // restart on a new first subscriber

// a provider registered with no subscribers is not started
var lazy = { starts: 0 }; R.provide("calls", { start: function () { lazy.starts++; }, stop: function () {} });
assert.strictEqual(lazy.starts, 0);

// throwing start: subscribers get null, provider disabled
var gotX = [];
R.provide("bad", { start: function () { throw new Error("start"); }, stop: function () {} });
R.data("bad", function (v) { gotX.push(v); });
assert.deepStrictEqual(gotX, [null]);
var gotY = []; R.data("bad", function (v) { gotY.push(v); }); assert.deepStrictEqual(gotY, [null]);

// throwing subscriber dropped, the others still get values
var p3 = null, good = [], throws = 0;
R.provide("t3", { start: function (push) { p3 = push; }, stop: function () {} });
R.data("t3", function () { throws++; throw new Error("sub"); });
R.data("t3", function (v) { good.push(v); });
p3(1); p3(2);
assert.strictEqual(throws, 1); assert.deepStrictEqual(good, [1, 2]);

// ctx.data is unsubscribed on unmount (provider stop called)
var wd = { starts: 0, stops: 0, push: null }, wvals = [];
R.provide("wtopic", { start: function (push) { wd.starts++; wd.push = push; }, stop: function () { wd.stops++; } });
R.home("a/one", { render: function (c) { c.data("wtopic", function (v) { wvals.push(v); }); } });
var hw = R.host.mountWidget("a/one", new Node("div"), "tall");
assert.strictEqual(wd.starts, 1); wd.push("x"); assert.deepStrictEqual(wvals, ["x"]);
hw.unmount(); assert.strictEqual(wd.stops, 1);
wd.push("y"); assert.deepStrictEqual(wvals, ["x"]);
// a widget's data subscriber that throws restarts the widget; the fourth throw leaves the note:
// on later pushes, and on the replay in render
var wHome = 0; R.on("home", function () { wHome++; });
var wthrow = false, wruns = 0, wEl = new Node("div");
R.home("b/two", { render: function (c) { wruns++; c.data("wtopic", function () { if (wthrow) throw new Error("data"); }); } });
R.host.mountWidget("b/two", wEl, "tall");
wHome = 0; wthrow = true; wd.push("z");   // the replay in each restart throws too
assert.strictEqual(wruns, 4); assert.strictEqual(wHome, 1);
assert.strictEqual(note(wEl), "Two cannot start");
assert.deepStrictEqual(R.host.widgets("tall").map(k).indexOf("b/two"), 1);
boot(REG);
R.provide("wtopic", { start: function (push) { push("now"); }, stop: function () {} });
R.home("b/two", { render: function (c) { c.data("wtopic", function () { throw new Error("data"); }); } });
var w2El = new Node("div");
assert(R.host.mountWidget("b/two", w2El, "tall")); assert.strictEqual(note(w2El), "Two cannot start");
boot(REG);   // a value already there: the replay inside render throws once, the restart works
var pw = null, once = true; R.provide("wtopic", { start: function (push) { pw = push; }, stop: function () {} });
R.data("wtopic", function () {}); pw("old");
var got3 = []; R.home("b/two", { render: function (c) { c.data("wtopic", function (v) { if (once) { once = false; throw new Error("data"); } got3.push(v); }); } });
var w3El = new Node("div");
assert(R.host.mountWidget("b/two", w3El, "tall")); assert.strictEqual(note(w3El), null);
pw("new"); assert.deepStrictEqual(got3, ["old", "new"]);   // one live subscriber, the dropped one gets nothing

// ---- layouts -------------------------------------------------------------------
boot(REG);
homeEv = 0; R.on("home", function () { homeEv++; });
assert.strictEqual(R.host.layout(), null);
var lctx = null, lkeys = [], lunmounts = 0, lthrow = false;
R.layout("l/grid", { mount: function (c) { lctx = c; }, unmount: function () { lunmounts++; },
  key: function (ev) { lkeys.push(ev); if (lthrow) throw new Error("key"); return ev.key === 77; } });
assert.strictEqual(homeEv, 1);
n0 = logs.length; R.layout("x/nope", { mount: function () {} }); assert.strictEqual(logs.length, n0 + 1); assert.strictEqual(homeEv, 1);
assert.strictEqual(R.host.layout(), "l/grid");
var coins = [{ id: "nav" }], fu = function () {}, lroot = new Node("div");
assert.strictEqual(R.host.mountLayout(lroot, { coins: coins, focusUp: fu }), true);
assert.strictEqual(lctx.root, lroot); assert.strictEqual(lctx.coins, coins); assert.strictEqual(lctx.focusUp, fu);
assert.strictEqual(lctx.assets, "/l/ui/"); assert.deepStrictEqual(lctx.palette, RED);
R.home("b/two", { render: function () {} });
assert.deepStrictEqual(lctx.widgets("tall").map(k), ["b/two"]);
assert(lctx.mountWidget("b/two", new Node("div"), "tall"));
assert.strictEqual(R.host.layoutKey({ key: 77, phase: "down" }), true);
assert.strictEqual(R.host.layoutKey({ key: 78, phase: "down" }), false);
ev0 = homeEv; lthrow = true;
assert.strictEqual(R.host.layoutKey({ key: 77, phase: "down" }), false);
assert.strictEqual(lunmounts, 1); assert.strictEqual(R.host.layout(), null); assert.strictEqual(homeEv, ev0 + 1);
assert.strictEqual(R.host.layoutKey({ key: 77, phase: "down" }), false); assert.strictEqual(lkeys.length, 3);

// unmountLayout calls unmount once; mount throwing -> false and disabled
boot(REG);
var um = 0; R.layout("l/grid", { mount: function () {}, unmount: function () { um++; } });
assert.strictEqual(R.host.mountLayout(new Node("div"), { coins: [], focusUp: fu }), true);
R.host.unmountLayout(); R.host.unmountLayout(); assert.strictEqual(um, 1);
boot(REG);
R.layout("l/grid", { mount: function () { throw new Error("mount"); } });
assert.strictEqual(R.host.mountLayout(new Node("div"), { coins: [], focusUp: fu }), false);
assert.strictEqual(R.host.layout(), null);

// ---- settingsApplied: the store wrote new settings, the host and layouts reload them ----
boot(REG);
homeEv = 0; R.on("home", function () { homeEv++; });
R.settingsApplied("l");
assert.strictEqual(homeEv, 1, "settingsApplied fires the home event");

console.log("sdk-v2: all checks passed");
