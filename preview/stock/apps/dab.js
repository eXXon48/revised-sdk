// DAB radio app module: now playing, service seek, band, link and traffic announcement settings, the ensemble list.
//
// Contract ids (names only), read from the stock dab app and the stock uia library that sends its status:
//   dab  ChannelInfo           payload.ChannelInfo { chNum, ensId, sid, cmpId }       the tuned service
//   dab  DabTunerStatus        payload.DabTunerStatus { operation_mode, error_status }   NORMAL_RECIEVING_MODE, STATUS_NO_ERROR
//   dab  MeataDataInfoChange   payload.MetadataChangeDetails { metadata_radio_text_changed, dlplus_content_type }   the GUI asks for the names again
//   dab  ScanStatus            payload { ScanOn }
//   dab  DABTAStatus           payload { DABTASetting }
//   dab  BandSettingStatus     payload { Band: "BAND_BAND3" | "BAND_LBAND" | "BAND_BOTH" }
//   dab  BandSelectConfigStatus   payload { ConfigStatus }              the band row is offered
//   dab  RadioTextSettingStatus   payload { TextMode: "RADIO_TEXT_SETTING_ON" | "RADIO_TEXT_SETTING_OFF" }
//   dab  DabLinkSettingInfo    payload.LinkInfo { setting_type: "DAB_LINK_SETTING" | "FM_LINK_SETTING", setting_mode: "LINK_SETTING_ON" | "LINK_SETTING_OFF" }
//   dab  EnsembleListStatus    payload { ListStatus }                   true makes the GUI request the ensemble list
//   dbapi  radio/DabNowPlayingContext   reply { eCode, ensembleName, componentName, serviceName }
//   dbapi  radio/DabEnsembleList        reply { eCode, totalCount, ensembleList [{ ensId, chNumber, ensName }] }
//   screens  NowPlaying, DABSettings, DABBands, EnsembleList (frames only, not reachable from the GUI)
//   events   SelectSeekNext, SelectSeekPrevious               seek buttons, short press
//   events   ForcedSeekNextStart, ForcedSeekPreviousStart     seek buttons, hold (the Stop events need no answer)
//   events   SelectScan, TAToggle                              toggles
//   events   BandIIISelected, LBandSelected, BOTHSelected      band list rows
//   events   Update_DAB_FM_Link, Update_DAB_DAB_Link, UpdateRadioText   payload { OnOffFlag }   settings switches; UpdateRadioText answers RadioTextSettingStatus
//   events   SelectEnsembleID                                  payload { ensembleID }
//   events   DisplayEnsembleList, DisplayDABSettings, DisplayBandSettings, SelectSource, SelectSettings, SelectFavorites   navigation (routes.json)
// state.dab.services lists the services in tuning order; each names its ensemble by ensId.
//
// Variants. The band row is on (BandSelectConfigStatus true) and the DAB-FM link settings are both listed; the
// regional variant without the band row is not shown. Radio text starts off (state.dab.radioText). The Radio Text switch turns it on; the
// GUI then asks for the DabNowPlayingMetadata list when NowPlaying opens, and that request is not emulated, so NowPlaying shows no radio
// text. The DabDLPlusNowPlayingMetadata request is sent only for a dlplus_content_type other than DLPLUS_NONE, which the simulator never sends.
// EnsembleList: the stock screen draws its rows once from a cache that EnsembleListStatus fills (through the
// DabEnsembleList request), so that message is sent on connect, before the screen can open. DisplayEnsembleList
// is sent only from the station list menu, and DisplayStationList is not emulated (no route), so the ensemble
// list is not reachable from the GUI; only the screen frames and the cache are covered.
// Not emulated: the station (component) list and its staged loading, the list update, the traffic
// announcement dialogs, DabLinkSettingInfo changes sent by the tuner and the FM link mode.

var BANDS = { BandIIISelected: "BAND_BAND3", LBandSelected: "BAND_LBAND", BOTHSelected: "BAND_BOTH" };

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "dab", params: { payload: payload } }; }

function current(d) { return d.services[d.service]; }

function ensemble(d, ensId) { return d.ensembles.filter(function (e) { return e.ensId === ensId; })[0]; }

// the tuned service and the request for its names
function channel(d) {
  var c = current(d);
  return [
    msg("ChannelInfo", { ChannelInfo: { chNum: c.chNum, ensId: c.ensId, sid: c.sid, cmpId: c.cmpId } }),
    msg("MeataDataInfoChange", { MetadataChangeDetails: { metadata_radio_text_changed: false, dlplus_content_type: "DLPLUS_NONE" } })
  ];
}

function link(type, on) { return msg("DabLinkSettingInfo", { LinkInfo: { setting_type: type, setting_mode: on ? "LINK_SETTING_ON" : "LINK_SETTING_OFF" } }); }
function radioText(d) { return msg("RadioTextSettingStatus", { TextMode: d.radioText ? "RADIO_TEXT_SETTING_ON" : "RADIO_TEXT_SETTING_OFF" }); }
function band(d) { return msg("BandSettingStatus", { Band: d.band }); }

// move by n services, wrapping past either end of the list
function seek(n) {
  return function (s) {
    var d = s.dab;
    if (!d.services.length) return {};
    d.service = (d.service + n + d.services.length) % d.services.length;
    return { frames: channel(d) };
  };
}

function flag(key, msgId, field) {
  return function (s) {
    s.dab[key] = !s.dab[key];
    var p = {}; p[field] = s.dab[key];
    return { frames: [msg(msgId, p)] };
  };
}

function setRadioText(s, p) {
  if (!p || (p.OnOffFlag !== true && p.OnOffFlag !== false)) return {};
  s.dab.radioText = p.OnOffFlag;
  return { frames: [radioText(s.dab)] };
}

function setLink(key, type) {
  return function (s, p) {
    if (p.OnOffFlag !== true && p.OnOffFlag !== false) return {};
    s.dab[key] = p.OnOffFlag;
    return { frames: [link(type, p.OnOffFlag)] };
  };
}

var events = {
  ForcedSeekNextStart: seek(1),
  ForcedSeekPreviousStart: seek(-1),
  SelectSeekNext: seek(1),   // a short press of the seek buttons; the hold sends the Forced events
  SelectSeekPrevious: seek(-1),
  SelectScan: flag("scan", "ScanStatus", "ScanOn"),
  TAToggle: flag("ta", "DABTAStatus", "DABTASetting"),
  Update_DAB_FM_Link: setLink("fmLink", "FM_LINK_SETTING"),
  Update_DAB_DAB_Link: setLink("dabLink", "DAB_LINK_SETTING"),
  UpdateRadioText: setRadioText,
  SelectEnsembleID: function (s, p) {
    var d = s.dab, e = ensemble(d, p.ensembleID), i;
    if (!e) return {};
    for (i = 0; i < d.services.length; i++) if (d.services[i].ensId === e.ensId) { d.service = i; return { frames: channel(d) }; }
    return {};   // an ensemble without services cannot be tuned
  }
};
Object.keys(BANDS).forEach(function (id) {
  events[id] = function (s) { s.dab.band = BANDS[id]; return { frames: [band(s.dab)] }; };
});

module.exports = {
  ctx: {
    NowPlaying: function (s) {
      var d = s.dab;
      if (!current(d)) return [];
      return channel(d).slice(0, 1).concat(msg("DabTunerStatus", { DabTunerStatus: { operation_mode: d.operationMode, error_status: d.errorStatus } }));
    },
    DABBands: function (s) { return [band(s.dab)]; }
  },
  events: events,
  dbapi: {
    "radio/DabNowPlayingContext": function (s) {
      var c = current(s.dab), e = c && ensemble(s.dab, c.ensId);
      if (!c) return { eCode: 1 };
      return { eCode: 0, ensembleName: e ? e.ensName : "", componentName: c.componentName, serviceName: c.serviceName };
    },
    "radio/DabEnsembleList": function (s) {
      return { eCode: 0, totalCount: s.dab.ensembles.length, ensembleList: s.dab.ensembles };
    }
  },
  after: {
    connect: function (s) {
      var d = s.dab;
      return [
        band(d), radioText(d),
        link("DAB_LINK_SETTING", d.dabLink), link("FM_LINK_SETTING", d.fmLink),
        msg("ScanStatus", { ScanOn: d.scan }), msg("DABTAStatus", { DABTASetting: d.ta }),
        msg("BandSelectConfigStatus", { ConfigStatus: true }),
        msg("EnsembleListStatus", { ListStatus: true })   // the GUI loads the ensemble list into its cache
      ];
    }
  }
};
