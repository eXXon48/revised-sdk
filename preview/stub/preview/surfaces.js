/* Preview stand-in for native surfaces  (ES5 / Opera-Presto safe, ASCII only)
 * ----------------------------------------------------------------------------
 * PREVIEW ONLY. Loaded by the preview copy of the injector. On the unit, some
 * screens are an empty hole in the Opera layer and a native layer shows through
 * (navigation map, reverse camera, projection). The preview has no native layer,
 * so such a screen would look empty or broken.
 *
 * The page reads the stock context entry of the screen that is showing, through
 * the framework's own accessors:
 *   framework.getAppInstance(framework.getCurrentApp()).getContextTableEntry(framework.getCurrCtxtId())
 * and decides from that entry alone (decide(), a plain function). A labelled box is
 * then painted behind the GUI. It sits under every GUI element (z-index -1 on a
 * child of the transparent body), so the status bar, the left button and the
 * controls of the context stay visible and clickable. Nothing is drawn for a context
 * that needs no native layer.
 *
 * Two rules decide whether a box is painted, both read from the stock entry:
 *   1. properties.visibleSurfaces names a surface that is not an Opera surface
 *      (Opera is JCI_OPERA_PRIMARY). The label comes from the surface family.
 *   2. no such surface, but the entry uses the NoCtrlTmplt template with
 *      common/images/FullTransparent.png as its background. This rule reads the
 *      background image, not a surface: the Android Auto and CarPlay screens declare
 *      no surface, and a transparent no-control screen is how the stock GUI leaves
 *      the hole that the projection layer fills. Labelled "Projection"; the third
 *      line names the template and the background instead of a surface.
 * Only the label depends on the family. Which screens get a box is not listed here.
 *
 * Not painted: the system transition logos (EXCLUDED below). They are momentary
 * animations, not a missing picture, and a box would flash on every transition. They
 * are excluded by name, and the exclusion also covers rule 2 because they use the
 * same template and background.
 *
 * The framework has no event for a context change, so the entry is looked at a few
 * times a second. The template and the current context are switched in one step, so
 * the box follows the showing screen. One difference from the car: there the native
 * layer is hidden when the transition away ends, here the box goes as soon as the
 * next screen is current.
 *
 * The styling is inline CSS on one div: no stylesheet and no image.
 * Node (the selftest) loads this file and calls decide(); there is no window then.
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

  function labelFor(name) {
    var i;
    for (i = 0; i < FAMILIES.length; i++) {
      if (name.indexOf(FAMILIES[i][0]) === 0) return FAMILIES[i][1];
    }
    return OTHER;
  }

  // stock context table entry -> {label, note, detail}, or null when no box belongs there
  function decide(entry) {
    var props = entry && entry.properties, all = (props && props.visibleSurfaces) || [], out = [], i, bg;
    for (i = 0; i < all.length; i++) {
      if (EXCLUDED.indexOf(all[i]) >= 0) return null;
      if (all[i].indexOf(OPERA_PREFIX) !== 0) out.push(all[i]);
    }
    if (out.length) return { label: labelFor(out[0]), note: NOTE, detail: out.join(", ") };
    bg = props && props.customBgImage;
    if (entry && entry.template === HOLE_TEMPLATE && typeof bg === "string" && bg.substr(bg.length - HOLE_BG.length) === HOLE_BG) {
      return { label: "Projection", note: NOTE, detail: HOLE_TEMPLATE + ", background " + HOLE_BG };
    }
    return null;
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { decide: decide };
  if (typeof window === "undefined") return;

  var shown = "";   // key of what is currently painted

  function currentEntry() {
    var fw = window.framework, app, uia, ctxt;
    if (!fw || !fw.getCurrentApp || !fw.getAppInstance || !fw.getCurrCtxtId) return null;
    uia = fw.getCurrentApp(); ctxt = fw.getCurrCtxtId();
    app = uia && fw.getAppInstance(uia);
    return (app && ctxt && app.getContextTableEntry && app.getContextTableEntry(ctxt)) || null;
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
    line(box, si.note, 18, "#a9b4bf", 220);
    line(box, si.detail, 12, "#7f8b97", 256);
    document.body.appendChild(box);
  }

  setInterval(function () {
    var si = decide(currentEntry()), key = si ? si.label + "|" + si.detail : "";
    if (key === shown) return;
    shown = key;
    paint(si);
  }, 200);
})();
