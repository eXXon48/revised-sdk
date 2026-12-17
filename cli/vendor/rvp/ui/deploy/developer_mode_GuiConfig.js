/* Revised Store - injector  (ES5 / Opera-Presto safe)
 * ----------------------------------------------------------------------------
 * Stock index.html loads  ../../data/integration/developer_mode_GuiConfig.js
 * if it exists. That is this file: the outward file of package `cmu-re-store`
 * (installed by the Revised daemon; besides it the package only adds its SM service entry).
 * It is removed by uninstalling the package and by a tripwire restore.
 *
 * What it does, all client-side, no native cooperation:
 *   1. loads the HMI SDK (sdk.js) from the package jail
 *        /data_persist/cmu-re/pkg/cmu-re-store/ui/sdk.js
 *      The SDK owns the menu rows, the overlay and the drag scroll; the store app
 *      (ui/controls.js) registers itself on it as "cmu-re-store/store".
 *   2. keeps the WebSocket to the Revised daemon (ws://127.0.0.1:2777) and exposes
 *      it to the store shim as window.__rvpDaemon = {send, onFrame, last}.
 *   3. if package cmu-re-dev-bridge is installed, loads its ui/bridge.js (remote eval,
 *      taps, knob keys) and hands it every non-JSON daemon line; else such lines are dropped.
 */
(function () {
  "use strict";

  var DAEMON_URL = "ws://127.0.0.1:2777";
  var TAG = "[revised-store]";
  function logMsg(message) {
    try { if (window.log && log.info) log.info(TAG + " " + message); } catch (e) {}
    try { if (window.console) console.log(TAG, message); } catch (e2) {}
  }

  // ---- WebSocket to the daemon (lazy, auto-reconnect) ---------------------
  var ws = null, wsErrLogged = false;
  var lastCatalog = null;   // last daemon `catalog` frame, replayed into a freshly opened overlay
  var frameSubscribers = [];   // daemon-frame subscribers (the store shim)
  // keep the link up from boot so the daemon frames reach us
  setInterval(function () { ensureWs(); }, 5000);
  function ensureWs() {
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    try {
      // handlers check `ws === s`: a late event from a replaced socket must not touch the new one
      var socket = ws = new WebSocket(DAEMON_URL);
      socket.onopen = function () {
        if (ws !== socket) return;
        logMsg("ws connected " + DAEMON_URL); wsErrLogged = false;
        // one-shot env probe: report the live Presto UA to the daemon log
        try { socket.send(JSON.stringify({ control: "env", action: "ua", value: navigator.userAgent, ts: Date.now() })); } catch (e) {}
      };
      socket.onmessage = function (event) {
        if (ws !== socket) return;
        if (typeof event.data !== "string") return;
        // store frames (JSON): cache the catalog, hand every frame to the open renderer
        if (event.data.charAt(0) === "{") {
          var frame = null;
          try { frame = JSON.parse(event.data); } catch (e) { logMsg("bad frame: " + e); return; }
          if (frame && frame.t === "catalog") lastCatalog = frame;
          toSubscribers(frame);
          return;
        }
        // any other line comes from the daemon's ctl FIFO: only the dev bridge handles it
        devLine(event.data);
      };
      socket.onclose = function () {
        if (ws !== socket) return;
        ws = null;
        // link lost: drop the cached catalog -> store shows "Store service offline"
        if (lastCatalog) { lastCatalog = null; toSubscribers({ t: "offline" }); }
      };
      socket.onerror = function () { if (!wsErrLogged) logMsg("ws error " + DAEMON_URL); wsErrLogged = true; };
    } catch (e) { logMsg("ws ctor failed: " + e); }
  }
  // ---- daemon link for the store shim (private to the store, not part of the SDK) ----
  function toSubscribers(frame) {
    var list = frameSubscribers.slice(0), i;
    for (i = 0; i < list.length; i++) { try { list[i](frame); } catch (e) { logMsg("onFrame subscriber failed: " + e); } }
  }
  function sendEvent(evt) {
    ensureWs();
    var json = JSON.stringify(evt);
    if (ws && ws.readyState === 1) ws.send(json);
    else logMsg("drop (ws not open): " + json);
  }
  window.__rvpDaemon = {
    send: sendEvent,
    onFrame: function (fn) {
      frameSubscribers.push(fn);
      return function () { var j = frameSubscribers.indexOf(fn); if (j >= 0) frameSubscribers.splice(j, 1); };
    },
    last: function () { return lastCatalog; }
  };

  // ---- bootstrap: load the SDK, and the dev bridge if its package is installed ----
  function loadScript(src, onerror, onload) {
    var script = document.createElement("script");
    script.src = src;
    script.onerror = onerror;
    if (onload) { script.onload = onload; }
    (document.head || document.getElementsByTagName("head")[0] || document.body).appendChild(script);
  }

  // The daemon relays ctl lines only while cmu-re-dev-bridge is installed, so a line with
  // no bridge loaded means it was installed after this page started (or is still loading):
  // load bridge.js now, hold the lines, hand them over once it is in.
  var BRIDGE = "../../data_persist/cmu-re/pkg/cmu-re-dev-bridge/ui/bridge.js";
  var pendingDevLines = null;
  function passToBridge(line) {
    try { window.__rvpDev.line(line); } catch (e) { logMsg("dev bridge failed: " + e); }
  }
  function loadBridge() {
    loadScript(BRIDGE, function () {
      if (pendingDevLines) { logMsg("dev bridge not loadable, dropped " + pendingDevLines.length + " line(s)"); }
      pendingDevLines = null;
    }, function () {
      var held = pendingDevLines || [];
      pendingDevLines = null;
      if (window.__rvpDev) { for (var i = 0; i < held.length; i++) { passToBridge(held[i]); } }
    });
  }
  function devLine(line) {
    if (window.__rvpDev) { passToBridge(line); return; }
    if (pendingDevLines) { if (pendingDevLines.length < 32) { pendingDevLines.push(line); } return; } // note: cap, a stuck load can't eat RAM
    pendingDevLines = [line];
    loadBridge();
  }

  loadScript("../../data_persist/cmu-re/pkg/cmu-re-store/ui/sdk.js", function () { logMsg("FAILED to load sdk.js"); });
  // a missing bridge is the normal (release) case: no log
  loadBridge();

  logMsg("injector loaded");
})();
