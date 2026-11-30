/* Preview stand-in for native surfaces  (ES5 / Opera-Presto safe, ASCII only)
 * ----------------------------------------------------------------------------
 * PREVIEW ONLY. Loaded by the preview copy of the injector. On the unit, some
 * screens are an empty hole in the Opera layer and a native layer shows through
 * (navigation map, reverse camera, TV video, projection). The
 * preview has no native layer, so such a screen would look empty or broken.
 *
 * The page asks the stock framework which surfaces the showing context needs:
 * framework._visibleSurfaces is filled from properties.visibleSurfaces of the
 * stock context table, and Opera itself is always in it as JCI_OPERA_PRIMARY.
 * Any other name is a native surface, and then a labelled box is painted behind
 * the GUI. The box sits under every GUI element (z-index -1 on a child of the
 * transparent body), so the status bar, the left button and the controls of the
 * context stay visible and clickable. Nothing is drawn for an Opera-only context.
 *
 * Two rules decide whether a box is painted, both read from stock data:
 *   1. the surface list above holds a name that is not an Opera surface;
 *   2. no such surface, but the showing context uses the NoCtrlTmplt template with
 *      common/images/FullTransparent.png as its background. This rule reads the
 *      background image, not a surface: the Android Auto and CarPlay screens declare
 *      no surface, and a transparent no-control screen is how the stock GUI leaves
 *      the hole that the projection layer fills. Labelled "Projection"; the third
 *      line names the template and the background instead of a surface.
 * Only the label depends on the family. Which screens get a box is not listed here.
 *
 * Not painted: the system transition logos (below). They are momentary animations,
 * not a missing picture, and a box would flash on every transition. They are excluded
 * by name, and the exclusion also covers rule 2 because they use the same template
 * and background.
 *
 * The styling is inline CSS on one div: no stylesheet and no image.
 */
(function () {
  "use strict";

  var OPERA_PREFIX = "JCI_OPERA_";
  var BOX_ID = "rvp-surface-standin";
  var NOTE = "native surface, not rendered in the preview";
  // surface name prefix -> label; the first match decides
  var FAMILIES = [
    ["NNG_NAVI_", "Navigation map"],
    ["NATGUI_SURFACE", "Reverse camera"]
  ];
  var OTHER = "Native layer";
  // transition animations of the system app: never a stand-in
  var EXCLUDED = ["TRANLOGO_SURFACE", "TRANLOGOEND_SURFACE", "QUICKTRANLOGO_SURFACE", "EXITLOGO_SURFACE"];
  var HOLE_TEMPLATE = "NoCtrlTmplt";
  var HOLE_BG = "FullTransparent.png";

  var shown = "";     // key of what is currently painted
  var pending = "";   // key seen on the last poll, not yet painted

  // -> {label, detail} or null
  function standIn() {
    var fw = window.framework, all = (fw && fw._visibleSurfaces) || [], out = [], i, t, bg;
    for (i = 0; i < all.length; i++) {
      if (EXCLUDED.indexOf(all[i]) >= 0) return null;
      if (all[i].indexOf(OPERA_PREFIX) !== 0) out.push(all[i]);
    }
    if (out.length) return { label: labelFor(out[0]), detail: out.join(", ") };
    t = fw && fw._currTmpltInstance;
    bg = t && t.properties && t.properties.customBgImage;
    if (t && t.templateName === HOLE_TEMPLATE && typeof bg === "string" && bg.substr(bg.length - HOLE_BG.length) === HOLE_BG) {
      return { label: "Projection", detail: HOLE_TEMPLATE + ", background " + HOLE_BG };
    }
    return null;
  }

  function labelFor(name) {
    var i;
    for (i = 0; i < FAMILIES.length; i++) {
      if (name.indexOf(FAMILIES[i][0]) === 0) return FAMILIES[i][1];
    }
    return OTHER;
  }

  function line(box, text, size, color, top) {
    var d = document.createElement("div");
    d.style.cssText = "position:absolute;left:0;width:800px;text-align:center;top:" + top + "px;font:" + size + "px Arial,sans-serif;color:" + color;
    d.appendChild(document.createTextNode(text));
    box.appendChild(d);
  }

  function paint(si) {
    var old = document.getElementById(BOX_ID), box;
    if (old) old.parentNode.removeChild(old);
    if (!si || !document.body) return;
    box = document.createElement("div");
    box.id = BOX_ID;
    box.style.cssText = "position:absolute;left:0;top:0;width:800px;height:480px;z-index:-1;background:#26303b";
    line(box, si.label, 34, "#e6ebf0", 170);
    line(box, NOTE, 18, "#a9b4bf", 220);
    line(box, si.detail, 12, "#7f8b97", 256);
    document.body.appendChild(box);
  }

  // The framework offers no change event for the surface list, so look at it, and at the current template, a few times a second.
  setInterval(function () {
    var si = standIn(), key = si ? si.label + "|" + si.detail : "";
    if (key === shown) { pending = key; return; }
    // the surface list and the template are updated by separate framework steps: paint only a state seen on two polls in a row
    if (key !== pending) { pending = key; return; }
    shown = key;
    paint(si);
  }, 200);
})();
