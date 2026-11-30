/* Preview stand-in for native surfaces  (ES5 / Opera-Presto safe, ASCII only)
 * ----------------------------------------------------------------------------
 * PREVIEW ONLY. Loaded by the preview copy of the injector. On the unit, some
 * screens are an empty hole in the Opera layer and a native layer shows through
 * (navigation map, reverse camera, TV video, the start and exit logos). The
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
 * Only the label depends on the surface family. Which screens get a box is not
 * listed anywhere here; it follows the stock data.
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

  var shown = "";   // key of the surfaces currently painted

  function nativeSurfaces() {
    var all = (window.framework && window.framework._visibleSurfaces) || [], out = [], i;
    for (i = 0; i < all.length; i++) {
      if (all[i].indexOf(OPERA_PREFIX) !== 0) out.push(all[i]);
    }
    return out;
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

  function paint(names) {
    var old = document.getElementById(BOX_ID), box;
    if (old) old.parentNode.removeChild(old);
    if (!names.length || !document.body) return;
    box = document.createElement("div");
    box.id = BOX_ID;
    box.style.cssText = "position:absolute;left:0;top:0;width:800px;height:480px;z-index:-1;background:#26303b";
    line(box, labelFor(names[0]), 34, "#e6ebf0", 170);
    line(box, NOTE, 18, "#a9b4bf", 220);
    line(box, names.join(", "), 12, "#7f8b97", 256);
    document.body.appendChild(box);
  }

  // The framework offers no change event for the surface list, so look at it a few times a second.
  setInterval(function () {
    var names = nativeSurfaces(), key = names.join(",");
    if (key === shown) return;
    shown = key;
    paint(names);
  }, 200);
})();
