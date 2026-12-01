// Pure state/route model behind the stock-GUI stub (no sockets, no timers).
//
// create(state, rules, apps) returns M. Every call that changes what the GUI shows returns
// { now: Frame[], later: Frame[] }: "now" frames are sent at once, "later" frames once the
// screen's template is up. Frames carry no sequence counters; the stub adds them.
//
// An app module (apps[uiaId]) has the optional members
//   ctx:    { <ctxtId>: function (state) -> Frame[] }              data frames after a screen is shown
//   events: { <eventId>: function (state, payload, top) -> { frames?, go? } }   top is the open screen "<uiaId>/<ctxtId>"; go is a screen "<uiaId>/<ctxtId>", "back" or "home"; return {} on invalid input (the route table then applies)
//           A handler may also return unwind: a screen name (back to the nearest such screen on the Back stack, the go target in its place) or, with go "back", a list of screens to leave (the go target, or with go "back" the first screen below them or Home, is shown with every one of those screens gone from the stack). A screen name is spelled out even when it is the go target.
//   after:  { <trigger>: function (state) -> Frame[] }              frames sent right after the trigger (an event id, "ctx:<uiaId>/<ctxtId>" or "connect").
//           An event-id trigger is not scoped to an app: every module that registered that id runs, whatever app sent the event.
//   payload: { <ctxtId>: object | function (state) -> object }     params.payload of that screen's ctxtChg
//   reset:  function (state)                                       the GUI page is new: forget what was sent to it
//   dbapi:  { "<api>/<method>": function (state, params) -> params }
//   appsdk: { "<svc>/<method>": function (state, params) -> params }
var HOME = "system/HomeScreen";

// params arrive as an object or as a JSON string
function payloadOf(o) {
  var p = o.params;
  if (typeof p === "string") { try { p = JSON.parse(p); } catch (e) { p = null; } }
  return (p && p.payload) || {};
}

function create(state, rules, apps) {
  var cur = null, stack = [], M = {};

  function after(trigger) {
    var out = [];
    rules.forEach(function (r) {
      if (r.after === trigger) r.send.forEach(function (m) { out.push(JSON.parse(JSON.stringify(m))); });
    });
    for (var u in apps) if (apps[u].after && apps[u].after[trigger]) {
      try { out = out.concat(apps[u].after[trigger](state)); }
      catch (e) { console.log("[preview] after handler failed: " + u + "/" + trigger + ": " + String(e.message || e)); }
    }
    return out;
  }

  // The three-frame set that shows a screen; the screen's data frames follow once its template is up.
  function show(target, out) {
    var p = target.split("/"), app = apps[p[0]];
    var ctxt = { msgType: "ctxtChg", uiaId: p[0], ctxtId: p[1] }, pl = app && app.payload && app.payload[p[1]];
    if (typeof pl === "function") {
      try { pl = pl(state); }
      catch (e) { console.log("[preview] payload handler failed: " + target + ": " + String(e.message || e)); pl = null; }
    }
    if (pl) ctxt.params = { payload: pl };
    cur = target;
    out.now.push(
      ctxt,
      { msgType: "focusStack", appIdList: p[0] === "system" ? [{ id: "system" }] : [{ id: p[0] }, { id: "system" }] },
      { msgType: "transition", enabled: false });
    out.later = out.later.concat(after("ctx:" + target));
    if (app && app.ctx && app.ctx[p[1]]) {
      try { out.later = out.later.concat(app.ctx[p[1]](state)); }
      catch (e) { console.log("[preview] ctx handler failed: " + target + ": " + String(e.message || e)); }
    }
  }

  // "home" clears the Back stack; "back" pops it (on Home it does nothing)
  function go(target, how, out) {
    var i;
    if (target === "home") { stack = []; show(HOME, out); return; }
    if (Array.isArray(how)) {  // unwind out of a set of screens; the target (or, for "back", the first screen below them, or Home) is shown
      stack = stack.filter(function (x) { return how.indexOf(x) < 0; });   // every listed screen leaves the stack, not only the top run
      show(target !== "back" ? target : stack.length ? stack.pop() : HOME, out);
      return;
    }
    if (target === "back") { if (stack.length) show(stack.pop(), out); return; }
    if (typeof how === "string") {  // an anchor: the screen to unwind to
      // back to the nearest earlier screen of that name on the stack, and the target in its place;
      // with that screen not on the stack, the target is pushed like any other
      i = stack.lastIndexOf(how);
      if (i >= 0) { stack.length = i; show(target, out); return; }
      how = false;
    }
    if (!how && cur) stack.push(cur);
    show(target, out);
  }

  function route(o, out) {
    var key = o.uiaId + "/" + o.eventId, pl = payloadOf(o), i, r, k, ok;
    for (i = 0; i < rules.length; i++) {
      r = rules[i];
      if (r.on !== key) continue;
      ok = true;
      for (k in r.payload || {}) if (pl[k] !== r.payload[k]) ok = false;
      if (!ok) continue;
      if (r.go === null) console.log("[preview] not emulated: " + key + (Object.keys(pl).length ? " " + JSON.stringify(pl) : ""));
      else go(r.go, r.replace, out);
      return;
    }
  }

  // the app module's handler for "<api or service>/<method>", from the first app that has one
  function handler(kind, key) {
    for (var u in apps) if (apps[u][kind] && apps[u][kind][key]) return apps[u][kind][key];
    return null;
  }

  M.top = function () { return cur; };
  M.show = function (target) { var out = { now: [], later: [] }; show(target, out); return out; };
  // Show a screen directly, as a route push does. Some templates (state.system.parents) only load
  // on the car after their parent screen has loaded the shared list control: show the parent first and
  // the target once the parent is up, with the parent on the Back stack.
  M.jump = function (target) {
    var out = { now: [], later: [] }, parents = (state.system && state.system.parents) || {}, par = parents[target.split("/")[0]], tail;
    if (par && cur !== par) {
      go(par, false, out);
      tail = { now: [], later: [] };
      go(target, false, tail);
      out.later = out.later.concat(tail.now, tail.later);
    } else go(target, false, out);
    return out;
  };
  // a new GUI page has lost what the apps told it: let each app module forget what it already sent
  function reset() {
    for (var u in apps) if (apps[u].reset) {
      try { apps[u].reset(state); }
      catch (e) { console.log("[preview] reset hook failed: " + u + ": " + String(e.message || e)); }
    }
  }
  M.initGui = function () { reset(); return M.show(cur || HOME); };
  M.connect = function () { reset(); return { now: after("connect"), later: [] }; };

  // The GUI sends the common app as "Common" in some places and "common" in others: ids are matched lower case.
  M.event = function (o) {
    o = Object.assign({}, o, { uiaId: String(o.uiaId).toLowerCase() });
    var out = { now: [], later: [] }, app = apps[o.uiaId], h = app && app.events && app.events[o.eventId], res = null;
    if (h) {
      try { res = h(state, payloadOf(o), cur) || {}; }
      catch (e) { console.log("[preview] event handler failed: " + o.uiaId + "/" + o.eventId + ": " + String(e.message || e)); res = null; }
      if (res) out.now = out.now.concat(res.frames || []);
    }
    if (res && res.go) go(res.go, res.unwind || !!res.replace, out); else route(o, out);
    out.now = out.now.concat(after(o.eventId));
    return out;
  };

  M.dbapi = function (mc) {
    var key = mc.api + "/" + mc.methodName, h = handler("dbapi", key), i;
    if (h) {
      try { return h(state, mc.params); }
      catch (e) { console.log("[preview] dbapi handler failed: " + key + ": " + String(e.message || e)); return null; }
    }
    for (i = 0; i < rules.length; i++) if (rules[i].dbapi === key) return rules[i].params;
    return null;
  };

  M.appsdk = function (o) {
    var h = handler("appsdk", o.serviceName + "/" + o.methodName);
    if (!h) return null;
    try { return { msgType: "methodResponse", params: h(state, o.params) }; }
    catch (e) { return { msgType: "methodErrorResponse", params: { error: String(e.message || e) } }; }
  };

  return M;
}

module.exports = { create: create, payloadOf: payloadOf, HOME: HOME };
