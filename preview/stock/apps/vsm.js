// Engine oil level app module: one gauge screen fed by one msg. Read-only.
//
// Contract ids (names only), read from the stock vsm app (its _contextTable and _messageTable):
//   vsm  FluidlevelGauge   payload { Level }   Level is one of NotReady, UnderMeasurement, Normal_Level_quarter, Normal_Level_half,
//                          Normal_Level_3Quarters, Normal_Level_Full, LowLevel, Over_High_Level_GE, Over_High_Level_DE,
//                          Extreme_Low_Level, Extreme_High_Level, GrayOut, systemMalfunction
//   screens  EngineOilLevel
// Entry: system SelectVehicleStatusMonitor opens the Vehicle Status Monitor sub-list, whose engine oil level item sends SelectEngineOilLevel (both in routes.json). state.vsm.level.
//
// after.connect: the stock handler stores the level in a page-wide cache and draws it whenever the screen is up, so the msg is
// sent once per page on connect. A level outside the set above is not sent.
// Variants. The gauge draws one level at a time; the sim shows Normal_Level_3Quarters. The other levels are state values only.
// Inert: the screen has no controls. No GUI-driven change, so the state never changes.

var LEVELS = ["NotReady", "UnderMeasurement", "Normal_Level_quarter", "Normal_Level_half", "Normal_Level_3Quarters", "Normal_Level_Full", "LowLevel",
  "Over_High_Level_GE", "Over_High_Level_DE", "Extreme_Low_Level", "Extreme_High_Level", "GrayOut", "systemMalfunction"];

module.exports = {
  after: {
    connect: function (s) {
      var l = s.vsm && s.vsm.level;
      if (LEVELS.indexOf(l) < 0) return [];
      return [{ msgType: "msg", msgId: "FluidlevelGauge", uiaId: "vsm", params: { payload: { Level: l } } }];
    }
  }
};
