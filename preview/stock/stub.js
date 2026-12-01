// Stub backend for the stock GUI in `revised-sdk preview up --stock`: the three WebSocket servers
// the GUI connects to (MMUI :2700, AppSDK :2800, DBAPI :2766) and a control port.
//
// fixtures/*.json hold an array of rules:
//   { "after": "connect" | "<eventId>" | "ctx:<uiaId>/<ctxtId>", "send": [<MMUI frame>, ...] }
//   { "dbapi": "<api>/<methodName>", "params": {...} }
// "ctx:" rules fire 1.5 s after a screen switch (data frames need the screen template up).
// A "dbapi" rule answers a GUI method call with a methodResponse that carries the request's
// api, methodName and reqId and the rule's params.
//
// The state and route logic lives in model.js (tested by selftest.js); this file only wires the
// sockets. fixtures/state.json is the model's initial state (not a rule file), apps/*.js are
// app modules keyed by uiaId (loaded by loader.js, which also describes the file format).
//
// Navigation rules route a GUI event to a screen, the way the native side does on the unit:
//   { "on": "<uiaId>/<eventId>", "payload": {...}?, "go": "<uiaId>/<ctxtId>" | "back" | "home" | null,
//     "replace": true? }
// "payload" (optional) must match fields of the event's params.payload. The first matching rule
// wins. A screen change pushes the current screen on a stack, or replaces the top of the stack
// with "replace" (settings tabs); "back" pops it (nothing on an empty stack); "home" clears it
// and shows system/HomeScreen.
// "go": null marks an event as known but not emulated: the GUI stays where it is.
//
// The GUI's Global.InitGui event shows the current screen again (Home when there is none).
//
// ctxtChg, focusStack and transition frames end with one extra character, the sequence counter
// the GUI reads: a ctxtChg starts a new value, the focusStack and transition after it reuse it.
//
// Control (127.0.0.1:8761):
//   POST /ctx/<uiaId>/<ctxtId>   switch screens (ctxtChg + focusStack + transition), Back returns
//   POST /send                   body = one MMUI frame or an array of frames
// Every frame in and out is one JSON line in $STUB_LOG (default /tmp/preview-stub.log).
var fs = require("fs"), path = require("path"), http = require("http"), ws = require("./ws");
var LOG = fs.createWriteStream(process.env.STUB_LOG || "/tmp/preview-stub.log", { flags: "w" });
function log(dir, sock, o) { LOG.write(JSON.stringify({ t: Date.now(), dir: dir, sock: sock, m: o }) + "\n"); }

var model = require("./model");
var rules = [], state0 = {}, apps = {};
var FIX = path.join(__dirname, "fixtures");
fs.readdirSync(FIX).sort().forEach(function (f) {
  if (!/\.json$/.test(f)) return;
  var j = JSON.parse(fs.readFileSync(path.join(FIX, f), "utf8"));
  if (f === "state.json") state0 = j; else rules = rules.concat(j);
});
apps = require("./loader").loadApps(path.join(__dirname, "apps"));
// one model for the life of the stub: a GUI reconnect keeps the screen and the state
var M = model.create(JSON.parse(JSON.stringify(state0)), rules, apps);

var mmui = null, seq = 0, ctxSeq = 100;
var gen = 0;   // bumped on every mmui socket: the later frames of a page that went away are dropped
var SEQUENCED = { ctxtChg: 1, focusStack: 1, transition: 1 };

function sendMmui(m) {
  if (!mmui) return log("drop", "mmui", m);
  if (m.msgType === "ctxtChg") {
    seq = seq % 250 + 1;
    if (m.contextSeq === undefined) m.contextSeq = ++ctxSeq;
    if (m.params === undefined) m.params = {};
  }
  var s = JSON.stringify(m);
  if (SEQUENCED[m.msgType]) s += String.fromCharCode(seq);
  log("out", "mmui", m);
  mmui.send(s);
}

// Send the model's frames: "now" at once, "later" once the screen's template is up. The timer is tied to the
// socket that asked for them: a page that went away does not have its frames delivered to the next one.
function play(r) {
  var g = gen;
  r.now.forEach(sendMmui);
  if (r.later.length) setTimeout(function () { if (g === gen) r.later.forEach(sendMmui); }, 1500);
}

ws.listen(2700, "ihu-guiifm-protocol", function (c) {
  mmui = c; seq = 0; gen++; log("open", "mmui", null);
  c.on("msg", function (o) {
    log("in", "mmui", o);
    if (o.msgType !== "event") return;
    // A model throw must not reach ws.js, which would log it as malformed input; drop the frame instead.
    try { play(o.eventId === "Global.InitGui" ? M.initGui() : M.event(o)); }
    catch (e) { console.log("[preview] model threw on " + o.eventId + ": " + String(e && e.stack || e)); }
  });
  c.on("raw", function (s) { log("in-raw", "mmui", s); });
  c.on("close", function () { log("close", "mmui", null); if (mmui === c) mmui = null; });
  try { play(M.connect()); }
  catch (e) { console.log("[preview] model threw on connect: " + String(e && e.stack || e)); }
});
["appsdk:2800:ihu-appsdk-protocol", "dbapi:2766:ihu-dbapi-protocol"].forEach(function (d) {
  var p = d.split(":");
  ws.listen(+p[1], p[2], function (c) {
    log("open", p[0], null);
    c.on("msg", function (o) {
      log("in", p[0], o);
      var mc = o.msgContent;
      var out, res;
      if (p[0] === "dbapi" && o.msgType === "method" && mc) {
        res = M.dbapi(mc);
        if (res) out = { msgType: "methodResponse", msgContent: { api: mc.api, methodName: mc.methodName, reqId: mc.reqId, params: res } };
      } else if (p[0] === "appsdk" && o.msgType === "method") {
        res = M.appsdk(o);
        if (res) out = { msgType: res.msgType, serviceName: o.serviceName, methodName: o.methodName, reqId: o.reqId, params: res.params };
      }
      if (out) { log("out", p[0], out); c.send(out); }
    });
    c.on("raw", function (s) { log("in-raw", p[0], s); });
    c.on("close", function () { log("close", p[0], null); });
  });
});

// Every screen and every event the loaded model knows, for the trigger console. Built from the app modules
// and the route table, so the console can never offer a trigger the simulator does not have.
var catalog = (function () {
  var by = {};
  function app(u) { return by[u] || (by[u] = { screens: {}, events: {} }); }
  Object.keys(apps).forEach(function (u) {
    Object.keys(apps[u].ctx || {}).forEach(function (c) { app(u).screens[c] = 1; });
    (apps[u].screens || []).forEach(function (c) { app(u).screens[c] = 1; });
    Object.keys(apps[u].events || {}).forEach(function (e) { app(u).events[e] = 1; });
  });
  rules.forEach(function (r) {
    var on = String(r.on).split("/"), go = String(r.go).split("/");
    if (on.length === 2) app(on[0]).events[on[1]] = 1;
    if (go.length === 2) app(go[0]).screens[go[1]] = 1;
  });
  return Object.keys(by).sort().map(function (u) {
    return { uia: u, screens: Object.keys(by[u].screens).sort(), events: Object.keys(by[u].events).sort() };
  });
})();

var CONSOLE = path.join(__dirname, "console.html");

function readBody(req, cb) {
  var b = "";
  req.on("data", function (d) { b += d; });
  req.on("end", function () { cb(b); });
}

function json(res, o) {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(o));
}

// The trigger console and the CLI share one port: GET serves the page and the catalog, POST fires a trigger.
http.createServer(function (req, res) {
  var m = req.url.match(/^\/ctx\/(\w+)\/(\w+)$/), o;
  if (req.method === "GET") {
    if (req.url === "/" || req.url === "/console.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(fs.readFileSync(CONSOLE));
    }
    if (req.url === "/catalog") return json(res, catalog);
    if (req.url === "/top") return json(res, { top: M.top(), mmui: !!mmui });
    res.writeHead(404);
    return res.end();
  }
  readBody(req, function (b) {
    try {
      if (m) {
        play(M.jump(m[1] + "/" + m[2]));
      } else if (req.url === "/ev") {
        o = JSON.parse(b);
        play(M.event({ msgType: "event", uiaId: o.uia, eventId: o.id, params: { payload: o.payload || {} } }));
      } else if (req.url === "/send") {
        [].concat(JSON.parse(b)).forEach(sendMmui);
      } else { res.writeHead(404); return res.end(); }
      res.end(mmui ? "ok\n" : "no mmui\n");
    } catch (e) { res.writeHead(400); res.end(String(e) + "\n"); }
  });
}).listen(8761, "0.0.0.0");
console.log("[preview] stock stubs up: mmui 2700, appsdk 2800, dbapi 2766, console and control 8761, rules " + rules.length);
