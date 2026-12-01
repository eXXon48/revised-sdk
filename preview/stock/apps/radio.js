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
//   events  SelectSeekNext, SelectSeekPrevious                                  seek buttons, short press (the hold sends the Forced events)
//   events  SelectScan                      <band> ScanStatus { ScanOn }                toggle; scanning itself is not emulated
//   events  UpdateAutoMemory                <band> AutoMStatusInfo { AutoMStatus: "AVAILABLE" }   the list update ends at once
//   events  SelectStationFrequency          payload { AMStationData { AMFrequency } }   AM auto memory row
//   events  SelectHD                        amradio HdStatusInfo { hdStatus: "HD_ON" | "HD_OFF" }   AM HD toggle
//   dbapi   radio/FmAutoMemoryList, radio/AmAutoMemoryList   { eCode, totalCount, autoMemoryList [{ stationName, frequency, piCode }] }
//   routes  SelectAutoMemory (AutoMemory), SelectTune (Tune), SelectHDChannels (fmradio HDChannels), SelectSettings (audiosettings)
// The auto memory list shows the station list of state. The AM screen has no list request of its own.
// Control panel of the North America variant, which is the one shown (the sim never sends RegionInformation, so the apps keep
// their default region). Every button of the stock FM and AM tables is mapped except:
//   SelectiTunesTagging   starts disabled and only a TaggingStates message enables it; none is sent, so it cannot be pressed
//   SelectStationList     is in the EU and Japan tables only
//   SelectTrafficAlert, SelectFMSettings   are in the EU table only
// common/Global.AddToFavorites, sent by a long press of the Favorites button (NowPlaying) and of the centre of the Tune dial in both
// apps, is a common event: favorites.js answers it for the FMRadio and AMRadio sources. The stock GUI names no outcome, so the simulator
// picks one: the tuned station is stored in the first free favorites slot and the favorites screens show it afterwards.
// StationFrequencyShortPress, a short press of the centre of the Tune dial (the dial lives on the Tune screen only), is sent in both apps and the
// stock GUI names no outcome. The simulator picks: the dial already tunes with its turns (TuneUp, TuneDown), so the press confirms the tuned
// station and goes Back (routes.json), with the tuner state as it was.
//
// FM genre seek. The AutoMemory row "Genre Seek" sends SelectGenreSeek and opens the GenreSeek screen, which shows the tuner like NowPlaying
// with a genre button (SelectChangeGenre) and the seek buttons. ChangeGenre lists the genres; the stock GUI hard-codes that list (the North
// America list is the RBDS one, indices 1 to 26 and 29) and sends SelectStationGenre { genreName: <index> }, or SelectStationAll for the first
// row. The simulator keeps the choice in state.fmradio.genre (0 = all stations; a station has its genre index in pty), tunes the next station
// of that genre at or above the tuned frequency, goes back to GenreSeek, and on GenreSeek the seek buttons step through that genre only.
// FM HD tuner. SelectHDRadioOn and SelectHDRadioOff flip state.fmradio.hd and answer SettingStatus { setting_type: "HD_SETTING", setting_mode }.
// HDTunerStatusInfo { HDTunerStatus { current_playing_sps, HD_radio_error, channel_type, transmission_type, available_sps [8 booleans] },
// PrevTransmission_type, PrevChannelType } is what the screen builds its station rows from: it is sent on connect and with every reply that
// can change the station. A station lists its HD sub-channels in hdSps (0 = the main channel, SPS_NONE). SelectHDChannel { FMStationData {
// FMFrequency, FMPiCode, FMHDSpsNo } } makes that sub-channel current (state.fmradio.sps) and is answered with HDTunerStatusInfo, which moves
// the active mark of the rows and the HD label of NowPlaying. A sub-channel the station does not offer, or a row event while HD is off, is
// ignored. The sub-channel's own track text (FmNowPlayingMetadata) is not emulated.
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
  setFreq(r, r.min + (((i % span) + span) % span) * step(band, s));
}

// a new frequency drops the HD sub-channel of the old station
function setFreq(r, f) {
  if (f !== r.freq) { r.freq = f; r.sps = 0; }
}

// jump to the next station up or down the list, wrapping at the ends; pty limits the stations to one genre
function seek(band, s, dir, pty) {
  var r = s[band], f = r.stations.filter(function (x) { return !pty || x.pty === pty; })
    .map(function (x) { return x.frequency; }).sort(function (a, b) { return a - b; });
  if (!f.length) return;
  var up = f.filter(function (x) { return x > r.freq; }), down = f.filter(function (x) { return x < r.freq; });
  setFreq(r, dir > 0 ? (up.length ? up[0] : f[0]) : (down.length ? down[down.length - 1] : f[f.length - 1]));
}

// GenreSeek is not answered with PtyInfo, which the stock tuner sends from the air, so the genre label of the
// screen keeps its default.
function msg(band, msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: band, params: { payload: payload } }; }
function scan(band, s) { return msg(band, "ScanStatus", { ScanOn: !!s[band].scan }); }
function hd(s) { return msg("amradio", "HdStatusInfo", { hdStatus: s.amradio.hd ? "HD_ON" : "HD_OFF" }); }

// genre indices of the North America (RBDS) list of the ChangeGenre screen
function isGenre(n) { return typeof n === "number" && n % 1 === 0 && ((n >= 1 && n <= 26) || n === 29); }

function stationAt(r) { return r.stations.filter(function (x) { return x.frequency === r.freq; })[0]; }
function hdSetting(s) { return msg("fmradio", "SettingStatus", { setting_type: "HD_SETTING", setting_mode: s.fmradio.hd ? "ON" : "OFF" }); }

// the HD state of the tuned station: a station without sub-channels is analog only
function hdTuner(s) {
  var r = s.fmradio, st = stationAt(r), sps = st ? st.hdSps || [] : [], digital = sps.length > 0, avail = [], i;
  for (i = 0; i < 8; i++) avail.push(sps.indexOf(i) >= 0);
  var channel = digital ? "DIGITAL_CHANNEL" : "ANALOG_CHANNEL", transmission = digital ? "DIGITAL_TRANSMISSION" : "ANALOG_TRANSMISSION";
  return msg("fmradio", "HDTunerStatusInfo", {
    HDTunerStatus: { current_playing_sps: digital && r.sps ? "SPS" + r.sps : "SPS_NONE", HD_radio_error: false, channel_type: channel,
      transmission_type: transmission, available_sps: avail },
    PrevTransmission_type: transmission, PrevChannelType: channel });
}

// "SPS_NONE" is the main channel, "SPS1" to "SPS7" the sub-channels; -1 for anything else
function spsIndex(v) { return v === "SPS_NONE" ? 0 : (/^SPS[1-7]$/.test(String(v)) ? Number(String(v).slice(3)) : -1); }

function radio(band) {
  function reply(s) { return { frames: [status(band, s)].concat(band === "fmradio" ? [hdTuner(s)] : []) }; }
  function list(s) { return s[band].stations.map(function (x) { return { stationName: x.stationName, frequency: x.frequency / unit(band), piCode: x.piCode }; }); }
  function stepper(dir) { return function (s, p) { tune(band, s, dir * (p.stepCount || 1)); return reply(s); }; }
  // on the GenreSeek screen the seek buttons stay inside the chosen genre
  function seeker(dir) {
    return function (s, p, top) { seek(band, s, dir, top === "fmradio/GenreSeek" ? s.fmradio.genre : 0); return reply(s); };
  }
  var m = {
    after: {},
    ctx: {
      NowPlaying: function (s) { return [status(band, s), scan(band, s)].concat(band === "amradio" ? [hd(s)] : []); },
      Tune: function (s) { return [status(band, s)]; }
    },
    events: {
      TuneUp: stepper(1), TuneDown: stepper(-1),
      ForcedSeekNextStart: seeker(1), ForcedSeekPreviousStart: seeker(-1),
      SelectSeekNext: seeker(1), SelectSeekPrevious: seeker(-1),
      SelectScan: function (s) { s[band].scan = !s[band].scan; return { frames: [scan(band, s)] }; },
      UpdateAutoMemory: function () { return { frames: [msg(band, "AutoMStatusInfo", { AutoMStatus: "AVAILABLE" })] }; },
      SelectFavoritesStation: function (s, p) {
        var f = p.radioData && Math.round(p.radioData.frequency * unit(band));
        if (onGrid(band, s, f)) setFreq(s[band], f);   // an out-of-band or off-grid preset is ignored
        return reply(s);
      }
    }
  };
  m.dbapi = {};
  m.dbapi["radio/" + (band === "fmradio" ? "Fm" : "Am") + "AutoMemoryList"] = function (s) {
    return { eCode: 0, totalCount: s[band].stations.length, autoMemoryList: list(s) };
  };
  if (band === "amradio") {
    m.events.SelectStationFrequency = function (s, p) {
      var f = p.AMStationData && p.AMStationData.AMFrequency;
      if (onGrid(band, s, f)) setFreq(s[band], f);
      return reply(s);
    };
    m.events.SelectHD = function (s) { s.amradio.hd = !s.amradio.hd; return { frames: [hd(s)] }; };
  }
  if (band === "fmradio") {
    m.ctx.NowPlaying = function (s) { return [status(band, s), scan(band, s), hdTuner(s)]; };
    m.ctx.GenreSeek = function (s) { return [status(band, s), hdTuner(s)]; };
    m.after.connect = function (s) { return [hdSetting(s), hdTuner(s)]; };
    m.events.SelectHDRadioOn = function (s) { s.fmradio.hd = true; return { frames: [hdSetting(s)] }; };
    m.events.SelectHDRadioOff = function (s) { s.fmradio.hd = false; return { frames: [hdSetting(s)] }; };
    m.events.SelectHDChannel = function (s, p) {
      var d = p.FMStationData, r = s.fmradio, st = stationAt(r), n = d ? spsIndex(d.FMHDSpsNo) : -1;
      if (!r.hd || !st || !d || Math.round(d.FMFrequency * 1000) !== r.freq || (st.hdSps || []).indexOf(n) < 0) return {};
      r.sps = n;
      return { frames: [hdTuner(s)] };
    };
    m.events.SelectStationGenre = function (s, p) {
      var r = s.fmradio, n = p.genreName, cur = stationAt(r);
      if (!isGenre(n)) return {};
      r.genre = n;
      if (!cur || cur.pty !== n) seek(band, s, 1, n);   // the next station of the genre, wrapping; none in the genre leaves the tuner alone
      return { frames: reply(s).frames, go: "back" };
    };
    m.events.SelectStationAll = function (s) { s.fmradio.genre = 0; return { go: "back" }; };
    m.ctx.StationList = function () {
      return [{ msgType: "msg", msgId: "StationListStatusInfo", uiaId: band, params: { payload: { StationListStatus: "AVAILABLE" } } }];
    };
    m.events.SelectStationName = function (s, p) {
      if (p.FMStationData) setFreq(s[band], Math.round(p.FMStationData.FMFrequency * 1000));
      return reply(s);
    };
    m.dbapi["radio/FmStationList"] = function (s) {
      return { eCode: 0, count: s.fmradio.stations.length, totalCount: s.fmradio.stations.length, stationList: s.fmradio.stations.map(function (x) {
        return { stationName: x.stationName, frequency: x.frequency / 1000, genre: x.genre, piCode: x.piCode };
      }) };
    };
  }
  return m;
}

module.exports = { apps: { fmradio: radio("fmradio"), amradio: radio("amradio") }, onGrid: onGrid };
