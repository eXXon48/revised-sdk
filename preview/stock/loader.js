// Loads the app modules in apps/*.js into the { <uiaId>: module } map that model.create takes.
// The stub and the selftest both call loadApps, so the test runs the set the stub ships.
//
// A file exports either one app module, named by the file, or { apps: { <uiaId>: module } }.
// Several files may feed the same uiaId: their ctx, events, dbapi, appsdk, after and payload maps
// are merged, and a key defined twice throws at load time instead of one file replacing the other.
//
// The transport buttons (Global.Play/Resume/Pause/Next/Previous, sent by the common app) belong to
// whichever source is active. A source module exports { transport: { <source>: { <eventId>: handler } } }
// (source = a state.system.activeSource value such as "USB_A") and the loader builds the common
// app's handlers, which call the active source's one. Two modules for the same source and event throw.
var fs = require("fs"), path = require("path");

var MAPS = ["ctx", "events", "dbapi", "appsdk", "after", "payload"];

function merge(apps, uiaId, m, from) {
  var t = apps[uiaId] || (apps[uiaId] = {});
  MAPS.forEach(function (k) {
    if (!m[k]) return;
    t[k] = t[k] || {};
    for (var key in m[k]) {
      if (Object.prototype.hasOwnProperty.call(t[k], key)) throw new Error("app module " + from + ": " + uiaId + "." + k + "." + key + " is already defined");
      t[k][key] = m[k][key];
    }
  });
  // Screens an app has but no handler for: the ones only the control port opens. The trigger console lists them.
  if (m.screens) t.screens = (t.screens || []).concat(m.screens);
  if (m.reset) {
    var prev = t.reset;
    t.reset = prev ? function (s) { prev(s); m.reset(s); } : m.reset;
  }
}

function loadApps(dir) {
  var apps = {}, byEvent = {};
  fs.readdirSync(dir).sort().forEach(function (f) {
    if (!/\.js$/.test(f)) return;
    var m = require(path.resolve(dir, f));
    if (m.apps) for (var u in m.apps) merge(apps, u, m.apps[u], f);
    else merge(apps, f.replace(/\.js$/, ""), m, f);
    for (var src in m.transport || {}) for (var ev in m.transport[src]) {
      byEvent[ev] = byEvent[ev] || {};
      if (byEvent[ev][src]) throw new Error("app module " + f + ": transport " + src + "/" + ev + " is already defined");
      byEvent[ev][src] = m.transport[src][ev];
    }
  });
  var common = { events: {} };
  Object.keys(byEvent).forEach(function (ev) {
    common.events[ev] = function (s, p, top) {
      var h = byEvent[ev][s.system.activeSource];
      return h ? h(s, p, top) : {};
    };
  });
  merge(apps, "common", common, "transport");
  return apps;
}

module.exports = { loadApps: loadApps };
