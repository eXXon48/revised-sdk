// Navigation entry app module: the map screen (a native surface) and the compass.
//
// Contract ids (names only), read from the stock emnavi app (its _contextTable and _messageTable):
//   emnavi  CurrentLocationInfo   payload { isValidInfo, showNeedle, heading, latitude, longitude, altitude, altitudeUnit }
//                                 heading is a compass point: N, NE, E, SE, S, SW, W, NW (a point the compass does not know keeps the last one)
//                                 isValidInfo 0 shows dashes; altitudeUnit KM shows kilometers and any other value shows feet
//   screens  Compass (the no-navigation compass), Active (native map surface), AddressNotFound, NaviPreparing, NaviLoading
// Entry: system SelectNavigation, in routes.json, opens Active. Its stock context declares the native navigation surfaces, so no map
// is rendered: the page paints a labelled stand-in behind the GUI (preview/stub/preview/surfaces.js). state.emnavi.location.
// The Active context change carries an empty payload: the stock handler reads params.payload.ScreenType on entry.
//
// after.connect: the stock handler keeps the location in a page-wide cache and the compass reads it when drawn, so the msg goes
// once per page on connect. A location that is not valid is not sent.
// Variants. The one entry opens either Active (the native map surface) or Compass; Active is shown. Compass stays reachable with
// `preview ctx emnavi Compass`. Active has one control, NowPlayingInfoCtrl, a now-playing
// strip that the stock context shows only when the context change carries params.payload.ScreenType "Split"; the Navigation entry
// sends no payload, so the strip stays hidden and cannot be pressed. If it were shown, its select callback would send emnavi
// IntentNowPlayingScreen to MMUI, which the car answers with the now-playing screen of the playing source. The stock source names
// no target context for that event (the choice is made natively) and no route is known, so the event is not answered and the strip
// is not shown. AddressNotFound, NaviPreparing and NaviLoading are not reached from any control.
// Inert: the compass has no controls. No GUI-driven change, so the state never changes.

var POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function num(v) { return typeof v === "number" && isFinite(v); }

module.exports = {
  // The stock Active handler reads params.payload.ScreenType when the context is entered, so the change carries an empty payload (no ScreenType).
  payload: { Active: {} },
  after: {
    connect: function (s) {
      var l = s.emnavi && s.emnavi.location;
      if (!l || (l.isValidInfo !== 0 && l.isValidInfo !== 1) || (l.showNeedle !== 0 && l.showNeedle !== 1) || typeof l.altitudeUnit !== "string" ||
        POINTS.indexOf(l.heading) < 0 || !num(l.latitude) || !num(l.longitude) || !num(l.altitude)) return [];
      return [{ msgType: "msg", msgId: "CurrentLocationInfo", uiaId: "emnavi", params: { payload: {
        isValidInfo: l.isValidInfo, showNeedle: l.showNeedle, heading: l.heading, latitude: l.latitude, longitude: l.longitude, altitude: l.altitude, altitudeUnit: l.altitudeUnit } } }];
    }
  }
};
