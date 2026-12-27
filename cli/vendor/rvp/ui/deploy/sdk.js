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
  var listeners = { key: [], screen: [], ready: [], home: [] };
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
    var loaded = {}, homeMains = homeDecl.concat(layoutDecl);
    for (i = 0; i < entries.length; i++) {
      entry = entries[i];
      if (entry.listen) { loaded[entry.base + entry.main] = true; loadMain(entry); }
    }
    // widget and layout mains: each distinct file once (several widgets may share one)
    for (i = 0; i < homeMains.length; i++) {
      entry = homeMains[i];
      if (!loaded[entry.base + entry.main]) { loaded[entry.base + entry.main] = true; loadMain(entry); }
    }
    fire("ready", {});
  }

  function loadMain(en) {
    loadScript(en.base + en.main, null, function () { logMsg("FAILED to load " + en.base + en.main, en.pkg + "/" + en.id); });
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
    // registry v2; a v1 registry has none of these
    homeDecl = o && o.home && o.home.length !== undefined ? o.home.slice(0) : [];
    layoutDecl = o && o.layouts && o.layouts.length !== undefined ? o.layouts.slice(0) : [];
    paletteDecl = o && o.palette && typeof o.palette === "object" ? o.palette : null;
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
  var CAMERA = "backupparking", RESUME_MS = 500, interrupted = null;   // see screenChanged
  function patchContextChange(framework) {
    if (framework.__rvpCtxPatched) return;
    var orig = framework._contextChange, origStack = framework._focusStackChange, lastCtx = {};
    if (typeof orig !== "function") { logMsg("no _contextChange to wrap"); return; }
    framework.__rvpCtxPatched = true;
    function focusedApp() { var s = framework._focusStack; return s && s.length && s[0] ? s[0].id : null; }
    // The reverse camera (stock backupparking) interrupts the screen and gives it back when it ends:
    // the app it closed opens again once that screen is back (debounced: MMUI may restore the app
    // and its context in more than one message). Any other screen in between drops the reopen.
    var screen = null, resumeTimer = null;
    function screenChanged(uiaId, ctxtId) {
      var open = active ? active.key : pendingKey;
      if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
      if (uiaId === CAMERA) { if (open && !interrupted) interrupted = { key: open, back: screen }; }
      else if (interrupted && !(interrupted.back && interrupted.back.uiaId === uiaId && interrupted.back.ctxtId === ctxtId)) interrupted = null;
      if (active || pendingKey) { try { closeOverlay(); } catch (e) {} }
      if (uiaId !== CAMERA) screen = { uiaId: uiaId, ctxtId: ctxtId };
      if (interrupted && uiaId !== CAMERA) resumeTimer = setTimeout(function () {
        var key = interrupted && interrupted.key;
        resumeTimer = null; interrupted = null;
        if (key && !active && !pendingKey) { logMsg("reopened after the reverse camera", key); openKey(key); }
      }, RESUME_MS);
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
  // The app name in the stock bar. An app over a stock screen changes no context, so no stock code
  // writes the name again when the app closes: set() keeps the stock name, restore() puts it back,
  // unless the system has written another one meanwhile.
  function sbName(statusBar) {
    var stock = null, own = null;
    function read() { var d = statusBar._appNameDiv; return [d.textContent, d.style.backgroundImage]; }
    function isOwn(now) { return own !== null && now[0] === own[0] && now[1] === own[1]; }
    return {
      set: function (t) {
        var now = read();
        if (!isOwn(now)) stock = now;
        statusBar.setAppName(t);
        own = read();
      },
      restore: function () {
        if (!isOwn(read())) return;
        statusBar._appNameDiv.textContent = stock[0];
        statusBar._appNameDiv.style.backgroundImage = stock[1];
      }
    };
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
    if (statusBar) state.sbName = sbName(statusBar);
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
      state.sbName.restore();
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
    // the HMI's time: MMUI sends it as local time, zone and daylight saving included (the Linux clock runs in UTC)
    function tickClock() {
      try {
        var ms = window.framework.common.getCurrentTime(), d = new Date(ms), h = d.getHours();
        var h12 = window.framework.localize.getTimeFormat() === "12hrs";
        clock.textContent = ms > 0 ? (h12 ? h % 12 || 12 : pad2(h)) + ":" + pad2(d.getMinutes()) : "";
      } catch (e) {}
    }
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
        else if (state.sbName) { try { state.sbName.set(t); } catch (e) {} }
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
    interrupted = null;   // an app opened by other means: nothing to reopen any more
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

  // ---- Home API: palette ------------------------------------------------------
  var homeDecl = [], layoutDecl = [], paletteDecl = null;   // from the registry, in registry order
  var PALETTE_RED = { accent: "#E11218", accentDark: "#900B0F", accentLight: "#F03A3F", accentDeep: "#5A070A", focus: "#FF2A30", glow: "#B50E13" };
  // a fresh object each call: callers may not change what the next one sees
  function palette() {
    var out = {}, role;
    for (role in PALETTE_RED) if (PALETTE_RED.hasOwnProperty(role))
      out[role] = paletteDecl && typeof paletteDecl[role] === "string" ? paletteDecl[role] : PALETTE_RED[role];
    return out;
  }

  // ---- Home API: data topics ---------------------------------------------------
  // topic -> {impl, subs: [{fn, key}], has, value, started, dead}
  var topics = {};
  function topicOf(name) {
    return topics[name] || (topics[name] = { impl: null, subs: [], has: false, value: null, started: false, dead: false });
  }
  function killProvider(t, name, what, err) {
    t.dead = true; t.started = false;
    logMsg("data provider \"" + name + "\" " + what + " threw, disabled: " + err);
    deliver(t, name, null);   // its subscribers get "no data"
  }
  function deliver(t, name, value) {
    var list = t.subs.slice(0), i;
    t.has = true; t.value = value;
    for (i = 0; i < list.length; i++) {
      if (t.subs.indexOf(list[i]) < 0) continue;   // dropped earlier in this loop (its widget restarted or gave up)
      try { list[i].fn(value); }
      catch (e) {
        dropSub(t, name, list[i]);
        // a widget's subscriber: handled as a throw of that widget
        if (list[i].fail) list[i].fail("data subscriber of \"" + name + "\"", e);
        else logMsg("data subscriber of \"" + name + "\" threw, removed: " + e);
      }
    }
  }
  function startTopic(t, name) {
    if (!t.impl || t.started || t.dead || !t.subs.length) return;
    t.started = true;
    var impl = t.impl;
    try { impl.start(function (value) { if (t.started && t.impl === impl) deliver(t, name, value === undefined ? null : value); }); }
    catch (e) { killProvider(t, name, "start", e); }
  }
  function dropSub(t, name, sub) {
    var i = t.subs.indexOf(sub);
    if (i < 0) return;
    t.subs.splice(i, 1);
    if (t.subs.length || !t.started) return;
    t.started = false;
    try { if (t.impl.stop) t.impl.stop(); } catch (e) { killProvider(t, name, "stop", e); }
  }
  function provide(name, impl) {
    var t = topicOf(name);
    if (t.impl) { logMsg("data topic \"" + name + "\" already has a provider, ignored"); return; }
    if (!impl || typeof impl.start !== "function") { logMsg("data topic \"" + name + "\": provider without start, ignored"); return; }
    t.impl = impl;
    startTopic(t, name);
  }
  // a topic nobody provides stays silent; the last value is replayed at once
  // onFail: the widget's handler for a throw of fn
  function subscribe(name, fn, onFail) {
    var t = topicOf(name), sub = { fn: fn, fail: onFail };
    if (typeof fn !== "function") return function () {};
    t.subs.push(sub);
    if (t.has) {
      try { fn(t.value); }
      catch (e) {
        dropSub(t, name, sub);
        if (onFail) onFail("data subscriber of \"" + name + "\"", e);
        else logMsg("data subscriber of \"" + name + "\" threw, removed: " + e);
        return function () {};
      }
    }
    startTopic(t, name);
    return function () { dropSub(t, name, sub); };
  }

  // ---- Home API: widgets and layouts ---------------------------------------------
  var widgetImpls = {}, layoutImpls = {};   // key -> impl, only keys declared in the registry
  var mountedLayout = null;                 // key of the mounted layout, or null
  function declOf(list, key) {
    var i;
    for (i = 0; i < list.length; i++) if (list[i].pkg + "/" + list[i].id === key) return list[i];
    return null;
  }
  function registerHome(list, impls, what, key, impl) {
    if (!declOf(list, key)) { logMsg(what + " not declared in the registry, ignored", key); return; }
    if (!impl || disabled[key]) return;
    impls[key] = impl;
    fire("home", {});
  }
  // package code of a widget or layout threw: disable the key for the session and tell the host
  function homeFail(key, what, err) { fail(key, what, err); fire("home", {}); }
  function hasShape(decl, shape) { var i; for (i = 0; i < decl.sizes.length; i++) if (decl.sizes[i] === shape) return true; return false; }
  // A widget that throws is restarted in place, up to RESTARTS times a session. Then it gives up:
  // a line widget is dropped; a card keeps its place and shows "<title> cannot start".
  var RESTARTS = 3, fails = {}, live = {};   // key -> throws this session; key -> mounted instances
  function gaveUp(key) { return fails[key] > RESTARTS; }
  function shownAs(key, shape) { return !disabled[key] || (gaveUp(key) && shape !== "line"); }
  function cannotStart(el, title) {
    var d = document.createElement("div");
    el.innerHTML = "";
    if (!el.style.position || el.style.position === "static") el.style.position = "relative";
    d.style.cssText = "position:absolute; left:12px; right:12px; top:50%; margin-top:-10px; text-align:center; " +
      "color:#888888; font-size:16px; line-height:20px";
    d.textContent = title + " cannot start";
    el.appendChild(d);
  }
  function widgetsFor(shape) {
    var out = [], i, d, key;
    for (i = 0; i < homeDecl.length; i++) {
      d = homeDecl[i]; key = d.pkg + "/" + d.id;
      if (widgetImpls[key] && shownAs(key, shape) && d.sizes && hasShape(d, shape)) out.push({ key: key, title: d.title, coin: d.coin, sizes: d.sizes.slice(0) });
    }
    return out;
  }
  function mountWidget(key, el, shape) {
    var impl = widgetImpls[key], decl = declOf(homeDecl, key);
    if (!impl || !decl || !shownAs(key, shape)) return null;
    var avail = true, availFns = [], offs = [], dead = false, broken = false, shown = false, run = 0, title = decl.title;
    var inst = { giveUp: giveUp };
    function stop() { run++; while (offs.length) offs.pop()(); }
    function unmount() {
      if (dead) return;
      dead = true; stop();
      var list = live[key] || [], i = list.indexOf(inst);
      if (i >= 0) list.splice(i, 1);
    }
    function setAvail(flag) {
      var list, i;
      flag = !!flag;
      if (flag === avail) return;
      avail = flag; list = availFns.slice(0);
      for (i = 0; i < list.length; i++) { try { list[i](avail); } catch (e) { logMsg("onAvailable listener threw: " + e, key); } }
    }
    // the widget gave up: a card shows the note, a line goes
    function giveUp() {
      if (shape === "line") { unmount(); return; }
      stop(); broken = true;
      cannotStart(el, decl.title);
      setAvail(true);
    }
    // a throw of this widget's code: restart it, or give up after RESTARTS restarts
    function failed(what, err) {
      if (dead || broken) return;
      fails[key] = (fails[key] || 0) + 1;
      if (!gaveUp(key)) {
        logMsg(what + " threw, restart " + fails[key] + "/" + RESTARTS + ": " + err, key);
        stop(); el.innerHTML = ""; setAvail(true);
        start();
        return;
      }
      fail(key, what, err);
      var list = (live[key] || []).slice(0), i;
      for (i = 0; i < list.length; i++) list[i].giveUp();
      fire("home", {});
    }
    // run a widget method of the current run
    function guard(what, fn) {
      if (dead || broken || typeof fn !== "function") return false;
      var my = run;
      try { fn.call(impl); return true; } catch (e) { if (my === run) failed(what, e); return false; }
    }
    function start() {
      var my = run;
      function current() { return my === run && !dead && !broken; }   // a restart cuts the old ctx off
      var ctx = {
        root: el, shape: shape, assets: decl.base, palette: palette(),
        lines: function (list) {
          var i, div;
          if (!current()) return;
          el.innerHTML = "";
          for (i = 0; i < list.length; i++) { div = document.createElement("div"); div.textContent = list[i]; el.appendChild(div); }
        },
        title: function (text) { if (current()) title = text; },
        service: function (name) { return service(name, key); },
        available: function (flag) { if (current()) setAvail(flag); },
        data: function (topic, fn) {
          if (!current()) return function () {};
          var off = subscribe(topic, fn, function (what, err) { if (my === run) failed(what, err); });
          offs.push(off);
          return off;
        }
      };
      if (guard("render", function () { impl.render(ctx); }) && my === run && shown) guard("show", impl.show);
    }
    (live[key] || (live[key] = [])).push(inst);
    if (gaveUp(key)) giveUp(); else start();
    if (dead) return null;
    return {
      available: function () { return avail; },
      onAvailable: function (fn) { if (typeof fn === "function") availFns.push(fn); },
      title: function () { return broken ? decl.title : title; },
      show: function () { shown = true; guard("show", impl.show); },
      hide: function () { shown = false; guard("hide", impl.hide); },
      press: function () {
        var i;
        if (dead || broken) return;
        if (typeof impl.press === "function") { guard("press", impl.press); return; }
        // default: the package's first entry with an app row (background entries have none)
        for (i = 0; i < entries.length; i++) if (entries[i].pkg === decl.pkg && (entries[i].section === "applications" || entries[i].section === "entertainment")) { openKey(entries[i].pkg + "/" + entries[i].id); return; }
      },
      unmount: unmount
    };
  }
  function activeLayout() {
    var i, key;
    for (i = 0; i < layoutDecl.length; i++) {
      key = layoutDecl[i].pkg + "/" + layoutDecl[i].id;
      if (layoutImpls[key] && !disabled[key]) return key;
    }
    return null;
  }
  function unmountLayout(quiet) {
    var key = mountedLayout, impl = key && layoutImpls[key];
    mountedLayout = null;
    if (!impl || typeof impl.unmount !== "function") return;
    try { impl.unmount(); } catch (e) { if (!quiet) homeFail(key, "layout unmount", e); }
  }
  function mountLayout(el, opts) {
    var key = activeLayout();
    if (!key) return false;
    unmountLayout();
    opts = opts || {};
    var ctx = { root: el, coins: opts.coins, widgets: widgetsFor, mountWidget: mountWidget, palette: palette(),
      focusUp: opts.focusUp, assets: declOf(layoutDecl, key).base };
    mountedLayout = key;
    try { layoutImpls[key].mount(ctx); return true; }
    catch (e) { unmountLayout(true); homeFail(key, "layout mount", e); return false; }
  }
  function layoutKey(ev) {
    var key = mountedLayout, impl = key && layoutImpls[key];
    if (!impl || typeof impl.key !== "function") return false;
    try { return impl.key(ev) === true; }
    catch (e) { fail(key, "layout key", e); unmountLayout(true); fire("home", {}); return false; }
  }

  window.RevisedHMI = {
    apiVersion: 2,
    register: function (key, app) { registered[key] = app; },
    open: openKey,
    service: service,
    stockCompass: function (on) { stockCompass = !!on; },
    log: function (m, key) { logMsg(m, key || (active && active.key)); },   // untagged with no key and no overlay
    on: function (name, fn) {
      if (!listeners[name] || typeof fn !== "function") return;
      if (name === "ready" && readyFired) { fireReadyLate(fn); return; }   // late subscriber (listen:true main loads async)
      listeners[name].push(fn);
    },
    home: function (key, impl) { registerHome(homeDecl, widgetImpls, "widget", key, impl); },
    layout: function (key, impl) { registerHome(layoutDecl, layoutImpls, "layout", key, impl); },
    palette: palette,
    // the store wrote new settings of a package: a mounted Home reloads them on the "home" event
    settingsApplied: function () { fire("home", {}); },
    provide: provide,
    data: function (topic, fn) { return subscribe(topic, fn, null); },
    // the Home screen host (the Revised skin) drives widgets and the layout through these
    host: {
      widgets: widgetsFor,
      mountWidget: mountWidget,
      layout: activeLayout,
      mountLayout: mountLayout,
      layoutKey: layoutKey,
      unmountLayout: function () { unmountLayout(); }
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
