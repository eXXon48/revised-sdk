/* Revised Store -- on-HMI store renderer (ES5, Opera/Presto ~2012).
 *
 * Built on the proven test-app renderer (controls.testapp-reference.js): same
 * render(host, send) contract, same class-based focus paint, fixed chrome on the
 * overlay. Content: burger + drawer, a screen stack per section (list -> package
 * page -> confirm / Pair), header slot (online, DEV, restart marker), modals.
 *
 * TARGET = 2012 Opera/Presto. Use only what Presto had:
 *   - no flex, no display:table/table-cell, no var(), no calc(), no clip-path;
 *   - no -webkit-* anything; prefix is -o-, then unprefixed (last valid wins);
 *   - gradients 3x: solid fallback -> -o-linear-gradient -> linear-gradient;
 *   - layout = inline-block + vertical-align + position:absolute;
 *   - ES5 only (var, function expressions, no template literals / Promise).
 *
 * Frame (owned by the host: the SDK overlay, or webapp/index.html on the desktop):
 *   overlay 800x480
 *     header 48px  (title, headerSlot, clock, back)  <- we add the burger on top
 *     scrollport top:48 bottom:0 overflow:hidden   <- `host.parentNode` = viewport
 *       host                                       <- render(host) builds content here
 *   Fixed chrome (burger, drawer, scrim, modal) goes on the overlay
 *   (= viewport.parentNode) so it never scrolls.
 *
 * API (global RevisedTestApp -- name kept, the injector calls it):
 *   RevisedTestApp.injectStyles()
 *   RevisedTestApp.render(host, send, opts) -> { teardown, onDaemon, key, keyUp, push, pop }
 *   opts.ctx (SDK): title via ctx.setTitle, header icons into ctx.headerSlot, keys via
 *   ctx.onKey (header back arrives as key 8), scrolling ONLY via ctx.scrollTo (the SDK
 *   owns the scroll + drag loop). Without ctx (desktop webapp): window key listeners
 *   (unless opts.bindKeys === false) and focus scrolling sets the viewport's scrollTop.
 *   send(evt) gets { control, action, value, ts } on every interaction.
 *   onDaemon(frame) takes the daemon's parsed JSON frames: catalog, plan, progress,
 *   result, error, asset, rebooting, pair, pair-done, usb; plus {t:"offline"} from the host when the link
 *   drops. Store actions go out as { control:"store", action, value, ts }.
 */
var RevisedTestApp = (function () {
  "use strict";

  // ---- constants and top bar glyphs -------------------------------------------
  var STYLE_ID = "rvp-store-styles";
  var RESTART_NOTE = "Menu changes appear after an HMI restart";   // design 2a: menus are built at HMI start
  var PINNED = "cmu-re-store";   // the store itself: listed in Apps, never removed here (updates: the catalog)
  // rating stars: constant SVG markup only (the HMI font may lack U+2605); no data goes into it
  var STAR_SVG = ' viewBox="0 0 24 24" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';
  var STAR_ON = '<svg class="rvp-star on"' + STAR_SVG, STAR_OFF = '<svg class="rvp-star off"' + STAR_SVG;
  // top bar marker glyphs: Iconsax Bold "refresh-2" (restart) and "receive-square" (website queue), MIT
  var MARK_SVG = '<svg class="rvp-mi" viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg">';
  var ICON_RESTART = MARK_SVG + '<path d="M14.55 22.42c-.33 0-.64-.22-.73-.56-.1-.4.13-.81.53-.92a9.256 9.256 0 006.89-8.95c0-5.1-4.15-9.25-9.25-9.25-4.33 0-7.17 2.53-8.5 4.06h2.94c.41 0 .75.34.75.75s-.32.76-.74.76H2.01c-.07 0-.14-.01-.21-.03a.899.899 0 01-.24-.12.659.659 0 01-.21-.23c-.05-.1-.09-.2-.1-.31V3c0-.41.34-.75.75-.75s.75.34.75.75v2.39C4.38 3.64 7.45 1.25 12 1.25c5.93 0 10.75 4.82 10.75 10.75 0 4.88-3.29 9.16-8.01 10.4-.06.01-.13.02-.19.02zM11.29 22.73c-.02 0-.05 0-.07-.01-1.07-.07-2.12-.31-3.12-.7a.751.751 0 01-.43-.97c.15-.38.59-.58.97-.43.86.34 1.77.54 2.69.61h.01c.4.02.7.36.7.76v.04a.76.76 0 01-.75.7zm-5.51-2.15c-.17 0-.33-.05-.47-.16-.84-.67-1.57-1.46-2.18-2.35a.73.73 0 01.19-1.04.76.76 0 011.04.19c.53.77 1.16 1.45 1.89 2.02.17.14.28.35.28.58 0 .17-.05.34-.16.48-.14.18-.36.28-.59.28zM2.44 15.7c-.33 0-.62-.21-.71-.52-.32-1.03-.48-2.1-.48-3.18 0-.41.34-.75.75-.75s.75.34.75.75c0 .93.14 1.85.41 2.73.02.07.03.15.03.23 0 .33-.21.61-.52.71-.08.02-.15.03-.23.03z"/><path d="M12 16a4 4 0 100-8 4 4 0 000 8z"/></svg>';
  var ICON_QUEUE = MARK_SVG + '<path d="M16.19 2H7.81C4.17 2 2 4.17 2 7.81v8.37C2 19.83 4.17 22 7.81 22h8.37c3.64 0 5.81-2.17 5.81-5.81V7.81C22 4.17 19.83 2 16.19 2zm-7.72 8.98c.29-.29.77-.29 1.06 0l1.72 1.72V6.51c0-.41.34-.75.75-.75s.75.34.75.75v6.19l1.72-1.72c.29-.29.77-.29 1.06 0 .29.29.29.77 0 1.06l-3 3a.776.776 0 01-.53.22.753.753 0 01-.53-.22l-3-3a.754.754 0 010-1.06zm9.77 6.24c-2.01.67-4.12 1.01-6.24 1.01s-4.23-.34-6.24-1.01a.753.753 0 01-.47-.95c.13-.39.55-.61.95-.47 3.72 1.24 7.81 1.24 11.53 0 .39-.13.82.08.95.47.12.4-.09.82-.48.95z"/></svg>';
  // store online indicator: Iconsax Bold "wifi-square", MIT; viewBox cropped to the square so it matches the 24px markers
  var ICON_ONLINE = '<svg viewBox="2 2 20 20" width="24" height="24" xmlns="http://www.w3.org/2000/svg"><path d="M16.19 2H7.81C4.17 2 2 4.17 2 7.81v8.37C2 19.83 4.17 22 7.81 22h8.37c3.64 0 5.81-2.17 5.81-5.81V7.81C22 4.17 19.83 2 16.19 2Zm-1.4 14.6c-.15.19-.37.29-.59.29-.16 0-.32-.05-.46-.16-1.06-.82-2.43-.82-3.49 0-.33.25-.8.19-1.05-.13-.25-.33-.19-.8.13-1.05a4.296 4.296 0 0 1 5.32 0c.34.25.4.72.14 1.05ZM17 13.51c-.15.19-.37.29-.59.29-.16 0-.32-.05-.46-.16-2.4-1.85-5.49-1.85-7.89 0a.751.751 0 1 1-.93-1.18c2.95-2.28 6.77-2.28 9.72 0 .34.25.4.72.15 1.05Zm1.59-3.09c-.15.19-.37.29-.59.29-.16 0-.32-.05-.46-.16-3.37-2.6-7.72-2.6-11.08 0-.33.25-.8.19-1.05-.13-.25-.33-.19-.8.13-1.05 3.92-3.03 8.99-3.03 12.92 0 .33.25.39.72.13 1.05Z"/></svg>';
  // a row of `of` stars, the first round(v) filled
  function stars(value, count) {
    var row = el("span", "rvp-strow"), filled = Math.round(Number(value)) || 0, html = "", i;
    for (i = 0; i < count; i++) html += i < filled ? STAR_ON : STAR_OFF;
    row.innerHTML = html;
    return row;
  }

  // ---- content: icon glyphs, drawer menu, label tables ---------------------------
  var ICONS = {
    // menu + back: rounded-square glyphs (evenodd cuts the lines out of the square)
    menu: '<path fill-rule="evenodd" d="M16.19 2H7.81C4.17 2 2 4.17 2 7.81V16.18C2 19.83 4.17 22 7.81 22H16.18C19.82 22 21.99 19.83 21.99 16.19V7.81C22 4.17 19.83 2 16.19 2ZM17 17.25H7C6.59 17.25 6.25 16.91 6.25 16.5C6.25 16.09 6.59 15.75 7 15.75H17C17.41 15.75 17.75 16.09 17.75 16.5C17.75 16.91 17.41 17.25 17 17.25ZM17 12.75H7C6.59 12.75 6.25 12.41 6.25 12C6.25 11.59 6.59 11.25 7 11.25H17C17.41 11.25 17.75 11.59 17.75 12C17.75 12.41 17.41 12.75 17 12.75ZM17 8.25H7C6.59 8.25 6.25 7.91 6.25 7.5C6.25 7.09 6.59 6.75 7 6.75H17C17.41 6.75 17.75 7.09 17.75 7.5C17.75 7.91 17.41 8.25 17 8.25Z"/>',
    // dots: burger glyph while the drawer is open (256-unit source scaled into 24)
    dots: '<g transform="scale(0.09375)"><path d="M128,28A100,100,0,1,0,228,128,100.11332,100.11332,0,0,0,128,28Zm0,192a92,92,0,1,1,92-92A92.10416,92.10416,0,0,1,128,220Zm8-92a8,8,0,1,1-8-8A8.00917,8.00917,0,0,1,136,128Zm0,48a8,8,0,1,1-8-8A8.00917,8.00917,0,0,1,136,176Zm0-96a8,8,0,1,1-8-8A8.00917,8.00917,0,0,1,136,80Z"/></g>',
    back: '<path fill-rule="evenodd" d="M16.19 2H7.81C4.17 2 2 4.17 2 7.81V16.18C2 19.83 4.17 22 7.81 22H16.18C19.82 22 21.99 19.83 21.99 16.19V7.81C22 4.17 19.83 2 16.19 2ZM13.92 16.13H9C8.59 16.13 8.25 15.79 8.25 15.38C8.25 14.97 8.59 14.63 9 14.63H13.92C15.2 14.63 16.25 13.59 16.25 12.3C16.25 11.01 15.21 9.97 13.92 9.97H8.85L9.11 10.23C9.4 10.53 9.4 11 9.1 11.3C8.95 11.45 8.76 11.52 8.57 11.52C8.38 11.52 8.19 11.45 8.04 11.3L6.47 9.72C6.18 9.43 6.18 8.95 6.47 8.66L8.04 7.09C8.33 6.8 8.81 6.8 9.1 7.09C9.39 7.38 9.39 7.86 9.1 8.15L8.77 8.48H13.92C16.03 8.48 17.75 10.2 17.75 12.31C17.75 14.42 16.03 16.13 13.92 16.13Z"/>',
    home: '<path d="M12 3L2 11h3v9h5v-6h4v6h5v-9h3z"/>',
    apps: '<path d="M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z"/>',
    mods: '<path d="M19.4 13a7.5 7.5 0 000-2l2.1-1.6-2-3.5-2.5 1a7 7 0 00-1.7-1L15 3h-4l-.4 2.6a7 7 0 00-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 000 2l-2.1 1.6 2 3.5 2.5-1a7 7 0 001.7 1L11 21h4l.4-2.6a7 7 0 001.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 110-7 3.5 3.5 0 010 7z"/>',
    skin: '<path d="M12 3a9 9 0 000 18c1 0 1.5-.7 1.5-1.5 0-.4-.2-.8-.4-1-.3-.3-.4-.6-.4-1 0-.8.7-1.5 1.5-1.5H16a5 5 0 005-5c0-4.4-4-8-9-8zM6.5 12a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm3-4a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm5 0a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm3 4a1.5 1.5 0 110-3 1.5 1.5 0 010 3z"/>',
    user: '<path d="M12 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zm0 2c-4 0-8 2-8 5v2h16v-2c0-3-4-5-8-5z"/>',
    down: '<path d="M7 10l5 5 5-5z"/>',
    up: '<path d="M7 14l5-5 5 5z"/>',
    x: '<path d="M19 6.4L17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/>',
    // card state icons (svgrepo glyphs): installed / update / unsigned; stroke colour from CSS
    info: '<path fill="none" stroke-width="1.5" stroke-linecap="round" d="M12 17V11"/><circle cx="12" cy="8" r="1"/>' +
      '<path fill="none" stroke-width="1.5" d="M2 12C2 7.29 2 4.93 3.46 3.46 4.93 2 7.29 2 12 2c4.71 0 7.07 0 8.54 1.46C22 4.93 22 7.29 22 12c0 4.71 0 7.07-1.46 8.54C19.07 22 16.71 22 12 22c-4.71 0-7.07 0-8.54-1.46C2 19.07 2 16.71 2 12z"/>',
    upd: '<g transform="scale(1.2632) translate(1.5 0)"><path d="M5.857 3.882v3.341a1.03 1.03 0 0 1-2.058 0v-.97a5.401 5.401 0 0 0-1.032 2.27 1.03 1.03 0 1 1-2.02-.395A7.462 7.462 0 0 1 2.235 4.91h-.748a1.03 1.03 0 1 1 0-2.058h3.34a1.03 1.03 0 0 1 1.03 1.03zm-3.25 9.237a1.028 1.028 0 0 1-1.358-.523 7.497 7.497 0 0 1-.37-1.036 1.03 1.03 0 1 1 1.983-.55 5.474 5.474 0 0 0 .269.751 1.029 1.029 0 0 1-.524 1.358zm2.905 2.439a1.028 1.028 0 0 1-1.42.322 7.522 7.522 0 0 1-.885-.652 1.03 1.03 0 0 1 1.34-1.563 5.435 5.435 0 0 0 .643.473 1.03 1.03 0 0 1 .322 1.42zm3.68.438a1.03 1.03 0 0 1-1.014 1.044h-.106a7.488 7.488 0 0 1-.811-.044 1.03 1.03 0 0 1 .224-2.046 5.41 5.41 0 0 0 .664.031h.014a1.03 1.03 0 0 1 1.03 1.015zm.034-12.847a1.03 1.03 0 0 1-1.029 1.01h-.033a1.03 1.03 0 0 1 .017-2.06h.017l.019.001a1.03 1.03 0 0 1 1.009 1.05zm3.236 11.25a1.029 1.029 0 0 1-.3 1.425 7.477 7.477 0 0 1-.797.453 1.03 1.03 0 1 1-.905-1.849 5.479 5.479 0 0 0 .578-.328 1.03 1.03 0 0 1 1.424.3zM10.475 3.504a1.029 1.029 0 0 1 1.41-.359l.018.011a1.03 1.03 0 1 1-1.06 1.764l-.01-.006a1.029 1.029 0 0 1-.358-1.41zm4.26 9.445a7.5 7.5 0 0 1-.315.56 1.03 1.03 0 1 1-1.749-1.086 5.01 5.01 0 0 0 .228-.405 1.03 1.03 0 1 1 1.836.93zm-1.959-6.052a1.03 1.03 0 0 1 1.79-1.016l.008.013a1.03 1.03 0 1 1-1.79 1.017zm2.764 2.487a9.327 9.327 0 0 1 0 .366 1.03 1.03 0 0 1-1.029 1.005h-.025A1.03 1.03 0 0 1 13.482 9.7a4.625 4.625 0 0 0 0-.266 1.03 1.03 0 0 1 1.003-1.055h.026a1.03 1.03 0 0 1 1.029 1.004z"/></g>',
    warn: '<g fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><path d="M12 9v4M12 17h.01"/></g>',
    pkg:  '<path d="M12 2L3 7v10l9 5 9-5V7zm0 2.3L18.6 8 12 11.7 5.4 8zM5 9.7l6 3.4v6.6l-6-3.4zm8 10v-6.6l6-3.4v6.6z"/>'
  };
  function svg(name) {
    return '<svg class="rvp-i" viewBox="0 0 24 24" width="24" height="24" xmlns="http://www.w3.org/2000/svg">' +
      (ICONS[name] || "") + "</svg>";
  }

  var MENU = [
    { key: "Home", ic: "home" },
    { key: "Apps", ic: "apps" },
    { key: "SysMods", ic: "mods" },
    { key: "Skins", ic: "skin" },
    { key: "Developer", ic: "mods", dev: true },   // only while catalog.devmode
    { key: "Account", ic: "user" }
  ];
  var SSH_PKG = "cmu-re-dev-ssh";
  var TW_OFF = "Tripwire is OFF: if this package breaks boot, only a reflash recovers the unit.";
  // catalog `category` -> section; unknown/empty (installed, gone from the catalog) is a system mod:
  // Apps holds only what the catalog files there
  var SECTION_OF = { "Apps": "Apps", "System mods": "SysMods", "Skins": "Skins" };
  var PERM_WORDS = { audio: "Audio", input: "Input", "system-dbus": "System bus" };
  var STAGE = { download: "Downloading", verify: "Verifying", apply: "Installing", revert: "Removing" };

  // ---- styles -------------------------------------------------------------------
  var FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
  var RED = "background:#B50E13;background:-o-linear-gradient(top,#E11218,#900B0F);background:linear-gradient(to bottom,#E11218,#900B0F);";
  var CSS =
    ".rvp-testapp{" + FONT + "background:#000;color:#E0E0E0;}" +
    ".rvp-testapp *,.rvp-chrome,.rvp-chrome *{box-sizing:border-box;margin:0;padding:0;}" +
    ".rvp-chrome{" + FONT + "color:#E0E0E0;}" +
    ".rvp-i{display:block;width:24px;height:24px;fill:#FFFFFF;}" +
    /* header buttons, sit on top of the host header (z-index 2) */
    ".rvp-hbtn{position:absolute;top:0;width:52px;height:48px;z-index:3;cursor:pointer;}" +
    ".rvp-hbtn .rvp-i{position:absolute;left:12px;top:10px;width:28px;height:28px;}" +
    ".rvp-burger{left:0;}" +
    ".rvp-hback{right:0;}" +
    /* header slot: online dot, DEV, restart marker (inline, the host positions the slot) */
    ".rvp-slot{position:absolute;right:60px;top:0;height:48px;line-height:48px;z-index:3;}" +
    ".rvp-online{display:inline-block;vertical-align:middle;width:24px;height:24px;margin:0 6px;fill:#5A5A5A;}" +
    ".rvp-online svg{display:block;}" +
    ".rvp-online.on{fill:#2ECC40;}" +
    ".rvp-dev,.rvp-pend{display:inline-block;vertical-align:middle;height:24px;line-height:22px;padding:0 8px;margin:0 6px;border-radius:4px;font-size:13px;font-weight:600;}" +
    ".rvp-dev{color:#FFD23F;border:1px solid #FFD23F;}" +
    ".rvp-pend{color:#FFFFFF;border:1px solid #F03A3F;cursor:pointer;" + RED + "}" +
    ".rvp-mark{padding:0 6px;}" +
    ".rvp-mi{display:inline-block;vertical-align:middle;width:16px;height:16px;fill:#FFFFFF;margin-top:-2px;}" +
    ".rvp-mn{display:inline-block;vertical-align:middle;margin-left:5px;}" +
    /* list + cards: text in flow, icon + badge absolute (no table) */
    ".rvp-list{padding:12px 16px 16px;}" +
    ".rvp-card{position:relative;min-height:72px;margin:0 0 10px;padding:14px 130px 14px 72px;background:#141414;border:1px solid #1C1C1C;border-radius:6px;cursor:pointer;}" +
    ".rvp-ico{position:absolute;left:14px;top:50%;margin-top:-22px;width:44px;height:44px;border-radius:10px;background:#1E1E1E;border:1px solid #2A2A2A;overflow:hidden;}" +
    ".rvp-ico .rvp-i{position:absolute;left:9px;top:9px;fill:#DCDCDC;}" +
    ".rvp-img{display:block;width:100%;height:100%;}" +
    ".rvp-grey{background:#3A3A3A;}" +
    ".rvp-nm{font-size:18px;color:#FFFFFF;line-height:24px;}" +
    ".rvp-sub{font-size:13px;color:#8A8A8A;margin-top:4px;white-space:nowrap;overflow:hidden;-o-text-overflow:ellipsis;text-overflow:ellipsis;}" +
    ".rvp-sub.rvp-err{color:#E05050;white-space:normal;}" +
    ".rvp-badge{position:absolute;right:14px;top:14px;height:22px;line-height:20px;padding:0 8px;border-radius:4px;font-size:12px;font-weight:600;color:#FFFFFF;border:1px solid #F03A3F;" + RED + "}" +
    ".rvp-bi{position:absolute;right:16px;top:50%;margin-top:-16px;}" +
    ".rvp-bi .rvp-i{width:32px;height:32px;}" +
    ".rvp-bi-info .rvp-i{fill:#9A9A9A;stroke:#9A9A9A;}" +
    ".rvp-bi-upd .rvp-i{fill:#FF2A30;}" +
    ".rvp-bi-warn .rvp-i{stroke:#FFC400;}" +
    ".rvp-chips{margin:0 0 10px;}" +
    ".rvp-chips .rvp-btn{height:32px;line-height:30px;padding:0 16px;font-size:14px;margin-right:8px;}" +
    ".rvp-strow{display:inline-block;vertical-align:middle;height:14px;line-height:14px;margin:0 4px;}" +
    ".rvp-star{display:inline-block;vertical-align:top;width:14px;height:14px;margin-right:1px;}" +
    ".rvp-star.on{fill:#E11218;}" +
    ".rvp-star.off{fill:none;stroke:#5A5A5A;stroke-width:2;}" +
    /* progress bar under the subtitle; fill width = stage % */
    ".rvp-bar{position:absolute;left:72px;right:130px;bottom:8px;height:4px;background:#2A2A2A;border-radius:2px;overflow:hidden;}" +
    ".rvp-fill{height:4px;width:0;background:#F03A3F;}" +
    ".rvp-pgbox{position:relative;margin:14px 0;height:40px;}" +
    ".rvp-pgbox .rvp-bar{left:0;right:0;bottom:4px;}" +
    ".rvp-msg{margin:0 0 10px;padding:10px 14px;font-size:14px;line-height:20px;color:#E05050;background:#1A0708;border:1px solid #3A0C0E;border-radius:6px;}" +
    ".rvp-empty{padding:48px 16px;text-align:center;color:#8A8A8A;font-size:15px;}" +
    /* pane (home / account / confirm / pair) */
    ".rvp-pane{padding:32px 24px;}" +
    ".rvp-h1{font-size:26px;color:#FFFFFF;margin-bottom:10px;}" +
    ".rvp-h2{font-size:18px;color:#FFFFFF;margin:8px 0;}" +
    ".rvp-p{font-size:15px;color:#8A8A8A;line-height:22px;margin-bottom:6px;}" +
    ".rvp-li{font-size:17px;color:#FFFFFF;line-height:28px;}" +
    ".rvp-li.rvp-err{color:#E05050;}" +
    ".rvp-news{margin:0 0 10px;padding:10px 14px;background:#141414;border:1px solid #1C1C1C;border-radius:6px;}" +
    ".rvp-hero{padding:96px 24px 0;text-align:center;}" +
    /* Home tiles, three per row: cover = first screenshot at the 800x480 screen shape, else the icon on a dark band */
    ".rvp-tiles{margin:0 0 6px;}" +
    ".rvp-tile{position:relative;display:inline-block;vertical-align:top;width:246px;margin:0 12px 12px 0;background:#141414;border:1px solid #1C1C1C;border-radius:8px;overflow:hidden;cursor:pointer;}" +
    ".rvp-tile.rvp-r{margin-right:0;}" +
    ".rvp-cover{position:relative;height:148px;background:#0B0B0B;border-bottom:1px solid #1C1C1C;overflow:hidden;}" +
    ".rvp-cover .rvp-ico{left:50%;top:50%;margin:-28px 0 0 -28px;width:56px;height:56px;border-radius:14px;}" +
    ".rvp-cover .rvp-ico .rvp-i{left:12px;top:12px;width:32px;height:32px;}" +
    ".rvp-cat{position:absolute;left:8px;top:8px;padding:2px 7px;border-radius:9px;background:#000000;color:#FFFFFF;font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;opacity:0.75;}" +
    ".rvp-betatag{left:auto;right:8px;background:#E11218;opacity:1;}" +   // beta chip, top right of the cover
    ".rvp-card .rvp-paidbadge{top:6px;}" +   // clears the state icon at the right of a card
    ".rvp-paidtag{left:auto;right:8px;top:auto;bottom:8px;opacity:1;}" +   // purchased / unverified chip, bottom right of the cover
    ".rvp-tbody{position:relative;min-height:36px;padding:10px 10px 10px 56px;}" +
    ".rvp-tbody .rvp-ico{left:10px;top:10px;margin-top:0;width:36px;height:36px;border-radius:8px;}" +
    ".rvp-tbody .rvp-ico .rvp-i{left:6px;top:6px;}" +
    ".rvp-tbody .rvp-nm{font-size:16px;line-height:20px;}" +
    ".rvp-tbody .rvp-bi{right:6px;top:8px;margin-top:0;}" +
    ".rvp-tbody .rvp-nm{padding-right:34px;white-space:nowrap;overflow:hidden;-o-text-overflow:ellipsis;text-overflow:ellipsis;}" +
    ".rvp-hero .rvp-h1{font-size:28px;}" +
    ".rvp-hero .rvp-p{margin:12px 0 36px;}" +
    ".rvp-hero .rvp-btn{height:60px;line-height:58px;padding:0 56px;font-size:19px;margin:0;}" +
    /* Pair screen (design/pair-qr-mockup.html): screen y minus the 48px header */
    ".rvp-pair{position:relative;width:800px;height:432px;background:#0C0C0C;overflow:hidden;}" +
    ".rvp-qr{position:absolute;left:0;top:0;width:800px;height:432px;}" +
    ".rvp-pt{position:absolute;left:440px;right:16px;white-space:nowrap;overflow:hidden;}" +
    ".rvp-pt1{top:64px;line-height:36px;font-size:30px;font-weight:bold;color:#FFFFFF;}" +
    ".rvp-pt2{top:112px;line-height:24px;font-size:18px;color:#8A8A8A;}" +
    ".rvp-pt3{top:138px;line-height:24px;font-size:18px;color:#8A8A8A;}" +
    ".rvp-purl{top:172px;line-height:24px;font-size:18px;color:#E0E0E0;}" +
    ".rvp-pbox{position:absolute;left:440px;top:214px;width:300px;height:64px;background:#2A2A2A;border-radius:10px;}" +
    ".rvp-plab{position:absolute;left:18px;top:11px;line-height:18px;font-size:14px;color:#8A8A8A;}" +
    ".rvp-pcode{position:absolute;left:18px;top:30px;line-height:34px;font-size:30px;font-weight:bold;font-family:monospace;color:#FFFFFF;}" +
    ".rvp-pexp{top:302px;line-height:20px;font-size:16px;color:#8A8A8A;}" +
    ".rvp-phint{top:363px;line-height:18px;font-size:14px;color:#5A5A5A;}" +
    /* package page */
    ".rvp-page{padding:16px 24px 24px;}" +
    ".rvp-btns{margin:14px 0;}" +
    ".rvp-btn{display:inline-block;vertical-align:middle;margin-right:12px;height:42px;line-height:40px;padding:0 24px;border-radius:5px;font-size:15px;font-weight:600;color:#FFFFFF;border:1px solid #F03A3F;cursor:pointer;" + RED + "}" +
    ".rvp-btn.ghost{background:#1C1C1C;border:1px solid #444444;color:#CFCFCF;}" +
    ".rvp-cfg{padding:16px 20px;border-bottom:1px solid #2A2C33;font-size:16px;line-height:22px;color:#FFFFFF;cursor:pointer;}" +
    ".rvp-cfgval{float:right;color:#8A94A6;}" +
    ".rvp-sw{position:relative;width:48px;height:26px;margin:-2px 0;border:1px solid #8A94A6;border-radius:13px;}" +   // border-box: 46x24 inside
    ".rvp-swk{position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:9px;background:#8A94A6;}" +
    ".rvp-sw.on{border-color:#F03A3F;background:#E11218;}" +
    ".rvp-sw.on .rvp-swk{left:25px;background:#FFFFFF;}" +
    ".rvp-rng{position:relative;height:6px;margin:16px 10px 6px;border-radius:3px;background:#3A3D46;}" +
    ".rvp-rngf{height:6px;border-radius:3px;background:#E11218;}" +
    ".rvp-rngk{position:absolute;top:-6px;width:18px;height:18px;margin-left:-9px;border-radius:9px;background:#FFFFFF;}" +
    ".rvp-cfg.rvp-edit .rvp-rng,.rvp-cfg.rvp-edit .rvp-rngf{height:10px;border-radius:5px;}" +   // edit mode: thick track
    ".rvp-cfg.rvp-edit .rvp-rngk{top:-10px;width:24px;height:24px;margin-left:-15px;border-radius:15px;border:3px solid #E11218;}" +
    ".rvp-num{margin:-6px 0;}" +
    ".rvp-numb,.rvp-numv{display:inline-block;height:32px;line-height:32px;border:1px solid #3A3D46;text-align:center;color:#FFFFFF;}" +
    ".rvp-numb{width:36px;background:#1A1C22;font-weight:600;}" +
    ".rvp-numb:first-child{border-radius:5px 0 0 5px;}" +
    ".rvp-numb:last-child{border-radius:0 5px 5px 0;}" +
    ".rvp-numv{width:48px;border-left:0;border-right:0;background:#000000;}" +
    ".rvp-cfg.rvp-edit .rvp-numv{border-color:#E11218;}" +
    ".rvp-off{margin:0 20px 16px;padding:4px 16px 12px;border:1px solid #3A3D46;border-radius:5px;}" +
    ".rvp-offl{margin:4px 0 0 22px;padding:0;color:#FFFFFF;font-size:15px;line-height:24px;}" +
    ".rvp-cfg.dis{opacity:0.4;cursor:default;}" +
    ".rvp-optsz{margin-left:10px;font-size:16px;color:#888888;}" +
    ".rvp-cfg.rvp-edit{border-left:4px solid #E11218;padding-left:16px;}" +
    ".rvp-cfg.rvp-edit .rvp-cfgval{color:#FFFFFF;font-weight:600;}" +
    ".rvp-btn.dis{background:#1C1C1C;border:1px solid #2A2A2A;color:#5A5A5A;cursor:default;}" +
    ".rvp-dtrack{position:relative;height:46px;margin:14px 0;border:1px solid #444444;border-radius:5px;background:#1C1C1C;}" +
    ".rvp-dlabel{text-align:center;line-height:46px;font-size:15px;color:#CFCFCF;}" +
    ".rvp-dhandle{position:absolute;left:0;top:0;width:70px;height:46px;z-index:1;border-radius:5px;" + RED + "}" +
    ".rvp-line{font-size:15px;color:#CFCFCF;line-height:24px;margin:6px 0;}" +
    ".rvp-more{color:#FF2A30;cursor:pointer;padding:2px 4px;}" +
    ".rvp-shots{position:relative;margin:12px 0;white-space:nowrap;}" +
    ".rvp-shot{display:inline-block;vertical-align:top;width:232px;height:130px;margin-right:12px;background:#1E1E1E;border:1px solid #2A2A2A;overflow:hidden;cursor:pointer;}" +
    ".rvp-shot.rvp-grey{background:#3A3A3A;}" +
    ".rvp-cnt{position:absolute;right:8px;bottom:20px;font-size:13px;color:#FFFFFF;}" +
    /* accordion: ui-kit mzd-accordion (framed group, gradient headers, red bar on the open one) */
    ".rvp-accs{margin:16px 0;border:1px solid #2A2C33;border-radius:4px;overflow:hidden;}" +
    ".rvp-acci{border-bottom:1px solid #2A2C33;}" +
    ".rvp-acci:last-child{border-bottom:0;}" +
    ".rvp-acc{position:relative;padding:16px 52px 16px 20px;font-size:16px;font-weight:500;line-height:22px;color:#FFFFFF;cursor:pointer;" +
      "background:#232429;background:-o-linear-gradient(top,#2A2C33,#1C1D21);background:linear-gradient(to bottom,#2A2C33,#1C1D21);}" +
    ".rvp-acci.open .rvp-acc{border-left:4px solid #E11218;padding-left:16px;}" +
    ".rvp-acc .rvp-i{position:absolute;right:16px;top:15px;}" +
    ".rvp-accb{padding:20px;background:#000000;color:#8A94A6;line-height:24px;}" +
    ".rvp-chg{font-size:14px;color:#8A8A8A;line-height:22px;}" +
    /* package page, store-listing style: title + author + stats left, big icon right */
    ".rvp-phead{position:relative;min-height:112px;padding:0 130px 0 0;}" +
    ".rvp-phead .rvp-ico{left:auto;right:0;top:0;margin-top:0;width:112px;height:112px;border-radius:24px;}" +
    ".rvp-phead .rvp-ico .rvp-i{left:28px;top:28px;width:56px;height:56px;}" +
    ".rvp-ptitle{font-size:30px;line-height:38px;color:#FFFFFF;}" +
    ".rvp-pauth{font-size:15px;line-height:22px;color:#F03A3F;margin-top:4px;}" +
    ".rvp-stats{margin-top:14px;white-space:nowrap;}" +
    ".rvp-stat{display:inline-block;vertical-align:top;padding:0 18px;border-left:1px solid #2A2A2A;text-align:center;}" +
    ".rvp-stat.first{padding-left:0;border-left:0;text-align:left;}" +
    ".rvp-stv{font-size:16px;line-height:22px;color:#FFFFFF;}" +
    ".rvp-stv .rvp-star{margin-left:3px;vertical-align:middle;}" +
    ".rvp-rbtn{height:36px;line-height:34px;padding:0 14px;margin:4px 0 0 6px;vertical-align:top;font-size:14px;}" +
    ".rvp-rbtn .rvp-strow{margin:0;}" +
    ".rvp-stl{font-size:13px;line-height:18px;color:#8A8A8A;}" +
    /* drawer + scrim (modal, fixed) */
    ".rvp-scrim,.rvp-mscrim{position:absolute;left:0;right:0;top:48px;bottom:0;background:#000000;opacity:0.5;z-index:4;display:none;}" +
    ".rvp-draw{position:absolute;left:0;top:48px;bottom:0;width:280px;background:#0D0D0D;border-right:1px solid #2A2A2A;z-index:5;display:none;}" +
    ".rvp-mscrim{z-index:6;opacity:0.7;}" +
    ".rvp-modal{position:absolute;left:140px;right:140px;top:100px;padding:24px;background:#141414;border:1px solid #3A0C0E;border-radius:8px;z-index:7;display:none;}" +
    ".rvp-on{display:block;}" +
    ".rvp-mshot{left:40px;right:40px;top:58px;padding:0;background:#000000;border:0;border-radius:0;}" +
    ".rvp-mshot .rvp-shots,.rvp-mshot .rvp-shot{display:block;width:720px;height:405px;margin:0 auto;}" +
    ".rvp-mshot .rvp-shots.rvp-focus{outline:0;box-shadow:none;}" +
    ".rvp-mshot .rvp-cnt{bottom:8px;}" +
    ".rvp-mx{position:absolute;right:8px;top:8px;width:44px;height:44px;border-radius:22px;background:#000000;opacity:0.7;cursor:pointer;}" +
    ".rvp-mx .rvp-i{margin:10px;}" +
    ".rvp-mrate{left:210px;right:210px;top:150px;padding:24px 0;text-align:center;}" +
    ".rvp-pstar{display:inline-block;width:60px;height:60px;margin:0 6px;cursor:pointer;}" +
    ".rvp-pstar .rvp-star{width:60px;height:60px;margin:0;}" +
    ".rvp-pstar.rvp-focus{outline:0;box-shadow:none;}" +
    ".rvp-ditem{position:relative;height:56px;line-height:56px;padding:0 18px 0 54px;font-size:18px;color:#E8E8E8;border-bottom:1px solid #141414;border-left:4px solid #0D0D0D;cursor:pointer;}" +
    ".rvp-ditem .rvp-i{position:absolute;left:18px;top:16px;fill:#9A9A9A;}" +
    ".rvp-ditem.act{background:#1A0708;border-left:4px solid #E11218;}" +
    ".rvp-ditem.act .rvp-i{fill:#FFFFFF;}" +
    /* knob focus ring: the only visible focus */
    ".rvp-focus{outline:1px solid #FF2A30;outline-offset:-1px;box-shadow:0 0 20px #B50E13;}" +
    /* accordion header: no red frame, a lighter header gradient marks the knob focus */
    ".rvp-acc.rvp-focus{outline:0;box-shadow:none;background:#44464F;background:-o-linear-gradient(top,#50525C,#383A42);background:linear-gradient(to bottom,#50525C,#383A42);}" +
    /* while the SDK drags the scrollport: no shadows -> cheap per-frame raster */
    ".rvp-dragging *{box-shadow:none !important;text-shadow:none !important;}";

  // accent family of the stock red look -> palette role; an older SDK without palette() keeps the reds.
  // The extra tints (second group) are replaced only when the palette differs from the red default of their role,
  // so the stock red look renders exactly as before.
  var RED_ROLES = { E11218: "accent", "900B0F": "accentDark", F03A3F: "accentLight", "5A070A": "accentDeep", FF2A30: "focus", B50E13: "glow" };
  var RED_TINTS = { FF2A2A: "focus", "9E0000": "accentDark", "3A0C0E": "accentDeep", "1A0708": "accentDeep" };
  var RED_DEFAULT = { accent: "#E11218", accentDark: "#900B0F", accentLight: "#F03A3F", accentDeep: "#5A070A", focus: "#FF2A30", glow: "#B50E13" };
  function recolor(text) {
    var hmi = window.RevisedHMI, pal = hmi && hmi.palette ? hmi.palette() : null, role;
    if (!pal) return text;
    return text.replace(/#(E11218|900B0F|F03A3F|5A070A|FF2A30|B50E13|FF2A2A|9E0000|3A0C0E|1A0708)/gi, function (m, hex) {
      hex = hex.toUpperCase();
      role = RED_ROLES[hex];
      if (!role) {
        role = RED_TINTS[hex];
        if (!pal[role] || pal[role].toUpperCase() === RED_DEFAULT[role]) return m;
      }
      return pal[role] || m;
    });
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.type = "text/css";
    style.appendChild(document.createTextNode(recolor(CSS)));
    (document.head || document.getElementsByTagName("head")[0] || document.body).appendChild(style);
  }

  // ---- DOM helpers ------------------------------------------------------------------
  // all catalog text goes in as a text node, never as markup
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.appendChild(document.createTextNode(String(text)));
    return node;
  }

  // slide-to-confirm: drag the handle to >= 90% of the track, release -> onAgree once; else snaps back.
  // No rvp-act class: the knob never focuses it. Mouse events only (touch arrives as mouse on the HMI).
  function dragGate(label, onAgree) {
    var track = el("div", "rvp-dtrack"), handle = track.appendChild(el("div", "rvp-dhandle")), startX = 0, startLeft = 0, agreed = false;
    var pendingLeft = 0, timer = null;
    track.appendChild(el("div", "rvp-dlabel", label));
    function maxLeft() { return track.offsetWidth - handle.offsetWidth; }
    // Presto does not repaint per mousemove while the button is held (same paint-bound queue
    // as the overlay scroll): move only stores the X, one 40 ms timer paints the handle.
    function paintHandle() { handle.style.left = pendingLeft + "px"; }
    function stop() {
      document.removeEventListener("mousemove", move, false);
      document.removeEventListener("mouseup", release, false);
      if (timer) { clearInterval(timer); timer = null; }
    }
    // the modal was closed / re-rendered mid-drag: drop the drag, never agree for a gone track
    function move(e) {
      if (!track.parentNode) { stop(); return; }
      pendingLeft = Math.max(0, Math.min(maxLeft(), startLeft + e.clientX - startX));
    }
    function release() {
      var left = pendingLeft;
      stop();
      if (!track.parentNode) return;
      if (!agreed && maxLeft() > 0 && left >= 0.9 * maxLeft()) { agreed = true; paintHandle(); onAgree(); }
      else { pendingLeft = 0; paintHandle(); }
    }
    handle.onmousedown = function (e) {
      startX = e.clientX; startLeft = pendingLeft;
      document.addEventListener("mousemove", move, false);
      document.addEventListener("mouseup", release, false);
      if (!timer) timer = setInterval(paintHandle, 40);
      if (e.preventDefault) e.preventDefault();
    };
    return track;
  }

  // ---- Pair badge: QR style "A3 tachometer" (design/pair-qr-mockup.html) ----
  // rows = daemon `pair.qr` ("1" = dark). Canvas = the 800x432 content under the 48px header,
  // so screen y 269 -> 221. Runs the 1.4 s startup animation on setTimeout (no rAF in Presto);
  // returns stop(). Rounded squares: arc() corners + lineTo, NEVER arcTo (Presto 12 garbage).
  var PAIR_BG = "#0C0C0C";
  function drawQr(canvas, rows) {
    var ctx2d = canvas.getContext ? canvas.getContext("2d") : null;
    if (!ctx2d || !rows.length) return function () {};
    var PI = Math.PI, size = rows.length, CENTER_X = 220, CENTER_Y = 269 - 48, RADIUS = 175, gridSize = Math.ceil(size * 1.42) + 4;
    if ((gridSize - size) % 2) gridSize++;
    var cell = 2 * RADIUS / gridSize, margin = (gridSize - size) / 2, gridX = CENTER_X - RADIUS, gridY = CENTER_Y - RADIUS;
    var logoFrom = Math.floor(size / 2) - 4, logoTo = Math.floor(size / 2) + 4, seed = 7, dots = [], DIAL_START = PI * 0.75, DIAL_SWEEP = PI * 1.5;
    var EYES = [[0, 0], [0, size - 7], [size - 7, 0]], row, col, x, y, dist, codeRow, codeCol, redGradient, timer = null, startedAt;
    function random() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    function isEyeModule(row, col) { return (row < 7 && col < 7) || (row < 7 && col >= size - 7) || (row >= size - 7 && col < 7); }
    function roundRect(x, y, width, height, radius) {
      ctx2d.beginPath(); ctx2d.moveTo(x + radius, y);
      ctx2d.lineTo(x + width - radius, y); ctx2d.arc(x + width - radius, y + radius, radius, -PI / 2, 0, false);
      ctx2d.lineTo(x + width, y + height - radius); ctx2d.arc(x + width - radius, y + height - radius, radius, 0, PI / 2, false);
      ctx2d.lineTo(x + radius, y + height); ctx2d.arc(x + radius, y + height - radius, radius, PI / 2, PI, false);
      ctx2d.lineTo(x, y + radius); ctx2d.arc(x + radius, y + radius, radius, PI, PI * 1.5, false);
      ctx2d.closePath(); ctx2d.fill();
    }
    // body dots (dark modules minus eyes and the 9x9 logo box) + decorative dots outside the code + 2-module gap
    for (row = 0; row < gridSize; row++) for (col = 0; col < gridSize; col++) {
      x = gridX + col * cell + cell / 2; y = gridY + row * cell + cell / 2; dist = Math.sqrt((x - CENTER_X) * (x - CENTER_X) + (y - CENTER_Y) * (y - CENTER_Y));
      codeRow = row - margin; codeCol = col - margin;
      if (codeRow >= -2 && codeCol >= -2 && codeRow < size + 2 && codeCol < size + 2) {
        if (codeRow < 0 || codeCol < 0 || codeRow >= size || codeCol >= size) continue;
        if (rows[codeRow].charAt(codeCol) !== "1" || isEyeModule(codeRow, codeCol) || (codeRow >= logoFrom && codeRow <= logoTo && codeCol >= logoFrom && codeCol <= logoTo)) continue;
        dots.push([x, y, dist, 1]);
      } else if (dist < RADIUS - cell * 0.6 && random() < 0.45) dots.push([x, y, dist, 0]);
    }
    redGradient = ctx2d.createLinearGradient(gridX + margin * cell, gridY + margin * cell, gridX + (margin + size) * cell, gridY + (margin + size) * cell);
    redGradient.addColorStop(0, recolor("#FF2A2A")); redGradient.addColorStop(1, recolor("#9E0000"));
    // dark modules (and the decorative dots) appear from the centre outwards
    function drawDots(progress) {
      var reach = progress * (RADIUS * 1.05), i, dot;
      for (i = 0; i < dots.length; i++) {
        dot = dots[i];
        if (dot[2] > reach) continue;
        ctx2d.fillStyle = dot[3] ? redGradient : recolor("#3A0C0E"); ctx2d.beginPath(); ctx2d.arc(dot[0], dot[1], cell * 0.42, 0, 7); ctx2d.fill();
      }
    }
    // the three finder eyes and the centre logo fade in over the second half of the animation
    function drawEyesAndLogo(progress) {
      var i, logoX, logoY, logoSize;
      ctx2d.globalAlpha = Math.min(1, (progress - 0.55) / 0.3);
      for (i = 0; i < EYES.length; i++) {
        x = gridX + (margin + EYES[i][1]) * cell; y = gridY + (margin + EYES[i][0]) * cell;
        ctx2d.fillStyle = redGradient; roundRect(x, y, 7 * cell, 7 * cell, 3.5 * cell);
        ctx2d.fillStyle = PAIR_BG; roundRect(x + cell, y + cell, 5 * cell, 5 * cell, 2.5 * cell);
        ctx2d.fillStyle = redGradient; roundRect(x + 2 * cell, y + 2 * cell, 3 * cell, 3 * cell, 1.5 * cell);
      }
      // note: logo-minimal.svg arc over a bold RE, placeholder until a square badge exists
      logoX = gridX + (margin + logoFrom + 0.5) * cell; logoY = gridY + (margin + logoFrom + 0.5) * cell; logoSize = (logoTo - logoFrom) * cell;
      ctx2d.strokeStyle = recolor("#E11218"); ctx2d.lineWidth = logoSize * 0.06;
      ctx2d.beginPath(); ctx2d.arc(logoX + logoSize / 2, logoY + logoSize * 0.62, logoSize * 0.36, PI * 1.08, PI * 1.92); ctx2d.stroke();
      ctx2d.fillStyle = "#FFFFFF"; ctx2d.font = "bold " + Math.round(logoSize * 0.38) + "px sans-serif";
      ctx2d.textAlign = "center"; ctx2d.textBaseline = "middle"; ctx2d.fillText("RE", logoX + logoSize / 2, logoY + logoSize * 0.62);
      ctx2d.globalAlpha = 1; ctx2d.textAlign = "left";
    }
    // tachometer ring around the code, plus a needle that sweeps 0 -> redline -> 0
    function drawDial(progress) {
      var tick, angle, major, innerR, outerR, needleSweep, needleAngle;
      ctx2d.lineCap = "round";
      for (tick = 0; tick <= 40; tick++) {   // 40 ticks over 270 deg, 32-40 = redline
        angle = DIAL_START + DIAL_SWEEP * tick / 40; major = tick % 5 === 0; innerR = RADIUS + (major ? 10 : 14); outerR = RADIUS + 24;
        ctx2d.strokeStyle = tick >= 32 ? recolor("#E11218") : (major ? "#CFCFCF" : "#5A5A5A"); ctx2d.lineWidth = major ? 3 : 1.5;
        ctx2d.beginPath(); ctx2d.moveTo(CENTER_X + Math.cos(angle) * innerR, CENTER_Y + Math.sin(angle) * innerR); ctx2d.lineTo(CENTER_X + Math.cos(angle) * outerR, CENTER_Y + Math.sin(angle) * outerR); ctx2d.stroke();
      }
      ctx2d.strokeStyle = recolor("#E11218"); ctx2d.lineWidth = 4;
      ctx2d.beginPath(); ctx2d.arc(CENTER_X, CENTER_Y, RADIUS + 28, DIAL_START + DIAL_SWEEP * 0.8, DIAL_START + DIAL_SWEEP); ctx2d.stroke();
      needleSweep = progress < 0.5 ? progress / 0.5 : 1 - (progress - 0.5) / 0.5; needleAngle = DIAL_START + DIAL_SWEEP * Math.max(0, needleSweep);
      ctx2d.strokeStyle = recolor("#FF2A2A"); ctx2d.lineWidth = 3;
      ctx2d.beginPath(); ctx2d.moveTo(CENTER_X + Math.cos(needleAngle) * (RADIUS + 4), CENTER_Y + Math.sin(needleAngle) * (RADIUS + 4)); ctx2d.lineTo(CENTER_X + Math.cos(needleAngle) * (RADIUS + 30), CENTER_Y + Math.sin(needleAngle) * (RADIUS + 30)); ctx2d.stroke();
    }
    // one animation frame; progress runs 0 -> 1 over the 1.4 s startup
    function drawFrame(progress) {
      ctx2d.fillStyle = PAIR_BG; ctx2d.fillRect(0, 0, 800, 432);
      drawDots(progress);
      if (progress > 0.55) drawEyesAndLogo(progress);
      drawDial(progress);
    }
    function run() {
      var progress = Math.min(1, (Date.now() - startedAt) / 1400);
      drawFrame(progress);
      timer = progress < 1 ? setTimeout(run, 33) : null;
    }
    startedAt = Date.now();
    run();
    return function () { if (timer) clearTimeout(timer); timer = null; };
  }

  // ---- render -------------------------------------------------------------------
  function render(container, send, opts) {
    opts = opts || {};
    var ctx = opts.ctx || null;
    var bindKeys = !ctx && opts.bindKeys !== false;   // SDK: keys come through ctx.onKey
    var emit = typeof send === "function" ? send : function () {};
    function fire(control, action, value) {
      emit({ control: control, action: action, value: value, ts: +new Date() });
    }
    function sendStore(action, value) { fire("store", action, value); }

    container.className = (container.className ? container.className + " " : "") + "rvp-testapp";
    container.innerHTML = "";
    // opacity just under 1 makes Presto give the content its own composite layer, so scrolling
    // composites instead of re-rasterizing the gradient-heavy DOM on every frame
    try { container.style.opacity = "0.999"; } catch (e) {}
    var viewport = container.parentNode;                  // scrollport (clips the host)
    var overlay = viewport ? viewport.parentNode : null;    // 800x480 overlay: fixed chrome goes here
    var chromeNodes = [];
    function addChrome(node) { if (overlay) { overlay.appendChild(node); chromeNodes.push(node); } return node; }

    var section = "Home", drawerOpen = false, listFilter = "";
    var stack = [{ kind: "root", idx: -1 }];   // screen stack of the current section; [0] = section root
    var modal = null;        // { kind:"restart", busy, err } | { kind:"rate", name }
    // store state fed by onDaemon
    var catalog = null;          // last catalog frame; null = no daemon -> No catalog yet
    var errors = {};           // name -> error text (red) until a later catalog
    var keepErrors = false;     // a failed result is followed at once by a catalog: let that one keep errs
    var progress = {};           // name -> last progress frame
    var progressNodes = {};           // name -> progress text node of the rendered card / page (in place)
    var planRequest = null;        // { name, op } we sent `plan`/`plan-update` for (frames are broadcast)
    var topMessage = "";         // daemon error / warning / result line on top of the screen
    var queueBusy = false;       // queue-accept / queue-decline sent, the catalog that follows (or that op's error) clears it
    var restartPending = [];        // titles waiting for a head unit restart (catalog.restartPending)
    var sawCatalog = false;      // first catalog of this overlay: a pending restart opens the modal at once
    var postponedQueue = {};          // queue ids put off with Later: no popup for them again while the overlay is open
    var assetFrames = {}, assetRequested = {}, assetWaiters = {};   // "name/kind/i" -> asset frame | asked | nodes waiting for it
    var pairTimers = {};          // Pair screen timers: { stop (badge animation), cd (countdown) }

    // --- fixed chrome ---
    var burger = addChrome(el("div", "rvp-chrome rvp-hbtn rvp-burger"));
    burger.innerHTML = svg("menu");
    var back = null;
    if (!ctx) {   // the SDK header has its own back (arrives as key 8)
      back = addChrome(el("div", "rvp-chrome rvp-hbtn rvp-hback"));
      back.innerHTML = svg("back");
      back.onclick = function () { keyDown(8); };
    }
    var headerSlot = ctx ? ctx.headerSlot : addChrome(el("div", "rvp-chrome rvp-slot"));
    var scrim = addChrome(el("div", "rvp-chrome rvp-scrim"));
    var drawer = addChrome(el("div", "rvp-chrome rvp-draw"));
    var modalScrim = addChrome(el("div", "rvp-chrome rvp-mscrim"));
    var modalBox = addChrome(el("div", "rvp-chrome rvp-modal"));
    var titleEl = ctx ? null : document.getElementById("rvp-inj-title");
    function setTitle(t) { if (ctx) ctx.setTitle(t); else if (titleEl) titleEl.textContent = t; }

    var drawerItems = [], drawerDevMode = null;   // drawDev: devmode the drawer was built for
    function buildDrawer(devMode) {
      drawerDevMode = devMode; drawerItems = []; drawer.innerHTML = "";
      for (var m = 0; m < MENU.length; m++) {
        if (MENU[m].dev && !devMode) continue;
        (function (entry) {
          var row = el("div", "rvp-ditem");
          row.innerHTML = svg(entry.ic);
          row.appendChild(document.createTextNode(entry.key));
          row.onclick = function () { pickSection(entry.key); };
          drawerItems.push({ key: entry.key, node: row });
          drawer.appendChild(row);
        })(MENU[m]);
      }
    }
    buildDrawer(false);

    // --- catalog helpers ---
    function catalogItem(name) {
      var items = catalog && catalog.items || [], i;
      for (i = 0; i < items.length; i++) if (items[i].name === name) return items[i];
      return null;
    }
    function itemTitle(name) { var found = catalogItem(name); return found && found.title || name; }
    function isOnline() { return !!(catalog && catalog.online); }
    function isLinked() { return !!(catalog && catalog.account && catalog.account.linked); }

    // --- screen stack ---
    // Each entry keeps the focus index it had (idx), so popping back restores the knob position.
    function topScreen() { return stack[stack.length - 1]; }
    function push(s) { topScreen().idx = focusIndex; s.idx = -1; stack.push(s); focusIndex = -1; show(true); }
    // key 8: modal, drawer, then the stack; false at a section root (the host closes the overlay)
    function pop() {
      if (modal) { if (!modal.busy) closeModal(); return true; }
      if (drawerOpen) { setDrawer(false); return true; }
      if (stack.length > 1) { leavePair(); stack.pop(); focusIndex = topScreen().idx; show(true); return true; }
      if (restartPending.length) { openRestart(); return true; }   // no leaving the store with a restart pending
      return false;
    }
    function pickSection(sectionKey) {
      leavePair();
      section = sectionKey;
      stack = [{ kind: "root", idx: -1 }];
      fire("menu", "select", sectionKey);
      setDrawer(false);
      focusIndex = -1;
      show(true);
    }
    function setDrawer(open) {
      if (open === drawerOpen) return;
      drawerOpen = open;
      drawer.className = "rvp-chrome rvp-draw" + (open ? " rvp-on" : "");
      burger.innerHTML = svg(open ? "dots" : "menu");
      scrim.className = "rvp-chrome rvp-scrim" + (open ? " rvp-on" : "");
      fire("drawer", open ? "open" : "close", null);
      if (open) { topScreen().idx = focusIndex; for (var i = 0; i < drawerItems.length; i++) if (drawerItems[i].key === section) focusIndex = i; }
      else focusIndex = topScreen().idx;
      paintFocus();
    }
    burger.onclick = function () { setDrawer(!drawerOpen); };
    scrim.onclick = function () { setDrawer(false); };

    // --- store actions --------------------------------------------------------
    function runAction(name, action, value) {
      topMessage = "";
      delete errors[name];
      sendStore(action, value || { name: name });
      show();
    }
    // path = a USB file from the last scan (plan-usb), else a catalog package
    function usbValue(u) { return u.unsigned ? { path: u.path, unsigned: true } : { path: u.path }; }   // unsigned = consent given
    function requestPlan(name, op, u) {
      planRequest = { name: name, op: op };
      topMessage = "";
      delete errors[name];
      if (u) sendStore("plan-usb", usbValue(u));
      else sendStore(op === "update" ? "plan-update" : "plan", { name: name });
      show();
    }
    function openPage(name) { push({ kind: "page", name: name, shot: 0 }); }
    function openConfig(name) {
      var v = catalogItem(name).config.values, c = {}, k;
      for (k in v) c[k] = v[k];
      push({ kind: "config", name: name, vals: c, edit: -1 });
    }
    function openUsbPage(u) { push({ kind: "page", name: u.name, usb: u, shot: 0 }); }
    function openUsb() { push({ kind: "usb", items: null }); sendStore("usb-scan", null); }
    function openPair() { push({ kind: "pair", frame: null, node: null }); sendStore("pair-start", null); }
    function stopPair() {
      if (pairTimers.stop) pairTimers.stop();
      if (pairTimers.cd) clearTimeout(pairTimers.cd);
      pairTimers = {};
    }
    function leavePair() { if (topScreen().kind === "pair") { stopPair(); sendStore("pair-cancel", null); } }
    function setText(node, t) { node.innerHTML = ""; node.appendChild(document.createTextNode(t)); }
    // "Expires in m:ss"; at 0 ask the daemon for a new code (its pair frame restarts all this)
    function countdown(screen, secs) {
      var startedAt = Date.now();
      secs = +secs > 0 ? +secs : 600;   // note: never 0, or expiry would re-ask in a loop
      function tick() {
        var left = secs - Math.floor((Date.now() - startedAt) / 1000);
        pairTimers.cd = null;
        if (left <= 0) { setText(screen.exp, "Expires in 0:00"); sendStore("pair-start", null); return; }
        setText(screen.exp, "Expires in " + Math.floor(left / 60) + ":" + (left % 60 < 10 ? "0" : "") + left % 60);
        pairTimers.cd = setTimeout(tick, 1000 - (Date.now() - startedAt) % 1000);
      }
      tick();
    }

    // --- assets: asked once, filled in place when the frame comes -------------------
    function requestAsset(node, name, kind, index) {
      var assetKey = name + "/" + kind + "/" + index;
      (assetWaiters[assetKey] = assetWaiters[assetKey] || []).push(node);   // page thumb + viewer can wait on the same shot
      if (assetFrames[assetKey]) fillAsset(node, assetFrames[assetKey]);
      else if (!assetRequested[assetKey]) { assetRequested[assetKey] = 1; sendStore("asset", { name: name, kind: kind, i: index }); }
      return assetKey;
    }
    function fillAsset(node, frame) {
      if (frame.src) { node.innerHTML = ""; node.appendChild(el("img", "rvp-img")).src = frame.src; }
      else if (node.className.indexOf("rvp-grey") < 0) node.className += " rvp-grey";
    }
    function iconBox(it) {
      var box = el("div", "rvp-ico");
      box.innerHTML = svg("pkg");
      if (it.icon) requestAsset(box, it.name, "icon", 0);
      return box;
    }

    // --- progress (card subtitle / page box), updated in place per frame ---
    function setProgressBar(box, frame) {
      var track = box.querySelectorAll(".rvp-bar")[0];
      if (!track) { track = box.appendChild(el("div", "rvp-bar")); track.appendChild(el("div", "rvp-fill")); }
      track.children[0].style.width = frame.pct + "%";
    }
    function progText(frame) { return (STAGE[frame.stage] || "Working") + "\u2026 " + frame.pct + "%"; }

    // --- views (one per screen kind) --------------------------------------------
    // catalog item, or a USB item (has `path`: manifest fields only)
    // paid packages: "Purchased" (owned), "Unverified" (installed but not owned: no updates, Remove stays)
    function paidLabel(pkg) {
      if (!pkg.paid) return "";
      return pkg.owned ? "Purchased" : pkg.installed ? "Unverified" : "";
    }
    function card(pkg) {
      var cardEl = el("div", "rvp-card rvp-act"), name = pkg.name;
      cardEl.appendChild(iconBox(pkg));
      cardEl.appendChild(el("div", "rvp-nm", pkg.title || name));
      var sub = el("div", "rvp-sub" + (errors[name] ? " rvp-err" : ""), errors[name] || (progress[name] ? progText(progress[name]) : pkg.subtitle || (pkg.path && pkg.version ? "v" + pkg.version : "")));
      progressNodes[name] = sub;
      cardEl.appendChild(sub);
      if (progress[name] && !errors[name]) setProgressBar(cardEl, progress[name]);
      var stateIcon = pkg.unsigned ? "warn" : pkg.state === "update" ? "upd" : pkg.state === "installed" ? "info" : "";   // no text, an icon
      if (stateIcon) cardEl.appendChild(el("div", "rvp-bi rvp-bi-" + stateIcon)).innerHTML = svg(stateIcon);
      if (paidLabel(pkg)) cardEl.appendChild(el("div", "rvp-badge rvp-paidbadge", paidLabel(pkg)));   // wins the slot over BETA
      else if (pkg.beta) cardEl.appendChild(el("div", "rvp-badge", "BETA"));
      cardEl.onclick = function () { if (pkg.path) openUsbPage(pkg); else openPage(name); };
      return cardEl;
    }
    // Home tile: cover (shot 0, or the icon), category chip, then icon + title + author, subtitle, state badge
    function tile(pkg, right) {
      var tileEl = el("div", "rvp-tile rvp-act" + (right ? " rvp-r" : "")), name = pkg.name, cover, body, stateIcon;
      cover = tileEl.appendChild(el("div", "rvp-cover"));
      if (pkg.shots > 0) requestAsset(cover, name, "shot", 0);
      else cover.appendChild(iconBox(pkg));
      if (pkg.category) cover.appendChild(el("div", "rvp-cat", pkg.category));
      if (pkg.beta) cover.appendChild(el("div", "rvp-cat rvp-betatag", "Beta"));
      if (paidLabel(pkg)) cover.appendChild(el("div", "rvp-cat rvp-paidtag", paidLabel(pkg)));
      body = tileEl.appendChild(el("div", "rvp-tbody"));
      body.appendChild(iconBox(pkg));
      body.appendChild(el("div", "rvp-nm", pkg.title || name));
      if (pkg.author) body.appendChild(el("div", "rvp-sub", pkg.author));
      var sub = el("div", "rvp-sub" + (errors[name] ? " rvp-err" : ""), errors[name] || (progress[name] ? progText(progress[name]) : pkg.subtitle || ""));
      progressNodes[name] = sub;
      body.appendChild(sub);
      if (progress[name] && !errors[name]) setProgressBar(body, progress[name]);
      stateIcon = pkg.state === "update" ? "upd" : pkg.state === "installed" ? "info" : "";
      if (stateIcon) body.appendChild(el("div", "rvp-bi rvp-bi-" + stateIcon)).innerHTML = svg(stateIcon);
      tileEl.onclick = function () { openPage(name); };
      return tileEl;
    }
    // filter chips on every list: All / Installed (incl. updates) / Available
    function chips(list) {
      var row = list.appendChild(el("div", "rvp-chips")), filters = [["", "All"], ["installed", "Installed"], ["available", "Available"]], i;
      for (i = 0; i < filters.length; i++) row.appendChild(btn(filters[i][1], (function (k) { return function () { listFilter = k; show(true); }; })(filters[i][0]), listFilter !== filters[i][0])).className += " rvp-chip";
    }
    // never-linked unit with the store server unreachable: how to get the head unit online (labels as the stock Settings shows them)
    function offlineHelp(bare) {
      var box = el("div", bare ? "" : "rvp-off"), steps, i, STEPS = [
        "Turn on the hotspot on your phone, or make sure a 2.4 GHz Wi-Fi network is in range.",
        "From the Home screen open Settings and go to the Devices tab.",
        "Select Wi-Fi, turn Wi-Fi on and select your network.",
        "Enter the network password and connect.",
        "Make sure the Wi-Fi icon shows in the top bar."];
      box.appendChild(el("div", "rvp-h2", "Please connect CMU to the internet"));
      box.appendChild(el("div", "rvp-line", "To do so, follow these steps:"));
      steps = box.appendChild(el("ol", "rvp-offl"));
      for (i = 0; i < STEPS.length; i++) steps.appendChild(el("li", "rvp-offs", STEPS[i]));
      box.appendChild(el("div", "rvp-line", "The store online status is shown in the top bar next to the clock."));
      return box;
    }
    function listView() {
      var list = el("div", "rvp-list"), items = catalog.items || [], i, shown = 0, pkg;
      chips(list);
      for (i = 0; i < items.length; i++) {
        pkg = items[i];
        if (pkg.devOnly || (pkg.pinned ? "Apps" : SECTION_OF[pkg.category] || "SysMods") !== section) continue;
        if (listFilter && (pkg.state === "available") !== (listFilter === "available")) continue;
        list.appendChild(card(pkg)); shown++;
      }
      if (!shown) list.appendChild(el("div", "rvp-empty", "Nothing here yet."));
      return list;
    }
    // Packages queued on the website (a modal, like Restart required): Later / Decline / Install all act
    // on the whole queue; Later leaves a top bar marker that reopens it
    function queueRunning() {
      var queue = (catalog && catalog.queue) || [], i;
      if (queueBusy) return true;
      for (i = 0; i < queue.length; i++) if (progress[queue[i].name]) return true;
      return false;
    }
    function queueModal() {
      var queue = (catalog && catalog.queue) || [], ids = [], running = queueRunning(), canAct = isOnline() && !running, row, i, entry;
      function send(action) { return function () { queueBusy = true; modal.err = ""; sendStore(action, { ids: ids }); showModal(); paintFocus(); }; }
      modalBox.appendChild(el("div", "rvp-h1", "From the website: " + queue.length + (queue.length === 1 ? " package" : " packages")));
      modalBox.appendChild(el("div", "rvp-p", "Sent to this car from your account:"));
      for (i = 0; i < queue.length; i++) {
        entry = queue[i]; ids.push(entry.id);
        modalBox.appendChild(el("div", "rvp-li" + (entry.error ? " rvp-err" : ""), entry.title + (entry.error ? ": " + entry.error : " " + entry.version)));
      }
      for (i = 0; i < queue.length; i++) {   // the running package: progress as on a card
        if (!progress[queue[i].name]) continue;
        modalBox.appendChild(el("div", "rvp-sub", itemTitle(queue[i].name) + ": " + progText(progress[queue[i].name])));
        setProgressBar(modalBox, progress[queue[i].name]);
      }
      if (modal.err) modalBox.appendChild(el("div", "rvp-msg", modal.err));
      if (!isOnline()) modalBox.appendChild(el("div", "rvp-p", "Connect to install"));
      // Later and Decline left, Install all right (focus starts on Install all; CCW reaches the others)
      row = modalBox.appendChild(el("div", "rvp-btns"));
      row.appendChild(btn("Later", function () { closeModal(); if (restartPending.length) openRestart(); }, true));
      row.appendChild(btn("Decline", canAct ? send("queue-decline") : null, true));
      row.appendChild(btn("Install all", canAct ? send("queue-accept") : null));
    }
    function openQueue() {
      if (modal && modal.busy) return;
      openModal({ kind: "queue", err: "" }, 2);
    }
    // Home: unlinked = only the link call (the catalog needs a linked car); linked = Featured cards in
    // `featured` order, Popular in `popular` order (server ranked, minus Featured), News newest first
    function homeView() {
      var view, news = [], seen = {}, i, entry, newsEl;
      if (!isLinked()) {
        view = el("div", "rvp-hero");
        view.appendChild(el("div", "rvp-h1", "Link this car"));
        view.appendChild(el("div", "rvp-p", "Link it to your account to browse, install and update packages"));
        view.appendChild(btn("Link this car", openPair));
        return view;
      }
      view = el("div", "rvp-list");
      function cards(heading, names) {
        var shown = [], j;
        for (j = 0; j < (names || []).length; j++) {
          entry = catalogItem(names[j]);
          if (entry && entry.name !== PINNED && !entry.devOnly && !seen[entry.name]) { seen[entry.name] = 1; shown.push(entry); }
        }
        if (!shown.length) return;
        view.appendChild(el("div", "rvp-h2", heading));
        var row = view.appendChild(el("div", "rvp-tiles"));
        for (j = 0; j < shown.length; j++) row.appendChild(tile(shown[j], j % 3 === 2));
      }
      cards("Featured", catalog.featured);
      cards("Popular", catalog.popular);
      for (i = 0; i < (catalog.news || []).length; i++) news.push({ n: catalog.news[i], i: i });
      // note: dates compare as strings (ISO yyyy-mm-dd); index keeps the sort stable
      news.sort(function (a, b) { var x = String(a.n.date || ""), y = String(b.n.date || ""); return x < y ? 1 : x > y ? -1 : a.i - b.i; });
      if (news.length) view.appendChild(el("div", "rvp-h2", "News"));
      for (i = 0; i < news.length; i++) {
        entry = news[i].n;
        newsEl = view.appendChild(el("div", "rvp-news"));
        newsEl.appendChild(el("div", "rvp-sub", entry.date || ""));
        newsEl.appendChild(el("div", "rvp-nm", entry.title || ""));
        newsEl.appendChild(el("div", "rvp-p", entry.text || ""));
        if (entry.pkg && catalogItem(entry.pkg)) {
          newsEl.className += " rvp-act";
          newsEl.onclick = (function (pk) { return function () { openPage(pk); }; })(entry.pkg);
        }
      }
      return view;
    }
    function accountView() {
      var view = el("div", "rvp-pane"), row, canEnable;
      if (isLinked()) {
        view.appendChild(el("div", "rvp-h2", "Linked to " + (catalog.account.name || "")));
        row = view.appendChild(el("div", "rvp-btns"));
        row.appendChild(btn("Sign out", function () { sendStore("signout", null); }, true));
      } else {
        view.appendChild(el("div", "rvp-h2", "This car is not linked"));
        view.appendChild(el("div", "rvp-p", "Link it to install and update packages from the store."));
        row = view.appendChild(el("div", "rvp-btns"));
        row.appendChild(btn("Link this car", openPair));
      }
      betaBlock(view);
      row = view.appendChild(el("div", "rvp-btns"));
      row.appendChild(btn("Install from USB", openUsb, true));
      if (catalog.devmode) view.appendChild(el("div", "rvp-line", "Developer mode: ON"));
      else {
        if (catalog.support === "lost") view.appendChild(el("div", "rvp-line", "Brick support: OFF (Developer mode was used). Reflash + clean install to restore."));
        canEnable = isLinked() && isOnline();
        row.appendChild(btn("Enable Developer mode", canEnable ? function () { openModal({ kind: "devmode" }, 0); } : null, true));
        if (!canEnable) view.appendChild(el("div", "rvp-line", "Link this car and go online first"));
      }
      // versions: installed cmu-re-store package, the SDK API it runs on, the daemon binary inside it
      var hmi = window.RevisedHMI;
      view.appendChild(el("div", "rvp-line", "Store v" + (catalog.store || "-") + "   SDK API " + (hmi && hmi.apiVersion || "-") +
        "   Daemon v" + (catalog.daemon || "-")));
      return view;
    }
    // Account > Beta apps: the unit switch (no developer mode needed); the account switch on the site
    // turns beta on for every car of that account, so the row then shows on and is locked
    function betaBlock(view) {
      var byAccount = !!catalog.betaAccount, isOn = byAccount || !!catalog.beta,
        row = view.appendChild(el("div", "rvp-cfg" + (byAccount ? " dis" : " rvp-act")));
      row.appendChild(el("span", "rvp-cfgval rvp-sw" + (isOn ? " on" : ""))).appendChild(el("span", "rvp-swk"));
      row.appendChild(document.createTextNode("Beta apps"));
      if (!byAccount) row.onclick = function () { sendStore("beta", { on: !isOn }); };
      view.appendChild(el("div", "rvp-line", byAccount ? "On for your account on cmu-revised.com. Turn it off there."
        : isLinked() ? "Shows experimental apps. They may not work in every car." : "Link this car to get beta apps."));
    }
    // modal "ask": head + lines (+ list), then a drag gate (gate label) or Cancel + ok; fn runs on agree / ok
    function askModal(h, lines, ok, fn, gate) { openModal({ kind: "ask", h: h, lines: lines, ok: ok, fn: fn, gate: gate }, 0); }
    // Developer > Tripwire: the two recovery switches as toggle rows
    function tripwireBlock(view, tripwire) {
      function twRow(switchName, label, enabled) {   // toggle row like a config switch; disabled = dimmed, not focusable
        var isOn = !!tripwire[switchName], row = view.appendChild(el("div", "rvp-cfg" + (enabled ? " rvp-act" : " dis")));
        function toggle() { closeModal(); sendStore("tripwire", { switch: switchName, on: !isOn }); }
        row.appendChild(el("span", "rvp-cfgval rvp-sw" + (isOn ? " on" : ""))).appendChild(el("span", "rvp-swk"));
        row.appendChild(document.createTextNode(label));
        if (enabled) row.onclick = isOn ? function () { askModal("Turn off " + label + "?", [], null, toggle, "Drag to I AGREE"); }
          : function () { askModal("Turn on " + label + "?", [], "Turn on", toggle); };
      }
      view.appendChild(el("div", "rvp-h2", "Tripwire"));
      twRow("nor", "NOR flip", !!tripwire.all);   // NOR flip only acts while All recovery is on
      twRow("all", "All recovery", true);
      view.appendChild(el("div", "rvp-line", "Takes effect after restart"));
    }
    // Developer > SSH: enable / disable, or how to provide a key when none is on the stick
    function sshBlock(view, ssh) {
      var row;
      view.appendChild(el("div", "rvp-h2", "SSH"));
      if (errors[SSH_PKG]) view.appendChild(el("div", "rvp-msg", errors[SSH_PKG]));
      row = view.appendChild(el("div", "rvp-btns"));
      if (ssh.on) {
        view.appendChild(el("div", "rvp-line", ssh.ip ? "ssh -i cmu_key -p 36000 cmu@" + ssh.ip : "Not connected to WiFi"));
        row.appendChild(btn("Disable SSH", function () { runAction(SSH_PKG, "uninstall"); }, true));
      } else {
        row.appendChild(btn("Enable SSH", !ssh.key ? null : function () {
          askModal("Enable SSH?", ["SSH gives root access to anyone holding the key, over the same WiFi network."], "Enable SSH",
            function () { closeModal(); sendStore("ssh-enable", null); });
        }));
        if (!ssh.key) {
          view.appendChild(el("div", "rvp-line", "Make a key on your computer: ssh-keygen -t ecdsa -b 256 -f cmu_key"));
          view.appendChild(el("div", "rvp-line", "Copy cmu_key.pub to the USB stick root as .cmu-re_ssh-publickey"));
        }
      }
    }
    function devView() {
      var view = el("div", "rvp-pane"), items = catalog.items || [], row, i;
      if (catalog.tripwire) tripwireBlock(view, catalog.tripwire);
      if (catalog.ssh) sshBlock(view, catalog.ssh);
      // devOnly packages live only here (the SSH block covers its own package)
      for (i = 0, row = null; i < items.length; i++) {
        if (!items[i].devOnly || items[i].name === SSH_PKG) continue;
        if (!row) { view.appendChild(el("div", "rvp-h2", "Developer packages")); row = view.appendChild(el("div")); }
        row.appendChild(card(items[i]));
      }
      view.appendChild(el("div", "rvp-h2", "Unsigned packages"));
      view.appendChild(el("div", "rvp-btns")).appendChild(btn("Install from USB", openUsb, true));
      view.appendChild(el("div", "rvp-h2", "Leave"));
      view.appendChild(el("div", "rvp-btns")).appendChild(btn("Leave Developer mode", openLeave, true));
      return view;
    }
    // what devmode-leave undoes (daemon order: ssh, devOnly + unsigned packages, tripwire switches)
    function openLeave() {
      var items = catalog.items || [], tripwire = catalog.tripwire, ssh = catalog.ssh, lines = [], i;
      if (ssh && ssh.on) lines.push(["SSH (" + SSH_PKG + ")"]);
      for (i = 0; i < items.length; i++) {
        if (items[i].state === "available") continue;
        if (items[i].unsigned) lines.push(["Unsigned package: " + items[i].name]);
        else if (items[i].devOnly && items[i].name !== SSH_PKG) lines.push(["Developer package: " + items[i].title]);
      }
      if (tripwire && !tripwire.all) lines.push(["Tripwire All recovery: back ON"]);
      if (tripwire && !tripwire.nor) lines.push(["Tripwire NOR flip: back ON"]);
      if (lines.length) lines.unshift("This will undo:");
      lines.push("Brick support stays OFF. Only a full firmware reflash (.up) and a clean store install restore it.");
      if (ssh && ssh.ever) lines.push("SSH was enabled: anyone with the key may have changed files the store does not track.");
      askModal("Leave Developer mode?", lines, "Leave", function () { modal.busy = true; modal.err = ""; sendStore("devmode-leave", null); showModal(); paintFocus(); });
      modal.leave = true;
    }
    function usbView(s) {
      var list = el("div", "rvp-list"), items = s.items, i;
      if (!items) list.appendChild(el("div", "rvp-empty", "Looking for packages on USB..."));
      else if (!items.length) list.appendChild(el("div", "rvp-empty", "No packages found on USB"));
      else for (i = 0; i < items.length; i++) list.appendChild(card(items[i]));
      return list;
    }
    function pane(heading, text) {
      var view = el("div", "rvp-pane");
      view.appendChild(el("div", "rvp-h1", heading));
      if (text) view.appendChild(el("div", "rvp-p", text));
      return view;
    }
    function btn(label, onPress, ghost) {
      var node = el("div", "rvp-btn" + (!onPress ? " dis" : (ghost ? " ghost" : "") + " rvp-act"), label);
      if (onPress) node.onclick = onPress;
      return node;
    }
    function permLine(pkg) {
      var perms = pkg.permissions, words = [], i;
      if (!perms) return "Permissions: not declared";
      for (i = 0; i < perms.length; i++) words.push(PERM_WORDS[perms[i]] || perms[i]);
      return "Permissions: " + (words.length ? words.join(", ") : "None");
    }
    // buttons by state; Install / Update need online + a linked account, Remove never is gated
    function buttons(pkg) {
      var row = el("div", "rvp-btns"), name = pkg.name;
      if (pkg.path) {   // USB: no link needed (the daemon asks for one only to fetch dependencies)
        if (pkg.pinned) row.appendChild(btn("Install with the update stick", null));
        else row.appendChild(btn("Install", pkg.unsigned && !(catalog && catalog.devmode) ? null : function () { requestPlan(name, "install", pkg); }));
        return row;
      }
      function gated(label, op) {
        if (!isOnline()) return btn("Offline", null);
        if (!isLinked()) return btn("Sign in to " + op, openPair);
        return btn(label, function () { requestPlan(name, op); });
      }
      if (pkg.pinned) {   // the store: no Remove (the daemon refuses it); updates from the catalog
        if (pkg.state === "update") row.appendChild(gated("Update", "update"));
        return row;
      }
      if (pkg.state === "available") row.appendChild(gated("Install", "install"));
      if (pkg.state === "update") row.appendChild(gated("Update", "update"));
      // locked: an installed package needs it (sys-time, sys-trust); the daemon refuses the uninstall too
      if (pkg.state !== "available" && pkg.config) row.appendChild(btn("Configuration", function () { openConfig(name); }));
      if (pkg.state !== "available" && !pkg.locked) row.appendChild(btn("Remove", function () { removePkg(pkg); }, true));
      else if (pkg.state !== "available") row.appendChild(lockedRemove());
      return row;
    }
    // Remove of a package others need: looks disabled; a press opens Technical details at "Required by"
    function lockedRemove() {
      var node = btn("Remove", function () {
        var reqBy;
        topScreen().acc.chg = true;
        show();
        reqBy = container.querySelectorAll(".rvp-reqby")[0];
        if (reqBy) scrollToFocused(reqBy);
      });
      node.className = "rvp-btn dis rvp-act";   // disabled look, still focusable and pressable
      return node;
    }
    // Remove: auto-installed deps nothing else needs (orphans) are offered along, apt autoremove style
    function removePkg(pkg) {
      var orphans = pkg.orphans || [], lines = ["Also installed for it and not needed by anything else:"], i, dep;
      if (!orphans.length) return runAction(pkg.name, "uninstall");
      for (i = 0; i < orphans.length; i++) { dep = catalogItem(orphans[i]); lines.push([dep ? dep.title : orphans[i]]); }
      openModal({ kind: "ask", h: "Remove " + pkg.title + "?", lines: lines, ok: "Remove all",
        fn: function () { closeModal(); runAction(pkg.name, "uninstall", { name: pkg.name, also: orphans }); },
        alt: { label: "Only this", fn: function () { closeModal(); runAction(pkg.name, "uninstall"); } } }, 0);
    }
    // package settings: one row per field; select/switch change on Enter, range/number on the
    // knob while in edit mode (Enter toggles it); Apply sends the whole set once something changed
    function configValueText(field, value) {
      var i, j, names = [], gone = 0;
      if (field.type === "widgets") {   // picked labels in order; keys of removed widgets only counted
        for (i = 0; i < value.length; i++) {
          for (j = 0; j < field.options.length && field.options[j].value !== value[i]; j++) {}
          if (j < field.options.length) names.push(field.options[j].label); else gone++;
        }
        if (gone) names.push("+" + gone + " not installed");
        return names.length ? names.join(", ").replace(", +", " +") : "None";
      }
      if (field.type === "select") for (i = 0; i < field.options.length; i++) if (field.options[i].value === value) return field.options[i].label;
      return String(value);
    }
    function stepConfigValue(screen, dir, fieldIndex) {   // i: field index, default = the row in edit mode
      var field = catalogItem(screen.name).config.fields[fieldIndex == null ? screen.edit : fieldIndex], step = field.type === "range" ? field.step : 1;
      screen.vals[field.key] = Math.max(field.min, Math.min(field.max, screen.vals[field.key] + dir * step));
      show();
    }
    // finger on a slider track: the value follows X, snapped to the step. Touch arrives as
    // mouse events on the HMI. The rect is taken once: show() rebuilds the track on each change.
    function rangeDrag(screen, field, rect, e) {
      function setFromX(x) {
        var v = field.min + Math.round((x - rect.left) * (field.max - field.min) / rect.width / field.step) * field.step;
        v = Math.max(field.min, Math.min(field.max, v));
        if (v !== screen.vals[field.key]) { screen.vals[field.key] = v; show(); }   // repaint only on a step change
      }
      function onMove(ev) { setFromX(ev.clientX); }
      function release() {
        document.removeEventListener("mousemove", onMove, false);
        document.removeEventListener("mouseup", release, false);
      }
      if (e.stopPropagation) e.stopPropagation();   // not an SDK drag-scroll
      if (e.preventDefault) e.preventDefault();
      setFromX(e.clientX);
      document.addEventListener("mousemove", onMove, false);
      document.addEventListener("mouseup", release, false);
    }
    // one settings row; returns true when its value differs from the installed config
    function sameValue(a, b) { return Array.isArray(a) ? String(a) === String(b) : a === b; }   // widgets: arrays by content
    function configRow(view, screen, config, index) {
      var field = config.fields[index], row = view.appendChild(el("div", "rvp-cfg rvp-act" + (screen.edit === index ? " rvp-edit" : ""))), group, track, pct;
      if (field.type === "widgets" && !field.options.length && !screen.vals[field.key].length) {   // nothing to pick
        row.className = "rvp-cfg";
        row.appendChild(el("span", "rvp-cfgval", "No widgets installed"));
        row.appendChild(document.createTextNode(field.label));
        return false;
      }
      if (field.type === "switch") row.appendChild(el("span", "rvp-cfgval rvp-sw" + (screen.vals[field.key] ? " on" : ""))).appendChild(el("span", "rvp-swk"));   // toggle: track + knob
      else if (field.type === "number") {   // input group: [-] value [+]; a tap steps by 1, no edit mode
        group = row.appendChild(el("span", "rvp-cfgval rvp-num"));
        group.appendChild(el("span", "rvp-numb", "-")).onclick = function (e) { e.stopPropagation(); stepConfigValue(screen, -1, index); };
        group.appendChild(el("span", "rvp-numv", String(screen.vals[field.key])));
        group.appendChild(el("span", "rvp-numb", "+")).onclick = function (e) { e.stopPropagation(); stepConfigValue(screen, 1, index); };
      } else row.appendChild(el("span", "rvp-cfgval", configValueText(field, screen.vals[field.key])));
      row.appendChild(document.createTextNode(field.label));
      if (field.type === "range") {   // slider: track filled to the value + thumb
        track = row.appendChild(el("div", "rvp-rng"));
        pct = Math.round((screen.vals[field.key] - field.min) * 100 / (field.max - field.min)) + "%";
        track.appendChild(el("div", "rvp-rngf")).style.width = pct;
        track.appendChild(el("span", "rvp-rngk")).style.left = pct;
        row.rvpStep = function (dir) { stepConfigValue(screen, dir, index); };   // tilt left/right on the focused row
        track.onmousedown = function (e) { rangeDrag(screen, field, track.getBoundingClientRect(), e); };
      }
      row.onclick = function (e) {
        var options = field.options, j;
        if (field.type === "widgets") {   // own screen, multi-pick
          push({ kind: "pick", name: screen.name, cfg: screen, f: field });
          focusIndex = headerFocusCount; paintFocus();
          return;
        }
        if (field.type === "select") {   // own screen: a long list (timezones) must not cycle
          for (j = 0; j < options.length && options[j].value !== screen.vals[field.key]; j++) {}
          push({ kind: "pick", name: screen.name, cfg: screen, f: field });
          focusIndex = headerFocusCount + (j < options.length ? j : 0); paintFocus();
          return;
        }
        if (field.type === "switch") screen.vals[field.key] = !screen.vals[field.key];
        else if (e && field.type === "range") return;   // a tap: the track takes the finger, edit mode is knob-only
        else screen.edit = screen.edit === index ? -1 : index;
        show();
      };
      return !sameValue(screen.vals[field.key], config.values[field.key]);
    }
    function configView(screen) {
      var pkg = catalogItem(screen.name), config = pkg.config, view = el("div", "rvp-page"), changed = false, i;
      view.appendChild(el("div", "rvp-ptitle", (pkg.title || pkg.name) + " - Config"));
      if (errors[screen.name]) view.appendChild(el("div", "rvp-msg", errors[screen.name]));
      for (i = 0; i < config.fields.length; i++) {
        if (configRow(view, screen, config, i)) changed = true;
      }
      view.appendChild(el("div", "rvp-btns")).appendChild(btn("Apply", changed ? function () {
        screen.edit = -1;
        runAction(screen.name, "config-set", { name: screen.name, values: screen.vals });
      } : null));
      return view;
    }
    // widgets: Enter toggles a row (picks numbered in order, unpicked rows dim at max), Back returns
    function multiPickView(screen, view) {
      var f = screen.f, picked = screen.cfg.vals[f.key], options = f.options, live = [], i;
      // keys of removed widgets (not in options) neither count toward max nor survive a toggle
      for (i = 0; i < picked.length; i++) if (options.some(function (x) { return x.value === picked[i]; })) live.push(picked[i]);
      for (i = 0; i < options.length; i++) {
        (function (o) {
          var at = live.indexOf(o.value), full = at < 0 && live.length >= f.max;
          var row = view.appendChild(el("div", "rvp-cfg rvp-act" + (full ? " dis" : "")));
          row.appendChild(el("span", "rvp-cfgval", at < 0 ? "" : String(at + 1)));
          row.appendChild(el("span", "rvp-optl", o.label));
          row.appendChild(el("span", "rvp-optsz", o.sizes.join(", ")));
          row.onclick = function () {
            var next = [], j;
            if (full) return;
            for (j = 0; j < live.length; j++) if (live[j] !== o.value) next.push(live[j]);   // a new array per toggle
            if (at < 0) next.push(o.value);
            screen.cfg.vals[f.key] = next;
            show();
          };
        })(options[i]);
      }
      return view;
    }
    function pickView(screen) {   // select options; Enter picks and returns, Back leaves the value
      var view = el("div", "rvp-page"), options = screen.f.options, i;
      view.appendChild(el("div", "rvp-ptitle", screen.f.label));
      if (screen.f.type === "widgets") return multiPickView(screen, view);
      for (i = 0; i < options.length; i++) {
        (function (value) {
          var row = view.appendChild(el("div", "rvp-cfg rvp-act"));
          if (value === screen.cfg.vals[screen.f.key]) row.appendChild(el("span", "rvp-cfgval", "Selected"));
          row.appendChild(el("span", "rvp-optl", options[i].label));
          row.onclick = function () { screen.cfg.vals[screen.f.key] = value; pop(); };
        })(options[i].value);
      }
      return view;
    }
    function shotRow(screen, pkg) {   // page: every screenshot as a thumbnail; tap/Enter opens the viewer on it
      var row = el("div", "rvp-shots"), i;
      for (i = 0; i < pkg.shots; i++) {
        (function (shot) {
          var thumb = row.appendChild(el("div", "rvp-shot rvp-act"));
          requestAsset(thumb, pkg.name, "shot", shot);
          thumb.onclick = function () { screen.shot = shot; openModal({ kind: "shot", s: screen, it: pkg }, 0); };
        })(i);
      }
      return row;
    }
    function shotStrip(screen, pkg) {   // full-screen viewer: one shot + counter; knob/tilt/tap flip
      var strip = el("div", "rvp-shots rvp-act"), box = strip.appendChild(el("div", "rvp-shot"));
      var counter = strip.appendChild(el("div", "rvp-cnt")), assetKey = null;
      function showShot() {
        var waiting = assetKey && assetWaiters[assetKey], j;   // a late frame of the old shot must not fill this box
        if (waiting) for (j = waiting.length - 1; j >= 0; j--) if (waiting[j] === box) waiting.splice(j, 1);
        box.className = "rvp-shot"; box.innerHTML = "";
        counter.innerHTML = ""; counter.appendChild(document.createTextNode((screen.shot + 1) + "/" + pkg.shots));
        assetKey = requestAsset(box, pkg.name, "shot", screen.shot);
      }
      strip.rvpFlip = function (dir) {
        var next = screen.shot + dir;
        if (next >= 0 && next < pkg.shots) { screen.shot = next; showShot(); }
      };
      strip.onclick = function () { strip.rvpFlip(screen.shot + 1 < pkg.shots ? 1 : -screen.shot); };
      showShot();
      return strip;
    }
    function sizeText(bytes) { return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : bytes >= 1024 ? Math.round(bytes / 1024) + " KB" : bytes + " B"; }
    // one stats cell: value over label
    function stat(row, value, label) {
      var cell = row.appendChild(el("div", "rvp-stat" + (row.children.length ? "" : " first")));
      if (typeof value === "string") cell.appendChild(el("div", "rvp-stv", value)); else cell.appendChild(value);
      cell.appendChild(el("div", "rvp-stl", label));
    }
    // accordion: header (knob-focusable) + body; open state kept on the screen entry
    function accordion(box, screen, key, label, body) {
      var wrap = box.appendChild(el("div", "rvp-acci")), head = wrap.appendChild(el("div", "rvp-acc rvp-act", label)), chevron = head.appendChild(el("span")), bodyEl = wrap.appendChild(body);
      body.className += " rvp-accb";
      function sync() { bodyEl.style.display = screen.acc[key] ? "block" : "none"; chevron.innerHTML = svg(screen.acc[key] ? "up" : "down"); wrap.className = "rvp-acci" + (screen.acc[key] ? " open" : ""); }
      head.onclick = function () { screen.acc[key] = !screen.acc[key]; sync(); };
      sync();
    }
    // page header: icon, title, author, then the stats row (size, version, rating, Rate button)
    function pageHeader(head, pkg) {
      var name = pkg.name, row, value, rateBtn, canRate;
      head.appendChild(iconBox(pkg));
      head.appendChild(el("div", "rvp-ptitle", pkg.title || name));
      if (pkg.author) head.appendChild(el("div", "rvp-pauth", pkg.author));
      row = head.appendChild(el("div", "rvp-stats"));
      if (pkg.size) stat(row, sizeText(pkg.size), "Size");
      if (pkg.version) stat(row, "v" + pkg.version, pkg.state === "update" && pkg.installed ? "You have v" + pkg.installed : "Version");
      // rating next to the version: average + stars + votes, then Rate (own stars once rated)
      canRate = isLinked() && !!pkg.installed;   // only an installed package can be rated
      if (pkg.rating || canRate) {
        value = el("div", "rvp-stv", pkg.rating ? String(pkg.rating.avg) : "-");
        value.appendChild(stars(pkg.rating ? pkg.rating.avg : 0, 5));
        stat(row, value, pkg.rating ? pkg.rating.count + (pkg.rating.count === 1 ? " review" : " reviews") : "No reviews");
      }
      if (canRate) {
        rateBtn = row.appendChild(btn(pkg.myStars ? "" : "Rate", function () { openModal({ kind: "rate", name: name }, pkg.myStars ? pkg.myStars - 1 : 0); }));
        rateBtn.className += " rvp-rbtn";
        if (pkg.myStars) { rateBtn.className += " ghost"; rateBtn.appendChild(stars(pkg.myStars, 5)); }   // red stars vanish on the red button
      }
      if (pkg.unsigned) head.appendChild(el("div", "rvp-badge", "UNSIGNED"));
      else if (paidLabel(pkg)) head.appendChild(el("div", "rvp-badge", paidLabel(pkg)));   // wins the slot over BETA
      else if (pkg.beta) head.appendChild(el("div", "rvp-badge", "BETA"));
    }
    // page accordions: About, What's new, Technical details
    function pageDetails(view, screen, pkg) {
      var about = el("div"), lines = (pkg.description || "").split("\n"), accs, news, tech, files, shown, more, i;
      for (i = 0; i < lines.length; i++) if (lines[i]) about.appendChild(el("div", "rvp-p", lines[i]));
      accs = view.appendChild(el("div", "rvp-accs"));
      accordion(accs, screen, "about", "About", about);
      // `changes`: the release notes, newest first ("2.0.0: ...")
      if (pkg.changes && pkg.changes.length) {
        news = el("div", "rvp-chg");
        for (i = 0; i < pkg.changes.length; i++) news.appendChild(el("div", null, pkg.changes[i]));
        accordion(accs, screen, "news", "What's new", news);
      }
      // what it does to the unit: permissions, relations + the stock files it overrides (installed: registry;
      // USB: manifest). Catalog entries carry no file list yet
      files = pkg.files || [];
      if (pkg.path) { files = []; for (i = 0; i < (pkg.overrides || []).length; i++) files.push(pkg.overrides[i].live); }
      tech = el("div", "rvp-chg");
      tech.appendChild(el("div", "rvp-line", "Package ID: " + pkg.name));
      tech.appendChild(el("div", "rvp-line", "Source: " + sourceText(pkg)));
      if (pkg.devOnly) tech.appendChild(el("div", "rvp-line", "Developer mode only"));
      tech.appendChild(el("div", "rvp-line", permLine(pkg)));
      if (pkg.depends) tech.appendChild(el("div", "rvp-line", "Requires: " + pkg.depends));
      if (pkg.provides) tech.appendChild(el("div", "rvp-line", "Provides: " + pkg.provides));
      if (pkg.requiredBy && pkg.requiredBy.length) tech.appendChild(el("div", "rvp-line rvp-reqby", "Required by: " + titles(pkg.requiredBy)));
      if (pkg.auto && pkg.installed) tech.appendChild(el("div", "rvp-line", "Installed automatically as a dependency"));
      if (pkg.conflicts) tech.appendChild(el("div", "rvp-line", "Conflicts: " + pkg.conflicts));
      // the file list goes last; past FILES_SHOWN it folds behind "more"
      if (files.length) tech.appendChild(el("div", "rvp-line", "Overrides " + files.length + (files.length === 1 ? " stock file:" : " stock files:")));
      shown = screen.allFiles || files.length <= FILES_SHOWN ? files.length : FILES_SHOWN;
      for (i = 0; i < shown; i++) tech.appendChild(el("div", null, files[i]));
      if (shown < files.length) {
        more = tech.appendChild(el("div", null, "and " + (files.length - shown) + " files "));
        more.appendChild(el("span", "rvp-more rvp-act", "more")).onclick = function () { screen.allFiles = true; show(); };
      }
      accordion(accs, screen, "chg", "Technical details", tech);
    }
    var FILES_SHOWN = 5;
    function sourceText(pkg) {
      if (pkg.path) return pkg.unsigned ? "USB file, unsigned" : "USB file, signed";
      if (pkg.installed && pkg.unsigned) return "USB file, unsigned (developer mode)";
      return pkg.installed ? "Signed package" : "Revised catalog";
    }
    function titles(names) {   // package names as their catalog titles
      var out = [], i, item;
      for (i = 0; i < names.length; i++) { item = catalogItem(names[i]); out.push(item && item.title ? item.title : names[i]); }
      return out.join(", ");
    }
    // package page, laid out like a phone store listing
    function pageView(screen) {
      var pkg = screen.usb || catalogItem(screen.name), name = pkg.name, view = el("div", "rvp-page"), box;
      screen.acc = screen.acc || { about: true, news: false };
      pageHeader(view.appendChild(el("div", "rvp-phead")), pkg);
      if (errors[name]) view.appendChild(el("div", "rvp-msg", errors[name]));
      if (progress[name]) {   // progress replaces the buttons
        box = view.appendChild(el("div", "rvp-pgbox"));
        progressNodes[name] = box.appendChild(el("div", "rvp-sub", progText(progress[name])));
        setProgressBar(box, progress[name]);
      } else view.appendChild(buttons(pkg));
      if (pkg.shots > 0) view.appendChild(shotRow(screen, pkg));
      pageDetails(view, screen, pkg);
      return view;
    }
    // usb: the package on the stick; the catalog has only the installed version of it, or another one
    function verLine(name, usb) {
      var pkg = catalogItem(name), local = usb && usb.name === name, version = local ? usb.version : pkg && pkg.version;
      if (!version) return name;
      return name + " " + (pkg && pkg.installed && (local ? pkg.installed !== version : pkg.state === "update") ? pkg.installed + " -> " : "") + version;
    }
    // confirm: everything the daemon's plan will fetch, plus the permissions
    function confirmView(screen) {
      var verb = screen.op === "update" ? "Update" : "Install", pkg = screen.usb || catalogItem(screen.name);
      var view = pane(verb + " " + (pkg && pkg.title || screen.name) + "?", "These packages will be installed:"), i, row, entries;
      for (i = 0; i < screen.list.length; i++) view.appendChild(el("div", "rvp-li", verLine(screen.list[i], screen.usb)));
      if (screen.replaces.length) {
        entries = [];
        for (i = 0; i < screen.replaces.length; i++) entries.push(itemTitle(screen.replaces[i]));
        view.appendChild(el("div", "rvp-line", "Replaces: " + entries.join(", ")));
      }
      if (screen.usb && screen.usb.unsigned) view.appendChild(el("div", "rvp-msg", "NOT SIGNED. No guarantees. A bad package can brick the unit."));
      if (pkg) view.appendChild(el("div", "rvp-line", permLine(pkg)));
      entries = screen.usb && screen.usb.overrides || [];
      if (entries.length) view.appendChild(el("div", "rvp-line", "Overrides:"));
      for (i = 0; i < entries.length; i++) view.appendChild(el("div", "rvp-line", entries[i].live + " (" + entries[i].type + "): " + entries[i].reason));
      entries = screen.usb && screen.usb.services || [];
      if (entries.length) view.appendChild(el("div", "rvp-line", "Stock services:"));
      for (i = 0; i < entries.length; i++) view.appendChild(el("div", "rvp-line", entries[i]));
      if (catalog && catalog.tripwire && !catalog.tripwire.all) view.appendChild(el("div", "rvp-msg", TW_OFF));
      row = view.appendChild(el("div", "rvp-btns"));
      row.appendChild(btn(verb, function () {
        pop();
        if (screen.usb) runAction(screen.name, "install-usb", usbValue(screen.usb)); else runAction(screen.name, screen.op);
      }));
      row.appendChild(btn("Cancel", pop, true));
      return view;
    }
    // Pair: canvas badge on the left (drawQr), DOM text column from x 440; built once per pair
    // frame and kept on the screen so re-renders do not restart the animation
    function pairView(screen) {
      if (screen.node) return screen.node;
      var view = el("div", "rvp-pair"), frame = screen.frame, box;
      screen.cv = view.appendChild(el("canvas", "rvp-qr"));
      screen.cv.width = 800; screen.cv.height = 432;
      view.appendChild(el("div", "rvp-pt rvp-pt1", "Link this car"));
      view.appendChild(el("div", "rvp-pt rvp-pt2", "Scan the code with your phone"));
      view.appendChild(el("div", "rvp-pt rvp-pt3", "or open this address:"));
      view.appendChild(el("div", "rvp-pt rvp-purl", frame ? String(frame.url || "").replace(/^https?:\/\//, "") : ""));
      box = view.appendChild(el("div", "rvp-pbox"));
      box.appendChild(el("div", "rvp-plab", "Code"));
      box.appendChild(el("div", "rvp-pcode", frame ? frame.code || "" : ""));
      screen.exp = view.appendChild(el("div", "rvp-pt rvp-pexp", frame ? "" : "Requesting a code..."));
      view.appendChild(el("div", "rvp-pt rvp-phint", "Back cancels"));
      screen.node = view;
      return view;
    }
    function screenView(screen) {
      if (screen.kind === "page") return pageView(screen);
      if (screen.kind === "config") return configView(screen);
      if (screen.kind === "pick") return pickView(screen);
      if (screen.kind === "confirm") return confirmView(screen);
      if (screen.kind === "pair") return pairView(screen);
      if (screen.kind === "usb") return usbView(screen);
      if (!catalog) return el("div", "rvp-empty", "No catalog yet");
      if (section === "Account") return accountView();
      if (section === "Developer") return devView();
      return section === "Home" ? homeView() : listView();
    }

    // --- top bar and full-screen render --------------------------------------
    // icon marker in the top bar (constant SVG + a count, no other data); tap opens its modal
    function headerMarker(cls, html, label, onPress) {
      var marker = headerSlot.appendChild(el("span", "rvp-pend rvp-mark rvp-act " + cls));
      marker.innerHTML = html; marker.title = label; marker.onclick = onPress;
    }
    function renderHeader() {
      headerSlot.innerHTML = "";
      var dot = headerSlot.appendChild(el("span", "rvp-online" + (isOnline() ? " on" : "")));
      dot.innerHTML = ICON_ONLINE; dot.title = isOnline() ? "Online" : "Offline";
      if (catalog && catalog.devmode) headerSlot.appendChild(el("span", "rvp-dev", "DEV"));
      if (restartPending.length) headerMarker("rvp-mrst", ICON_RESTART, "Restart pending", openRestart);
      if (catalog && (catalog.queue || []).length) headerMarker("rvp-mq", ICON_QUEUE + '<span class="rvp-mn">' + catalog.queue.length + "</span>", "From the website", openQueue);
      if (catalog && !isOnline()) headerSlot.appendChild(el("span", "rvp-pend rvp-act", "Connect to the internet")).onclick = function () { openModal({ kind: "offline" }, 0); };
    }
    // a stacked screen whose package left the catalog (uninstalled elsewhere, catalog refresh)
    function screenGone(screen) {
      if (screen.kind === "page") return !screen.usb && !catalogItem(screen.name);
      if (screen.kind === "config" || screen.kind === "pick") return !(catalogItem(screen.name) || {}).config;
      return false;
    }
    // full re-render of the top screen; fresh = a new screen (scrolls to the top)
    function show(fresh) {
      var i, dev = !!(catalog && catalog.devmode);
      if (catalog && dev !== drawerDevMode) buildDrawer(dev);
      if (catalog && !dev && section === "Developer") { section = "Account"; stack = [{ kind: "root", idx: -1 }]; focusIndex = -1; fresh = true; }   // left dev mode
      while (stack.length > 1 && screenGone(topScreen())) { stack.pop(); focusIndex = topScreen().idx; fresh = true; }
      setTitle("Revised Store - " + section);
      renderHeader();
      for (i = 0; i < drawerItems.length; i++) drawerItems[i].node.className = "rvp-ditem" + (drawerItems[i].key === section ? " act" : "");
      container.innerHTML = "";
      progressNodes = {}; assetWaiters = {};
      if (topMessage) container.appendChild(el("div", "rvp-msg", topMessage));
      if (catalog && !isOnline() && !isLinked() && stack.length === 1 && section !== "Developer") container.appendChild(offlineHelp());
      container.appendChild(screenView(topScreen()));
      if (fresh) { scrollTo(0); scrollBase = 0; }
      paintFocus();
      scrollBase = null;
    }

    // --- modals: each has its own focus list; `modal` holds the open one ---
    function openModal(next, focusAt) {
      if (drawerOpen) setDrawer(false);
      if (!modal) topScreen().idx = focusIndex;
      modal = next;
      showModal();
      focusIndex = focusAt; paintFocus();
    }
    function openRestart() {
      if (modal && modal.busy) return;   // Restarting...: never swap in a fresh modal (Later would reopen the store)
      if (modal && modal.kind === "queue" && queueRunning()) return;   // the queue run ends with a catalog that opens it
      openModal({ kind: "restart", busy: false, err: "" }, 1);
    }
    function closeModal() {
      var queue = (catalog && catalog.queue) || [], i;
      if (modal && modal.kind === "queue") for (i = 0; i < queue.length; i++) postponedQueue[queue[i].id] = true;
      modal = null; showModal(); focusIndex = topScreen().idx; paintFocus();
    }
    function rateFill(filled) {
      var starEls = modalBox.querySelectorAll(".rvp-pstar"), j;
      for (j = 0; j < starEls.length; j++) starEls[j].innerHTML = j < filled ? STAR_ON : STAR_OFF;
    }
    // modal body builders, one per modal.kind (the queue one is queueModal above)
    function restartModal() {
      var row;
      modalBox.appendChild(el("div", "rvp-h1", "Restart required"));
      modalBox.appendChild(el("div", "rvp-p", "Restart the head unit to apply: " + restartPending.join(", ")));
      if (modal.busy) { modalBox.appendChild(el("div", "rvp-p", "Restarting...")); return; }
      if (modal.err) modalBox.appendChild(el("div", "rvp-msg", modal.err));
      // Later left, Restart right (focus starts on Restart; CCW reaches Later)
      row = modalBox.appendChild(el("div", "rvp-btns"));
      row.appendChild(btn("Later", closeModal, true));
      row.appendChild(btn("Restart", function () { modal.busy = true; modal.err = ""; sendStore("reboot", null); showModal(); paintFocus(); }));
    }
    function selfUpdateModal() {   // the store updating itself: no buttons, Back keeps it
      modalBox.appendChild(el("div", "rvp-h1", "Updating Revised Store"));
      modalBox.appendChild(el("div", "rvp-p", progress[PINNED] ? progText(progress[PINNED]) : "Working..."));
      modalBox.appendChild(el("div", "rvp-p", "Keep the ignition on until the update finishes."));
    }
    function offlineModal() {
      modalBox.appendChild(offlineHelp(true));
      modalBox.appendChild(el("div", "rvp-btns")).appendChild(btn("Close", closeModal));
    }
    function devmodeModal() {
      modalBox.appendChild(el("div", "rvp-h1", "DEVELOPER MODE"));
      modalBox.appendChild(el("div", "rvp-p", "Developer mode turns off the store's safety checks. Packages and settings you change here can leave the head unit unable to boot."));
      modalBox.appendChild(el("div", "rvp-p", "Bricked units are not supported once Developer mode was on, even after you leave it. Support returns only after a full firmware reflash (.up) and a clean store install."));
      modalBox.appendChild(dragGate("Drag to enable", function () { closeModal(); sendStore("devmode-enable", null); }));
      modalBox.appendChild(el("div", "rvp-btns")).appendChild(btn("Cancel", closeModal, true));
    }
    function askModalBody() {   // lines: "text" = paragraph, ["text"] = list row
      var row, i;
      modalBox.appendChild(el("div", "rvp-h1", modal.h));
      for (i = 0; i < modal.lines.length; i++) {
        if (typeof modal.lines[i] === "string") modalBox.appendChild(el("div", "rvp-p", modal.lines[i]));
        else modalBox.appendChild(el("div", "rvp-li", modal.lines[i][0]));
      }
      if (modal.busy) { modalBox.appendChild(el("div", "rvp-p", "Working...")); return; }
      if (modal.err) modalBox.appendChild(el("div", "rvp-msg", modal.err));
      if (modal.gate) modalBox.appendChild(dragGate(modal.gate, modal.fn));
      row = modalBox.appendChild(el("div", "rvp-btns"));
      row.appendChild(btn("Cancel", closeModal, true));
      if (modal.alt) row.appendChild(btn(modal.alt.label, modal.alt.fn, true));
      if (!modal.gate) row.appendChild(btn(modal.ok, modal.fn));
    }
    function shotModal() {   // full-screen screenshot viewer: knob/tap flips, Back closes
      var closeBtn;
      modalBox.className += " rvp-mshot";
      closeBtn = modalBox.appendChild(shotStrip(modal.s, modal.it)).appendChild(el("div", "rvp-mx"));
      closeBtn.innerHTML = svg("x");
      closeBtn.onclick = function (e) { if (e) e.stopPropagation(); closeModal(); };   // tap only: the knob flips here, Back closes
    }
    function rateModal() {   // just five stars; focus fills up to the focused one (rateFill), Enter/tap sends it
      var i;
      modalBox.className += " rvp-mrate";
      for (i = 1; i <= 5; i++) {
        (function (count, name) {
          modalBox.appendChild(el("div", "rvp-pstar rvp-act")).onclick = function () { sendStore("rate", { name: name, stars: count }); closeModal(); };
        })(i, modal.name);
      }
    }
    // rebuild the modal box for the current `modal` (or hide it when there is none)
    function showModal() {
      modalBox.innerHTML = "";
      modalBox.className = "rvp-chrome rvp-modal" + (modal ? " rvp-on" : "");
      modalScrim.className = "rvp-chrome rvp-mscrim" + (modal ? " rvp-on" : "");
      if (!modal) return;
      if (modal.kind === "restart") restartModal();
      else if (modal.kind === "queue") queueModal();
      else if (modal.kind === "selfupd") selfUpdateModal();
      else if (modal.kind === "offline") offlineModal();
      else if (modal.kind === "devmode") devmodeModal();
      else if (modal.kind === "ask") askModalBody();
      else if (modal.kind === "shot") shotModal();
      else rateModal();
    }

    // --- scrolling: only ctx.scrollTo (SDK) or the viewport's scrollTop (desktop) ----
    var scrollBase = null;   // scroll position just requested by show() (the SDK applies it next frame)
    function scrollTo(y) {
      if (y < 0) y = 0;
      if (ctx) ctx.scrollTo(y);
      else if (viewport) viewport.scrollTop = y;
    }
    function scrollToFocused(node) {
      if (!viewport || !node.getBoundingClientRect) return;
      var rect = node.getBoundingClientRect(), contentRect = container.getBoundingClientRect(), viewRect = viewport.getBoundingClientRect();
      var scrollY = scrollBase !== null ? scrollBase : viewRect.top - contentRect.top, viewHeight = viewport.clientHeight;
      var nodeTop = rect.top - contentRect.top, nodeBottom = rect.bottom - contentRect.top;   // in content coordinates
      if (nodeTop < scrollY + 8) scrollTo(nodeTop - 8);
      else if (nodeBottom > scrollY + viewHeight - 8) scrollTo(nodeBottom - (viewHeight - 8));
    }

    // --- knob: one ordered focus list per screen; drawer and modal have their own ---
    // focusables: the current ordered focus list (burger + top bar markers first, then content);
    // focusIndex -1 = nothing chosen yet (paintFocus picks the default); headerFocusCount = how
    // many entries at the head of the list belong to the top bar
    var focusables = [], focusIndex = -1, headerFocusCount = 0, focusedNode = null;
    function inside(node, root) {
      for (; node; node = node.parentNode) if (node === root) return true;
      return false;
    }
    function focusableIn(root) {
      var nodes = root.querySelectorAll(".rvp-act"), out = [], i;
      for (i = 0; i < nodes.length; i++) if (nodes[i].offsetWidth > 0) out.push(nodes[i]);
      return out;
    }
    function collectFocusables() {
      var i, list;
      headerFocusCount = 0;
      if (modal) return focusableIn(modalBox);
      if (drawerOpen) { list = []; for (i = 0; i < drawerItems.length; i++) list.push(drawerItems[i].node); return list; }
      list = [burger].concat(focusableIn(headerSlot));
      headerFocusCount = list.length;
      return list.concat(focusableIn(container));
    }
    function paintFocus() {
      if (focusedNode) focusedNode.className = focusedNode.className.replace(/\s*rvp-focus\b/g, "");
      focusedNode = null;
      focusables = collectFocusables();
      if (!focusables.length) { focusIndex = -1; return; }
      // default = first content element; with no content yet the burger shows focus but
      // idx stays -1, so content arriving later (catalog) still gets the default
      if (focusIndex < 0 && focusables.length > headerFocusCount) {
        focusIndex = headerFocusCount;
        while (focusIndex < focusables.length - 1 && focusables[focusIndex].className.indexOf("rvp-chip") >= 0) focusIndex++;   // filter chips: reachable, not the default
      } else if (focusIndex >= focusables.length) focusIndex = focusables.length - 1;
      focusedNode = focusables[focusPos()];
      focusedNode.className += " rvp-focus";
      if (modal && modal.kind === "rate") rateFill(focusPos() + 1);
      if (inside(focusedNode, container)) scrollToFocused(focusedNode);
    }
    function focusPos() { return focusIndex < 0 ? 0 : focusIndex; }   // the list position actually painted
    function moveFocus(delta) { var i = focusPos() + delta; if (i >= 0 && i < focusables.length) { focusIndex = i; paintFocus(); } }   // clamp, no wrap
    function activateFocused() {
      var node = focusables[focusPos()];
      if (node && typeof node.onclick === "function") node.onclick();
    }
    // Key codes as the HMI delivers them: 77 = knob clockwise, 78 = knob counter-clockwise,
    // 13 = knob press, 8 = Back (hardware key or header back), 37-40 = knob tilt left/up/right/down.
    // Returns true when the key was used.
    function keyDown(key) {
      var node = focusables[focusPos()];
      if (modal && modal.kind === "shot" && (key === 77 || key === 78)) key = key === 77 ? 39 : 37;   // viewer: knob flips
      var editing = !modal && !drawerOpen && topScreen().kind === "config" && topScreen().edit >= 0 ? topScreen() : null;
      if (editing && (key === 77 || key === 78)) { stepConfigValue(editing, key === 77 ? 1 : -1); fire("knob", "intercept", { key: key }); return true; }   // edit mode: knob = value
      if (editing && key === 8) { editing.edit = -1; show(); fire("knob", "intercept", { key: key }); return true; }
      if (editing && (key === 38 || key === 40)) { editing.edit = -1; show(); }   // tilt up/down leaves edit mode, then moves
      if (key === 77) moveFocus(1);                 // CW
      else if (key === 78) moveFocus(-1);           // CCW
      else if (key === 13) activateFocused();         // press
      else if (key === 8) {                    // GoBack / header back
        if (pop()) return true;
        if (!ctx) fire("back", "press", null);   // desktop host closes
        return false;
      } else if (key === 38) moveFocus(-1);         // tilt up
      else if (key === 40) moveFocus(1);            // tilt down
      else if ((key === 37 || key === 39) && node && node.rvpStep) node.rvpStep(key === 39 ? 1 : -1);   // tilt on a slider row
      else if ((key === 37 || key === 39) && node && node.rvpFlip) node.rvpFlip(key === 39 ? 1 : -1);   // tilt: screenshot strip
      else return false;
      fire("knob", "intercept", { key: key });
      return true;
    }
    function swallow(e) {
      if (e.preventDefault) e.preventDefault();
      if (e.stopPropagation) e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    }
    function onKey(e) {
      var used = keyDown(e.keyCode);
      if (used) swallow(e);
      return used;
    }
    // keyup only needs hiding from the stock handler (it ends the press it never saw start).
    function onKeyUp(e) {
      var key = e.keyCode;
      if (key === 77 || key === 78 || key === 13 || key === 8 || (key >= 37 && key <= 40)) { swallow(e); return true; }
      return false;
    }
    // window capture runs BEFORE document capture: stock Multicontroller.js listens on
    // document (capture) and was registered first, so a document listener of ours fires
    // after it -> the hidden stock list under the overlay moved/selected (2026-11-12).
    if (bindKeys) {
      window.addEventListener("keydown", onKey, true);
      window.addEventListener("keyup", onKeyUp, true);
    }
    if (ctx) ctx.onKey(function (ev) { return ev.phase === "up" ? onKeyUp({ keyCode: ev.key }) : keyDown(ev.key); });
    // touch: put the selector on the tapped control BEFORE its onclick runs. On the
    // content only: the SDK's scrollport capture swallows the click that ends a drag first.
    function onTap(e) {
      var n, i;
      for (n = e.target; n && n !== container; n = n.parentNode) {
        for (i = 0; i < focusables.length; i++) if (focusables[i] === n) { focusIndex = i; paintFocus(); return; }
      }
    }
    if (container.addEventListener) container.addEventListener("click", onTap, true);

    // --- daemon frames (field names from daemon/src/server.rs) -------------
    // One handler per frame type `t`; onDaemon below dispatches to them.
    // catalog: the full store state; resets per-package errors/progress and drives the modals
    function onCatalog(msg) {
      var firstFrame, queue, i;
      catalog = msg; queueBusy = false;
      if (keepErrors) keepErrors = false; else errors = {};
      progress = {};
      restartPending = (msg.restartPending || []).slice(0);
      firstFrame = !sawCatalog; sawCatalog = true;
      if (firstFrame && msg.repaired) topMessage = msg.repaired;   // the daemon undid an interrupted install on start
      show();
      queue = msg.queue || [];
      if (modal && modal.kind === "queue") {
        if (queue.length) { showModal(); paintFocus(); }
        else { closeModal(); if (restartPending.length) openRestart(); }   // all done: a restart it needs comes next
      } else if (firstFrame && restartPending.length) openRestart();   // reopened with a restart pending
      else if (modal && modal.kind === "restart") { showModal(); paintFocus(); }
      if (!modal) for (i = 0; i < queue.length; i++) if (!postponedQueue[queue[i].id]) { openQueue(); break; }   // new from the website
    }
    // offline: sent by the host when the daemon link drops
    function onOffline() {
      catalog = null; planRequest = null;
      topMessage = ""; errors = {}; progress = {}; keepErrors = false;
      if (modal && modal.kind === "selfupd") closeModal();
      show();
    }
    // plan: the daemon's answer to our plan / plan-update / plan-usb request
    function onPlan(msg) {
      var name = msg.name, op;
      if (!planRequest || name !== planRequest.name) return;   // another client's plan
      op = planRequest.op; planRequest = null;
      if (msg.error) errors[name] = msg.error;       // refused (conflict, cycle, ...): no confirm
      else if (!modal && !drawerOpen && topScreen().kind === "page" && topScreen().name === name) {
        push({ kind: "confirm", name: name, op: op, usb: topScreen().usb, list: msg.install || [], replaces: msg.replaces || [] });
        return;
      } else topMessage = (op === "update" ? "Update" : "Install") + " of " + name + " not started: page was closed";
      show();
    }
    // progress: updated in place on the rendered card / page; only the first frame re-renders
    function onProgress(msg) {
      var name = msg.name, firstFrame = !progress[name], node;
      progress[name] = msg;
      if (name === PINNED) { if (modal && modal.kind === "selfupd") showModal(); else openModal({ kind: "selfupd", busy: true }, 0); }
      if (modal && modal.kind === "queue") { showModal(); paintFocus(); }
      node = progressNodes[name];
      if (firstFrame || !node) { show(); return; }
      node.className = "rvp-sub"; node.innerHTML = ""; node.appendChild(document.createTextNode(progText(msg)));
      setProgressBar(node.parentNode, msg);
    }
    // result: an install / uninstall / config-set / devmode-leave finished
    function onResult(msg) {
      var name = msg.name, pendingTitle;
      delete progress[name];
      if (name === PINNED && modal && modal.kind === "selfupd") closeModal();
      if (msg.op === "devmode-leave") {   // failures come as an error frame
        if (modal && modal.leave) closeModal();
        if (msg.restart) { if (restartPending.indexOf("Developer mode") < 0) restartPending.push("Developer mode"); openRestart(); }
        return;                           // the catalog that follows moves to Account
      }
      if (!msg.ok) { errors[name] = msg.error || "failed"; keepErrors = true; }
      else {
        topMessage = msg.error || (msg.op === "config-set" ? "Settings applied" : RESTART_NOTE);   // ok + error: committed, only the ro remount failed
        if (msg.restart) {
          pendingTitle = itemTitle(name);
          if (restartPending.indexOf(pendingTitle) < 0) restartPending.push(pendingTitle);   // the catalog that follows brings the full list
          show(); openRestart(); return;
        }
        if (msg.op === "config-set" && window.RevisedHMI && window.RevisedHMI.settingsApplied) window.RevisedHMI.settingsApplied(name);
      }
      show();
    }
    // error: a refused request; a busy modal gets its buttons back with the message
    function onError(msg) {
      planRequest = null;
      if (queueBusy && (msg.op === "queue-accept" || msg.op === "queue-decline")) {   // only the queue op's own refusal ends it
        queueBusy = false;
        if (modal && modal.kind === "queue") { modal.err = msg.error || "error"; showModal(); focusIndex = 2; paintFocus(); return; }
      }
      if (modal && modal.busy && modal.kind !== "selfupd") {   // reboot refused / dbus failed: buttons back
        modal.busy = false; modal.err = msg.error || "error";
        showModal(); focusIndex = 1; paintFocus(); return;
      }
      topMessage = msg.error || "error";
      show();
    }
    // pair: a fresh code for the Pair screen (also on expiry); restarts the badge and countdown
    function onPair(msg) {
      var screen = topScreen();
      if (screen.kind !== "pair") return;          // the Pair screen was left
      stopPair();
      screen.frame = msg; screen.node = null;
      show();
      pairTimers.stop = drawQr(screen.cv, msg.qr || []);
      countdown(screen, msg.expiresIn);
    }
    function onPairDone() {
      if (topScreen().kind !== "pair") return;
      stopPair(); stack.pop(); focusIndex = topScreen().idx; show(true);   // the catalog that follows shows the link
    }
    function onUsb(msg) {
      if (topScreen().kind !== "usb") return;
      topScreen().items = msg.items || [];
      show();
    }
    // asset: an icon or screenshot we asked for; fill every node waiting on it
    function onAsset(msg) {
      var key = msg.name + "/" + msg.kind + "/" + msg.i, i;
      assetFrames[key] = msg;
      if (assetWaiters[key]) { for (i = 0; i < assetWaiters[key].length; i++) fillAsset(assetWaiters[key][i], msg); delete assetWaiters[key]; }
    }
    function onDaemon(msg) {
      if (!msg || !msg.t) return;
      var type = msg.t;
      if (type === "catalog") onCatalog(msg);
      else if (type === "offline") onOffline();
      else if (type === "plan") onPlan(msg);
      else if (type === "progress") onProgress(msg);
      else if (type === "result") onResult(msg);
      else if (type === "error") onError(msg);
      else if (type === "pair") onPair(msg);
      else if (type === "pair-done") onPairDone();
      else if (type === "usb") onUsb(msg);
      else if (type === "asset") onAsset(msg);
      // anything else (rebooting): the restart modal already says so
    }

    // --- first paint and the controller handed back to the host -------------
    show(true);

    return {
      teardown: function () {
        leavePair();
        try { window.removeEventListener("keydown", onKey, true); } catch (e) {}
        try { window.removeEventListener("keyup", onKeyUp, true); } catch (e) {}
        try { container.removeEventListener("click", onTap, true); } catch (e) {}
        for (var i = 0; i < chromeNodes.length; i++) {
          if (chromeNodes[i].parentNode) chromeNodes[i].parentNode.removeChild(chromeNodes[i]);
        }
      },
      onDaemon: onDaemon,
      key: onKey,
      keyUp: onKeyUp,
      push: push,
      pop: pop
    };
  }

  return { injectStyles: injectStyles, render: render };
})();

// ---- SDK shim: register as the store app (window.__rvpDaemon is defined by the injector) ----
if (window.RevisedHMI && window.RevisedHMI.register) {
  (function () {
    var live = null;   // { ctl, off } of the open overlay
    window.RevisedHMI.register("cmu-re-store/store", {
      open: function (ctx) {
        var d = window.__rvpDaemon, l, ctl;
        RevisedTestApp.injectStyles();
        ctl = RevisedTestApp.render(ctx.root, function (evt) { if (d) d.send(evt); }, { ctx: ctx });
        live = { ctl: ctl, off: d ? d.onFrame(ctl.onDaemon) : null };
        if (d) {
          l = d.last();
          if (l) ctl.onDaemon(l);   // show the cached list at once, then ask for a fresh one
          d.send({ control: "store", action: "catalog", value: null, ts: +new Date() });
        }
        return null;   // no drag hooks: the SDK owns scrolling, the store calls ctx.scrollTo
      },
      close: function () {
        if (!live) return;
        if (live.off) live.off();
        live.ctl.teardown();
        live = null;
      }
    });
  })();
}

// CommonJS escape hatch (harmless in Presto).
if (typeof module !== "undefined" && module.exports) module.exports = RevisedTestApp;
