/* Revised HMI SDK  (ES5 / Opera-Presto safe, ASCII only)
 * ----------------------------------------------------------------------------
 * Loaded by the injector (developer_mode_GuiConfig.js). Provides the global
 * RevisedHMI: a registry of apps (daemon-built registry.js), menu rows in
 * Applications / Entertainment, and ONE full-screen overlay at a time with an
 * own header + scrollport. App code is lazy-loaded on first row selection.
 * No dev eval bridge here: that is the dev-only package cmu-re-dev-bridge.
 */
(function () {
  "use strict";

  var REGISTRY_SRC = "/data_persist/cmu-re/pkg/.state/registry.js";
  // contract-1 location; read only until the daemon has migrated it into pkg/.state
  var REGISTRY_SRC_V1 = "/data_persist/cmu-re/ui/registry.js";
  var FALLBACK = { pkg: "cmu-re-store", id: "store", section: "applications", label: "Revised Store",
    base: "/data_persist/cmu-re/pkg/cmu-re-store/ui/", main: "controls.js", listen: false };
  var TAG = "[rvp-sdk]";
  // Height of our OWN non-scrolling header. Own bar instead of the stock StatusBarCtrl:
  // its height is context-dependent and its live Home button sat in the inset gap.
  var HEADER_H = 48;
  // chrome "statusbar": the stock StatusBarCtrl stays on top (z-index 10, height 64 in its CSS)
  var STATUSBAR_H = 64;
  var STATUSBAR_HIDE_CSS = "div[class*=Tmplt]{display:none!important}" +
    "[id^=CommonBgImg]{background:none!important;display:none!important}";

  var entries = [FALLBACK];   // replaced by RevisedHMI_registry(); store row re-ensured after load
  var registered = {};        // key -> {open, close}
  var active = null;             // the open overlay state, or null
  var pendingKey = null;      // key whose main script is still loading

  var disabled = {};          // key -> true once its package code threw (for the session)
  var listeners = { key: [], screen: [], ready: [] };
  // commander keys the overlay always keeps from the stock screen underneath: knob CW (77),
  // CCW (78), press (13), Back (8) and the four tilt directions (37-40)
  var KNOB_KEYS = { 77: 1, 78: 1, 13: 1, 8: 1, 37: 1, 38: 1, 39: 1, 40: 1 };
  var frameworkPatched = false, registryLoaded = false, readyFired = false;

  // log.info when it exists, else console.log; package lines carry the key
  function logMsg(message, key) {
    var line = (key ? "[rvp-sdk " + key + "]" : TAG) + " " + message;
    try {
      if (window.log && window.log.info) window.log.info(line);
      else if (window.console) window.console.log(line);
    } catch (e) {}
  }
  function fail(key, what, err) { disabled[key] = true; logMsg(what + " threw, disabled: " + err, key); }

  function copyEvent(ev) { var out = {}, key; for (key in ev) if (ev.hasOwnProperty(key)) out[key] = ev[key]; return out; }
  // a listener that throws is logged and removed; the others still run.
  // Each listener gets its own copy: one must not change what the next (or the app) sees.
  function fire(name, ev) {
    var list = listeners[name].slice(0), i, j;
    for (i = 0; i < list.length; i++) {
      try { list[i](copyEvent(ev)); }
      catch (e) {
        logMsg(name + " listener threw, removed: " + e);
        j = listeners[name].indexOf(list[i]);
        if (j >= 0) listeners[name].splice(j, 1);
      }
    }
  }
  // listen:true mains load here, before "ready" fires (they hook the framework, which is up now)
  function maybeReady() {
    var i, entry;
    if (readyFired || !frameworkPatched || !registryLoaded) return;
    readyFired = true;
    for (i = 0; i < entries.length; i++) {
      entry = entries[i];
      if (entry.listen) (function (en) {
        loadScript(en.base + en.main, null, function () { logMsg("FAILED to load " + en.base + en.main, en.pkg + "/" + en.id); });
      })(entry);
    }
    fire("ready", {});
  }

  // ---- poll helper (no Promise in Presto) ---------------------------------
  function waitFor(test, cb, tries, ms) {
    tries = tries || 200; ms = ms || 100;
    var count = 0;
    var timer = setInterval(function () {
      var v;
      try { v = test(); } catch (e) { v = null; }
      if (v) { clearInterval(timer); cb(v); }
      else if (++count >= tries) { clearInterval(timer); logMsg("waitFor gave up after " + count + " tries"); }
    }, ms);
  }

  function consumeRegistry() {
    ensureStore();
    registryLoaded = true;
    maybeReady();
  }

  function loadScript(src, onload, onerror) {
    var script = document.createElement("script");
    script.src = src; script.onload = onload; script.onerror = onerror;
    (document.head || document.getElementsByTagName("head")[0] || document.body).appendChild(script);
  }

  // ---- registry ------------------------------------------------------------
  function ensureStore() {
    var i;
    for (i = 0; i < entries.length; i++) if (entries[i].pkg === FALLBACK.pkg && entries[i].id === FALLBACK.id) return;
    entries.unshift(FALLBACK);
  }
  window.RevisedHMI_registry = function (o) {
    if (o && o.entries && o.entries.length !== undefined) entries = o.entries.slice(0);
    ensureStore();
  };
  function findEntry(key) {
    var i;
    for (i = 0; i < entries.length; i++) if (entries[i].pkg + "/" + entries[i].id === key) return entries[i];
    return null;
  }

  // ---- menu rows -----------------------------------------------------------
  function rowOf(entry) {
    var key = entry.pkg + "/" + entry.id;
    return { appData: { appName: "rvp:" + key, isVisible: true, audioSourceId: "None", mmuiEvent: "RvpOpen:" + key },
      text1Id: null, text1: entry.label, disabled: false, itemStyle: "style01", hasCaret: entry.section === "applications" };
  }
  // Wrap a section's data-list builder: push our rows AFTER the stock build (the stock
  // whitelist can't drop us), only for the matching ctxtId (the same readyFunction also
  // serves "VehicleStatusMonitor"), and refresh itemCount (the control reads it).
  function wrapBuilder(app, fname, ctxtId, section) {
    var orig = app[fname];
    if (typeof orig !== "function") { logMsg("no " + fname + " to wrap"); return; }
    app[fname] = function () {
      var dataList = orig.apply(this, arguments);
      try {
        var current = this._currentContext && this._currentContext.ctxtId, i;
        if (dataList && dataList.items && dataList.items.push && current === ctxtId) {
          for (i = 0; i < entries.length; i++) if (entries[i].section === section) dataList.items.push(rowOf(entries[i]));
          dataList.itemCount = dataList.items.length;
        }
      } catch (e) { logMsg("row append failed: " + e); }
      return dataList;
    };
  }
  function patchSystemApp(app) {
    if (app.__rvpPatched) return;
    app.__rvpPatched = true;
    wrapBuilder(app, "_buildApplicationsDataList", "Applications", "applications");
    wrapBuilder(app, "_buildEntertainmentDataList", "Entertainment", "entertainment");
    logMsg("systemApp data-list builders wrapped");
  }

  // the entry that took over a stock Home entry (the daemon leaves at most one per value)
  function takeoverKey(what) {
    var i;
    for (i = 0; i < entries.length; i++) if (entries[i].takeover === what) return entries[i].pkg + "/" + entries[i].id;
    return null;
  }
  // Swallow our row's selection (GUI->native goes through sendEventToMmui); all else passes.
  function patchSendEvent(framework) {
    if (framework.__rvpSendPatched) return;
    framework.__rvpSendPatched = true;
    var orig = framework.sendEventToMmui;
    framework.sendEventToMmui = function (uiaId, eventId) {
      if (typeof eventId === "string" && eventId.indexOf("RvpOpen:") === 0) { openKey(eventId.substring(8)); return; }
      if (uiaId === "system" && eventId === "SelectNavigation") {
        var t = takeoverKey("navigation");
        if (t) { openKey(t); return; }
      }
      return orig.apply(this, arguments);
    };
  }
  // The stock emnavi app is the NAV key's target: the commander's NAV key goes to MMUI directly
  // (Global.IntentNavi), and with no stock nav card emnavi shows its Compass context. With a
  // navigation takeover that context is captured: an empty template whose ready callback opens the
  // takeover entry (replacing any other open overlay, e.g. the Store), so the stock compass is not
  // built. RevisedHMI.stockCompass(true) lets it through.
  // The stock "Invalid SD Card" notice is dropped too (the card holds the takeover's maps).
  var stockCompass = false;
  function patchEmnavi(app) {
    var contexts = app && app._contextTable, stockCompassCtx = contexts && contexts.Compass, messages = app && app._messageTable, origSdNotice, origPopulate, takeoverCtx;
    if (!stockCompassCtx || app.__rvpPatched) return;
    app.__rvpPatched = true;
    takeoverCtx = { sbNameId: stockCompassCtx.sbNameId, sbNameIcon: stockCompassCtx.sbNameIcon, template: "NoCtrlTmplt",
      readyFunction: function () { var nav = takeoverKey("navigation"); if (nav && !(active && active.key === nav) && pendingKey !== nav) openKey(nav); } };
    Object.defineProperty(contexts, "Compass", { configurable: true, enumerable: true,
      get: function () { return takeoverKey("navigation") && !stockCompass ? takeoverCtx : stockCompassCtx; } });
    origPopulate = app._populateCompass;   // GPS updates refresh the compass control: absent in the stub
    if (typeof origPopulate === "function") app._populateCompass = function () {
      var c = this._currentContextTemplate;
      if (c && c.compassCtrl) return origPopulate.apply(this, arguments);
    };
    origSdNotice = messages && messages.TimedSbn_SDCardStatus;
    if (typeof origSdNotice === "function") messages.TimedSbn_SDCardStatus = function (msg) {
      var p = msg && msg.params && msg.params.payload;
      if (p && p.status === "Invalid" && takeoverKey("navigation")) { logMsg("stock nav card notice dropped"); return; }
      return origSdNotice.apply(this, arguments);
    };
    logMsg("emnavi patched");
  }
  function patchInitApp(framework) {
    var orig = framework._initApp;
    patchEmnavi(framework._appInstances && framework._appInstances.emnavi);
    if (typeof orig !== "function" || framework.__rvpInitPatched) return;
    framework.__rvpInitPatched = true;
    framework._initApp = function (uiaId) {
      var r = orig.apply(this, arguments);
      if (uiaId === "emnavi") patchEmnavi(this._appInstances && this._appInstances.emnavi);
      return r;
    };
  }
  // Close on ANY screen change. A screen change is a context change of the focused app, or a new
  // app on top of the focus stack. Apps off the stack change contexts in the background (contacts
  // after a phone import, any app parking itself in "Idle") and leave the screen as it is.
  function patchContextChange(framework) {
    if (framework.__rvpCtxPatched) return;
    var orig = framework._contextChange, origStack = framework._focusStackChange, lastCtx = {};
    if (typeof orig !== "function") { logMsg("no _contextChange to wrap"); return; }
    framework.__rvpCtxPatched = true;
    function focusedApp() { var s = framework._focusStack; return s && s.length && s[0] ? s[0].id : null; }
    function screenChanged(uiaId, ctxtId) {
      if (active || pendingKey) { try { closeOverlay(); } catch (e) {} }
      fire("screen", { uiaId: uiaId, ctxtId: ctxtId });
    }
    framework._contextChange = function (change) {
      var focused = focusedApp();
      // emnavi hosts the takeover (see patchEmnavi): its context changes keep the overlay
      if (change && change.uiaId === "emnavi" && takeoverKey("navigation") && !stockCompass) return orig.apply(this, arguments);
      if (change && change.ctxtId !== "Idle") {
        lastCtx[change.uiaId] = change.ctxtId;
        if (!focused || change.uiaId === focused) screenChanged(change.uiaId, change.ctxtId);   // (no focus stack yet: every change counts)
      }
      return orig.apply(this, arguments);
    };
    if (typeof origStack !== "function") return;
    framework._focusStackChange = function () {
      var before = focusedApp(), result = origStack.apply(this, arguments), after = focusedApp();
      if (after && before && after !== before && !(after === "emnavi" && takeoverKey("navigation") && !stockCompass)) screenChanged(after, lastCtx[after]);
      return result;
    };
  }

  // ---- scroll: one pending Y, one frame apply ------------------------------
  function nextFrame(fn) {
    if (window.requestAnimationFrame) window.requestAnimationFrame(fn); else setTimeout(fn, 16);
  }
  function setPendingScroll(state, y) {
    state.pendingY = y;
    if (state.queued) return;
    state.queued = true;
    nextFrame(function () {
      state.queued = false;
      if (active !== state || state.pendingY === null) return;
      var max = state.port.scrollHeight - state.port.clientHeight, v = state.pendingY;
      if (v > max) v = max;
      if (v < 0) v = 0;
      state.pendingY = null;
      state.port.scrollTop = v;
    });
  }

  // ---- overlay -------------------------------------------------------------
  // chrome "statusbar": a transparent full-screen layer under the stock status bar (z-index 9),
  // stock screen content hidden so a native surface below Opera shows through. The bar gets
  // a transparent background and its Home button; while a notification is on it, its stock
  // background comes back. Everything is restored on close.
  function overrideOwn(obj, name, value, saved) {
    saved.push([name, obj.hasOwnProperty(name), obj[name]]);
    obj[name] = value;
  }
  function buildSbOverlay(entry, key, app) {
    var state = { key: key, app: app, pendingY: null, queued: false, timer: null, slot: null, port: null };
    var overlay = document.createElement("div");
    overlay.id = "rvp-overlay";
    var overlayStyle = overlay.style;
    overlayStyle.position = "fixed"; overlayStyle.left = "0"; overlayStyle.top = "0"; overlayStyle.right = "0"; overlayStyle.bottom = "0";
    overlayStyle.zIndex = "9"; overlayStyle.background = "transparent"; overlayStyle.overflow = "hidden";
    var host = document.createElement("div");
    var hostStyle = host.style;
    hostStyle.position = "absolute"; hostStyle.left = "0"; hostStyle.right = "0"; hostStyle.top = STATUSBAR_H + "px"; hostStyle.bottom = "0";
    overlay.appendChild(host);
    document.body.appendChild(overlay);
    state.overlay = overlay; state.host = host;

    var css = document.createElement("style");
    css.id = "rvp-chrome-sb";
    css.textContent = STATUSBAR_HIDE_CSS;
    (document.head || document.body).appendChild(css);

    var statusBar = null, saved = [], stockBg, homeShown;
    try { statusBar = window.framework.common.statusBar || null; } catch (e) { statusBar = null; }
    if (!statusBar) logMsg("no stock status bar: statusbar chrome without it", key);
    if (statusBar) {
      stockBg = statusBar.divElt.style.background || "";
      homeShown = statusBar.homeBtn.divElt.style.display !== "none";
      var origSetSbn = statusBar.setSbnDisplayed, origHomeSelected = statusBar._homeBtnSelected;
      overrideOwn(statusBar, "setSbnDisplayed", function (flag) {
        statusBar.divElt.style.background = flag === true ? stockBg : "transparent";
        return origSetSbn.apply(this, arguments);
      }, saved);
      overrideOwn(statusBar, "_homeBtnSelected", function () {
        if (active === state) closeOverlay();
        return origHomeSelected.apply(this, arguments);
      }, saved);
      statusBar.divElt.style.background = "transparent";
      statusBar.showHomeBtn(true);
    }
    state.sb = statusBar;
    state.restore = function () {
      var i, x;
      if (css.parentNode) css.parentNode.removeChild(css);
      if (!statusBar) return;
      for (i = saved.length - 1; i >= 0; i--) {
        x = saved[i];
        if (x[1]) statusBar[x[0]] = x[2]; else delete statusBar[x[0]];
      }
      statusBar.divElt.style.background = stockBg;
      statusBar.showHomeBtn(homeShown);
    };
    return state;
  }

  function buildOverlay(entry, key, app) {
    if (entry.chrome === "statusbar") return buildSbOverlay(entry, key, app);
    var state = { key: key, app: app, pendingY: null, queued: false, timer: null };
    var overlay = document.createElement("div");
    overlay.id = "rvp-overlay";
    var overlayStyle = overlay.style;
    overlayStyle.position = "fixed"; overlayStyle.left = "0"; overlayStyle.top = "0"; overlayStyle.right = "0"; overlayStyle.bottom = "0";
    // overflow:hidden => no scrollbar on the fixed 800x480 screen
    overlayStyle.zIndex = "99999"; overlayStyle.background = "#000"; overlayStyle.overflow = "hidden";
    document.body.appendChild(overlay);
    state.overlay = overlay;
    buildHeader(state, entry, overlay);

    // scroll area below the header; the app draws into host (host.parentNode = viewport)
    var port = document.createElement("div");
    var portStyle = port.style;
    portStyle.position = "absolute"; portStyle.left = "0"; portStyle.right = "0"; portStyle.top = HEADER_H + "px"; portStyle.bottom = "0"; portStyle.overflow = "hidden";
    var host = document.createElement("div");
    port.appendChild(host);
    overlay.appendChild(port);
    state.port = port; state.host = host;
    bindDragScroll(state, overlay, port, host);
    return state;
  }

  // OWN header (non-scrolling sibling of the scrollport): title, headerSlot, clock, back
  function buildHeader(state, entry, overlay) {
    var header = document.createElement("div");
    var headerStyle = header.style;
    headerStyle.position = "absolute"; headerStyle.left = "0"; headerStyle.top = "0"; headerStyle.right = "0"; headerStyle.height = HEADER_H + "px";
    headerStyle.background = "#000"; headerStyle.borderBottom = "1px solid #1c1c1c"; headerStyle.zIndex = "2";
    var title = document.createElement("span");
    title.id = "rvp-inj-title";
    title.textContent = entry.label;
    var titleStyle = title.style;
    titleStyle.position = "absolute"; titleStyle.left = "60px"; titleStyle.top = "0"; titleStyle.lineHeight = HEADER_H + "px";   // 60px: room for the app's burger
    titleStyle.color = "#fff"; titleStyle.fontSize = "22px";
    var slot = document.createElement("span");
    slot.id = "rvp-sdk-slot";
    var slotStyle = slot.style;
    slotStyle.position = "absolute"; slotStyle.right = "140px"; slotStyle.top = "0"; slotStyle.height = HEADER_H + "px"; slotStyle.lineHeight = HEADER_H + "px";
    slotStyle.color = "#fff"; slotStyle.fontSize = "18px";
    var clock = document.createElement("span");
    var clockStyle = clock.style;
    clockStyle.position = "absolute"; clockStyle.right = "64px"; clockStyle.top = "0"; clockStyle.lineHeight = HEADER_H + "px";   // 64px: room for the back button
    clockStyle.color = "#fff"; clockStyle.fontSize = "22px";
    var back = document.createElement("span");
    back.id = "rvp-sdk-back";
    // rounded-square back glyph; evenodd cuts the arrow out of the square
    back.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28" style="display:block;margin:10px 14px;fill:#FFFFFF" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="M16.19 2H7.81C4.17 2 2 4.17 2 7.81V16.18C2 19.83 4.17 22 7.81 22H16.18C19.82 22 21.99 19.83 21.99 16.19V7.81C22 4.17 19.83 2 16.19 2ZM13.92 16.13H9C8.59 16.13 8.25 15.79 8.25 15.38C8.25 14.97 8.59 14.63 9 14.63H13.92C15.2 14.63 16.25 13.59 16.25 12.3C16.25 11.01 15.21 9.97 13.92 9.97H8.85L9.11 10.23C9.4 10.53 9.4 11 9.1 11.3C8.95 11.45 8.76 11.52 8.57 11.52C8.38 11.52 8.19 11.45 8.04 11.3L6.47 9.72C6.18 9.43 6.18 8.95 6.47 8.66L8.04 7.09C8.33 6.8 8.81 6.8 9.1 7.09C9.39 7.38 9.39 7.86 9.1 8.15L8.77 8.48H13.92C16.03 8.48 17.75 10.2 17.75 12.31C17.75 14.42 16.03 16.13 13.92 16.13Z"/></svg>';
    var backStyle = back.style;
    backStyle.position = "absolute"; backStyle.right = "0"; backStyle.top = "0"; backStyle.width = "56px"; backStyle.height = HEADER_H + "px";
    backStyle.lineHeight = HEADER_H + "px"; backStyle.textAlign = "center"; backStyle.color = "#fff"; backStyle.fontSize = "26px";
    back.onclick = function () { if (active === state) overlayKey(state, { key: 8, phase: "down" }); };
    header.appendChild(title); header.appendChild(slot); header.appendChild(clock); header.appendChild(back);
    function pad2(num) { return (num < 10 ? "0" : "") + num; }
    function tickClock() { try { var d = new Date(); clock.textContent = pad2(d.getHours()) + ":" + pad2(d.getMinutes()); } catch (e) {} }
    tickClock(); state.timer = setInterval(tickClock, 15000);   // note: minutes only, 15s poll is plenty
    overlay.appendChild(header);
    state.title = title; state.slot = slot;
  }

  // finger/mouse drag scroll. The embedded Opera delivers a finger drag as MOUSE
  // events, not touch, so bind BOTH. The SDK is the one scroll owner: drag sets the
  // pending Y and the shared per-frame apply scrolls the port (apps use ctx.scrollTo).
  // The release is bound on the overlay: a finger that slides off the scrollport
  // (onto the header) still ends the drag.
  // A move threshold keeps taps clicking; a capture-phase click swallows the click
  // that ends a real drag. note: 1:1 drag, no flick momentum.
  function bindDragScroll(state, overlay, port, host) {
    var lastY = 0, startY = 0, startTop = 0, dragging = false, dragDistance = 0;
    function dragPos(e) { return (e.touches && e.touches[0]) ? e.touches[0].clientY : e.clientY; }
    function dragDown(e) {
      dragging = true; dragDistance = 0; lastY = startY = dragPos(e);
      startTop = state.pendingY !== null ? state.pendingY : port.scrollTop;
      // flag the content for the whole drag so a CSS :not(.rvp-dragging) hover gate stops matching
      if (host.className.indexOf("rvp-dragging") < 0) host.className += " rvp-dragging";
    }
    function dragMove(e) {
      if (!dragging) return;
      var y = dragPos(e); dragDistance += Math.abs(lastY - y); lastY = y;
      setPendingScroll(state, startTop + (startY - y));
      if (dragDistance > 5 && e.preventDefault) e.preventDefault();
    }
    function dragEnd() {
      if (!dragging) return;
      dragging = false;
      host.className = host.className.replace(/\s*rvp-dragging\b/g, "");
    }
    port.addEventListener("touchstart", dragDown, false);
    port.addEventListener("touchmove", dragMove, false);
    overlay.addEventListener("touchend", dragEnd, false);
    port.addEventListener("mousedown", dragDown, false);
    port.addEventListener("mousemove", dragMove, false);
    overlay.addEventListener("mouseup", dragEnd, false);
    port.addEventListener("click", function (e) {
      if (dragDistance > 8) { if (e.preventDefault) e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); dragDistance = 0; }
    }, true);
  }

  // A tap on a stock button that steals the knob focus (the status bar back button an app shows)
  // takes the focus from the screen under the overlay, and closing the overlay changes no screen
  // that would hand it back: the Home menu then shows no focused coin and the knob drives a hidden
  // button. Note a steal while the overlay is open, and give the focus back to the screen on close.
  function watchFocus(state) {
    var common;
    try { common = window.framework.common; } catch (e) { common = null; }
    if (!common || typeof common.stealFocus !== "function") return;
    var hadOwn = common.hasOwnProperty("stealFocus"), orig = common.stealFocus;
    common.stealFocus = function () {
      if (active === state) state.stolen = true;
      return orig.apply(this, arguments);
    };
    state.unwatchFocus = function () {
      if (hadOwn) common.stealFocus = orig; else delete common.stealFocus;
      if (!state.stolen) return;
      var template = common._cachedTemplate, leftBtn = common.leftBtn, remoteUiBtn = common.statusBar && common.statusBar.remoteUiBtn;
      if (leftBtn && leftBtn.btnInstance && leftBtn.btnInstance.hasFocus) leftBtn.handleControllerEvent("lostFocus");
      else if (remoteUiBtn && remoteUiBtn.hasFocus) common.statusBar.handleControllerEvent("lostFocus");
      if (template && template.handleControllerEvent) template.handleControllerEvent("acceptFocusInit");
    };
  }

  function openOverlay(entry, key, app) {
    var state = buildOverlay(entry, key, app);
    active = state;
    watchFocus(state);
    var ctx = {
      root: state.host,
      assets: entry.base,
      headerSlot: state.slot,
      setTitle: function (t) {
        if (state.title) state.title.textContent = t;
        else if (state.sb) { try { state.sb.setAppName(t); } catch (e) {} }
      },
      onKey: function (fn) { state.keyFn = typeof fn === "function" ? fn : null; },
      close: function () { if (active === state) closeOverlay(); },
      scrollTo: function (y) { if (active === state && state.port) setPendingScroll(state, y); }
    };
    try { app.open(ctx); }   // its return value is not used: the SDK owns drag scrolling
    catch (e) { fail(key, "open", e); closeOverlay(true); return; }
    logMsg("overlay opened " + key);
  }

  // key order steps 2 and 4 for an open overlay; returns whether the app consumed it
  function overlayKey(state, evt) {
    var used = false;
    if (state.keyFn) {
      try { used = state.keyFn(evt) === true; }
      catch (e) { fail(state.key, "onKey", e); state.keyFn = null; if (active === state) closeOverlay(true); }
    }
    if (!used && evt.key === 8 && evt.phase === "down" && active === state) closeOverlay();
    return used;
  }
  // stock Multicontroller acts on keyup, so swallow an up iff we swallowed its down
  var swallowedDowns = {};
  function swallow(e) {
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  }
  function onKeyEvent(e, phase) {
    var key = e.keyCode || e.which, state, used = false;
    fire("key", { key: key, phase: phase });
    state = active;
    if (state) used = overlayKey(state, { key: key, phase: phase });   // step 4 (back closes) happens inside, after the app had its say
    if (phase === "up") {
      if (swallowedDowns[key]) { delete swallowedDowns[key]; swallow(e); }
    } else if (state && (used || KNOB_KEYS[key])) { swallowedDowns[key] = 1; swallow(e); }
  }
  function patchKeys() {
    window.addEventListener("keydown", function (e) { onKeyEvent(e, "down"); }, true);
    window.addEventListener("keyup", function (e) { onKeyEvent(e, "up"); }, true);
    // a keyup that went elsewhere (focus lost) never comes: forget the swallowed downs
    window.addEventListener("blur", function () { swallowedDowns = {}; }, true);
  }

  function closeOverlay(quiet) {
    pendingKey = null;
    var state = active;
    if (!state) return;
    active = null;
    swallowedDowns = {};   // a down whose up never comes would eat a later stock up of that code
    if (state.app && state.app.close) { try { state.app.close(); } catch (e) { if (!quiet) fail(state.key, "close", e); } }
    if (state.timer) { try { clearInterval(state.timer); } catch (e2) {} state.timer = null; }
    if (state.slot) state.slot.innerHTML = "";
    if (state.restore) { try { state.restore(); } catch (e3) { logMsg("statusbar restore failed: " + e3, state.key); } }
    if (state.overlay.parentNode) state.overlay.parentNode.removeChild(state.overlay);
    if (state.unwatchFocus) { try { state.unwatchFocus(); } catch (e4) { logMsg("focus return failed: " + e4, state.key); } }
    if (!quiet) logMsg("overlay closed " + state.key);
  }

  function openKey(key) {
    if (disabled[key]) { logMsg("disabled, not opening", key); return; }
    closeOverlay();   // only one overlay at a time
    var entry = findEntry(key);
    if (!entry) { logMsg("unknown app " + key); return; }
    if (registered[key]) { openOverlay(entry, key, registered[key]); return; }
    pendingKey = key;
    loadScript(entry.base + entry.main, function () {
      if (pendingKey !== key) return;   // closed/superseded while loading
      pendingKey = null;
      if (!registered[key]) { storeReport(key, "main loaded but did not call RevisedHMI.register"); logMsg(key + ": main loaded but did not call RevisedHMI.register"); return; }
      storeReport(key, null);
      openOverlay(entry, key, registered[key]);
    }, function () {
      if (pendingKey === key) pendingKey = null;
      storeReport(key, "FAILED to load " + entry.base + entry.main);
      logMsg(key + ": FAILED to load " + entry.base + entry.main);
    });
  }

  // the store's own page: did its UI load (confirms or rolls back a store update in trial).
  // Once per page life; the daemon ignores it when no trial is armed.
  var storeReported = false;
  function storeReport(key, err) {
    var daemon = window.__rvpDaemon;
    if (storeReported || key !== FALLBACK.pkg + "/" + FALLBACK.id || !daemon) return;
    storeReported = true;
    try { daemon.send(err ? { control: "store", action: "ui-bad", value: { error: err } } : { control: "store", action: "ui-ok" }); } catch (e) {}
  }

  // ---- on-demand services (daemon WS via the injector's __rvpDaemon) ---------
  var claims = {}, svcState = {}, svcHandlers = [], svcSubscribed = false;   // claims: "pkg/name" -> {pkg,name}
  function svcSend(action, claim) {
    var daemon = window.__rvpDaemon;
    if (daemon) { try { daemon.send({ control: "service", action: action, value: { pkg: claim.pkg, name: claim.name } }); } catch (e) {} }
  }
  function svcFrame(msg) {
    var i, handler;
    if (!msg) return;
    if (msg.t === "catalog") { for (i in claims) if (claims.hasOwnProperty(i)) svcSend("start", claims[i]); }   // new WS: claims are gone daemon-side
    else if (msg.t === "service") {
      if (!msg.error) svcState[msg.name] = msg.state;   // an error frame has no state: keep the last known
      var handlers = svcHandlers.slice(0);   // a listener may unsubscribe while we dispatch
      for (i = 0; i < handlers.length; i++) {
        handler = handlers[i];
        if (handler.name !== msg.name) continue;
        try { handler.fn(msg.error ? { error: msg.error } : { state: msg.state }); } catch (e) { logMsg("service listener threw: " + e); }
      }
    }
  }
  // pkg = part of the caller's key before "/": the open app, else the optional 2nd arg
  function service(name, key) {
    var ownerKey = key || (active && active.key) || "", claim = { pkg: ownerKey.split("/")[0], name: name }, claimId = claim.pkg + "/" + name;
    if (!claim.pkg) logMsg("service(\"" + name + "\"): no app open and no key given, the daemon will refuse it");
    if (!svcSubscribed && window.__rvpDaemon) { svcSubscribed = true; window.__rvpDaemon.onFrame(svcFrame); }
    return {
      start: function () { claims[claimId] = claim; svcSend("start", claim); },
      stop: function () { delete claims[claimId]; svcSend("stop", claim); },
      state: function () { return svcState[name] || "unknown"; },
      // returns an unsubscribe function: an app that subscribes on every open calls it when it closes
      on: function (ev, fn) {
        if (ev !== "state" || typeof fn !== "function") return function () {};
        var h = { name: name, fn: fn };
        svcHandlers.push(h);
        return function () { for (var i = 0; i < svcHandlers.length; i++) if (svcHandlers[i] === h) { svcHandlers.splice(i, 1); return; } };
      }
    };
  }

  window.RevisedHMI = {
    apiVersion: 1,
    register: function (key, app) { registered[key] = app; },
    open: openKey,
    service: service,
    stockCompass: function (on) { stockCompass = !!on; },
    log: function (m, key) { logMsg(m, key || (active && active.key)); },   // untagged with no key and no overlay
    on: function (name, fn) {
      if (!listeners[name] || typeof fn !== "function") return;
      if (name === "ready" && readyFired) { fireReadyLate(fn); return; }   // late subscriber (listen:true main loads async)
      listeners[name].push(fn);
    }
  };
  function fireReadyLate(fn) { try { fn({}); } catch (e) { logMsg("ready listener threw: " + e); } }

  // ---- bootstrap -----------------------------------------------------------
  loadScript(REGISTRY_SRC, consumeRegistry, function () {
    loadScript(REGISTRY_SRC_V1, consumeRegistry, function () { logMsg("registry.js not loaded, store row only"); consumeRegistry(); });
  });
  waitFor(function () { return window.framework && window.framework.sendEventToMmui ? window.framework : null; },
    function (fw) { patchSendEvent(fw); patchContextChange(fw); patchInitApp(fw); patchKeys(); frameworkPatched = true; maybeReady(); });
  // the system app owns the Applications / Entertainment menus (framework.getAppInstance, see injector)
  waitFor(function () {
    try {
      var app = (window.framework && window.framework.getAppInstance) ? window.framework.getAppInstance("system") : null;
      return (app && typeof app._buildApplicationsDataList === "function") ? app : null;
    } catch (e) { return null; }
  }, patchSystemApp);
})();
