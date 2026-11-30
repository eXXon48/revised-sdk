// FM and AM radio app modules from one factory, radio(band): now playing, station list, tune, seek.
//
// Contract ids (names only), read from the stock fmradio and amradio apps:
//   <band>  RadioTunerStatus       payload.radioTunerStatus { freq, stationName, operationMode, picode }
//   fmradio StationListStatusInfo  payload { StationListStatus: "AVAILABLE" }   makes the GUI request the list
//   dbapi   radio/FmStationList    { eCode, count, totalCount, stationList }  frequency in MHz     AM has no list request
//   events  TuneUp, TuneDown                payload { stepCount }               tuner dial and step buttons
//   events  ForcedSeekNextStart, ForcedSeekPreviousStart                        seek buttons (the Stop events need no answer)
//   events  SelectStationName               payload { FMStationData { FMFrequency } }    FM list item
//   events  SelectFavoritesStation          payload { radioData { frequency } }          preset button
// Inert: StationFrequencyShortPress, which the stock app sends when the centre of the tuner dial is pressed, has no
// handler; the press does nothing here and the tune events above are the working controls.
// operationMode NORMAL_MODE is the settled state; the SEEK_* modes only describe a seek in flight.

// State holds kHz for both bands; the GUI reads FM in MHz (88.1) and AM in kHz (1000).
function unit(band) { return band === "fmradio" ? 1000 : 1; }

function status(band, s) {
  var r = s[band], st = r.stations.filter(function (x) { return x.frequency === r.freq; })[0];
  return { msgType: "msg", msgId: "RadioTunerStatus", uiaId: band, params: { payload: { radioTunerStatus: {
    freq: r.freq / unit(band), stationName: st ? st.stationName : "", operationMode: "NORMAL_MODE", picode: st ? st.piCode : 0 } } } };
}

// a frequency the tuner can sit on: inside the band and on its step grid
function onGrid(band, s, f) {
  var r = s[band];
  return typeof f === "number" && f % 1 === 0 && f >= r.min && f <= r.max && (f - r.min) % step(band, s) === 0;
}

// the tuner steps in kHz: FM by region, AM fixed
function step(band, s) { return band === "fmradio" ? (s.vehicle.region === "NA" ? 200 : 100) : s.amradio.step; }

// move by n steps, wrapping past either end of the band
function tune(band, s, n) {
  var r = s[band], span = (r.max - r.min) / step(band, s) + 1, i = (r.freq - r.min) / step(band, s) + n;
  r.freq = r.min + (((i % span) + span) % span) * step(band, s);
}

// jump to the next station up or down the list, wrapping at the ends
function seek(band, s, dir) {
  var r = s[band], f = r.stations.map(function (x) { return x.frequency; }).sort(function (a, b) { return a - b; });
  var up = f.filter(function (x) { return x > r.freq; }), down = f.filter(function (x) { return x < r.freq; });
  r.freq = dir > 0 ? (up.length ? up[0] : f[0]) : (down.length ? down[down.length - 1] : f[f.length - 1]);
}

function radio(band) {
  function reply(s) { return { frames: [status(band, s)] }; }
  function stepper(dir) { return function (s, p) { tune(band, s, dir * (p.stepCount || 1)); return reply(s); }; }
  function seeker(dir) { return function (s) { seek(band, s, dir); return reply(s); }; }
  var m = {
    ctx: { NowPlaying: function (s) { return [status(band, s)]; } },
    events: {
      TuneUp: stepper(1), TuneDown: stepper(-1),
      ForcedSeekNextStart: seeker(1), ForcedSeekPreviousStart: seeker(-1),
      SelectFavoritesStation: function (s, p) {
        var f = p.radioData && Math.round(p.radioData.frequency * unit(band));
        if (onGrid(band, s, f)) s[band].freq = f;   // an out-of-band or off-grid preset is ignored
        return reply(s);
      }
    }
  };
  if (band === "fmradio") {
    m.ctx.StationList = function () {
      return [{ msgType: "msg", msgId: "StationListStatusInfo", uiaId: band, params: { payload: { StationListStatus: "AVAILABLE" } } }];
    };
    m.events.SelectStationName = function (s, p) {
      if (p.FMStationData) s[band].freq = Math.round(p.FMStationData.FMFrequency * 1000);
      return reply(s);
    };
    m.dbapi = { "radio/FmStationList": function (s) {
      return { eCode: 0, count: s.fmradio.stations.length, totalCount: s.fmradio.stations.length, stationList: s.fmradio.stations.map(function (x) {
        return { stationName: x.stationName, frequency: x.frequency / 1000, genre: x.genre, piCode: x.piCode };
      }) };
    } };
  }
  return m;
}

module.exports = { apps: { fmradio: radio("fmradio"), amradio: radio("amradio") }, onGrid: onGrid };
