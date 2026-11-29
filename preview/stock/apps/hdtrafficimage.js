// HD traffic image app module: the traffic image screen in its no-tiles state.
//
// Contract ids (names only), read from the stock hdtrafficimage app (its _contextTable and _messageTable):
//   hdtrafficimage  HDTuneStatus   payload { HDStatus }   0 = no HD signal tuned, 1 = tuned
//   screens  HDTrafficImage
// Entry: system SelectHDTrafficImage (Applications list), in routes.json. state.hdtrafficimage.hdStatus.
//
// after.connect: the stock handler keeps the status in a page-wide cache and the screen reads it when drawn, so the msg goes once
// per page on connect. A status other than 0 or 1 is not sent.
// Variants. The tuned side (traffic image tiles) needs a broadcast image: the simulator shows the stock no-signal state
// (HDStatus 0) and the tiles are not reachable. No tile data is invented.
// Inert: the screen has no controls and sends no events. No GUI-driven change, so the state never changes.

module.exports = {
  after: {
    connect: function (s) {
      var v = s.hdtrafficimage && s.hdtrafficimage.hdStatus;
      if (v !== 0 && v !== 1) return [];
      return [{ msgType: "msg", msgId: "HDTuneStatus", uiaId: "hdtrafficimage", params: { payload: { HDStatus: v } } }];
    }
  }
};
