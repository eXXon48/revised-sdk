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
//   dab  ComponentListStatus   payload { ListStatus { status, ens_id } }   true makes the GUI request that ensemble's components
//   dab  FullListUpdateStatus  payload { FullListUpdate: "FULL_LIST_SUCCESSFUL" }   the list is complete
//   dbapi  radio/DabNowPlayingContext   reply { eCode, ensembleName, componentName, serviceName }
//   dbapi  radio/DabEnsembleList        reply { eCode, totalCount, ensembleList [{ ensId, chNumber, ensName }] }
//   dbapi  radio/DabComponentList       request { ensId, index, limit }   reply { eCode, totalCount, componentList [{ ensId, cmpId, cmpName, srvId, srvName }] }
//   screens  NowPlaying, DABSettings, DABBands, EnsembleList, StationList
//   events   SelectSeekNext, SelectSeekPrevious               seek buttons, short press
//   events   ForcedSeekNextStart, ForcedSeekPreviousStart     seek buttons, hold (the Stop events need no answer)
//   events   SelectScan, TAToggle                              toggles
//   events   BandIIISelected, LBandSelected, BOTHSelected      band list rows
//   events   Update_DAB_FM_Link, Update_DAB_DAB_Link, UpdateRadioText   payload { OnOffFlag }   settings switches; UpdateRadioText answers RadioTextSettingStatus
//   events   SelectEnsembleID                                  payload { ensembleID }
//   events   PlayComponent                                     payload { ComponentDetails { chNum, ens_id, serv_id, comp_id } }   station list row: tunes it
//   events   SelectFavoriteStation                             payload { componentDetails { chNum, ens_id, serv_id, comp_id, componentName, ensembleName, serviceName } }
//                                                              station list row long press: stores the service as a favorite
//   events   UpdateStationList                                 the list update row: the list is sent again
//   events   DisplayStationList, DisplayEnsembleList, DisplayDABSettings, DisplayBandSettings, SelectSource, SelectSettings, SelectFavorites   navigation (routes.json)
// state.dab.services lists the services in tuning order; each names its ensemble by ensId.
//
// Variants. The band row is on (BandSelectConfigStatus true) and the DAB-FM link settings are both listed; the
// regional variant without the band row is not shown. Radio text starts off (state.dab.radioText). The Radio Text switch turns it on; the
// GUI then asks for the DabNowPlayingMetadata list when NowPlaying opens, and that request is not emulated, so NowPlaying shows no radio
// text. The DabDLPlusNowPlayingMetadata request is sent only for a dlplus_content_type other than DLPLUS_NONE, which the simulator never sends.
// StationList (staged loading). Stock fills the list in stages, each one a different message: EnsembleListStatus makes the GUI read the
// ensembles (stage 2, rows greyed out), one ComponentListStatus per ensemble makes it read that ensemble's components (stage 3), and
// FullListUpdateStatus FULL_LIST_SUCCESSFUL enables the rows (stage 4). The screen shows "Updating list" with a progress indicator only
// while the tuner reports LIST_UPDATE_MODE. The simulator sends the finished list at once: the three kinds of message follow each other in
// one batch when the screen opens, so the GUI walks through the stages by itself and ends on stage 4 with every row enabled. The tuner
// never reports LIST_UPDATE_MODE, because the simulator has no clock to end it and a progress indicator that never ends is worse than none.
// The ensemble cache is filled on connect (EnsembleListStatus), so the screen can open without a full-list request. The GUI keeps its list
// cache from an earlier visit, and EnsembleListStatus empties it first, so the batch is sent on every entry and the rows are never doubled.
// The list update row (UpdateStationList) empties the GUI cache and is answered with the same batch. An ensemble without a service is left
// out. The direct full-list request (DabEnsembleAndComponentList) is made only with an empty cache and no stage, which the connect message
// rules out, so it is not emulated.
// DisplayStationList opens the screen. A row short press sends PlayComponent and tunes that service (the screen stays and moves its marker);
// a row long press sends SelectFavoriteStation, which stores the service in the first free favorites slot (favorites.js), because the stock
// GUI names no outcome for either event and the simulator picks the plausible ones. The same applies to common Global.AddToFavorites, the
// long press of the Favorites button on NowPlaying: favorites.js stores the tuned service for the DAB source.
// The ensemble list is reached from the stage 4 station list (DisplayEnsembleList row).
// Not emulated: the list update progress, the traffic announcement dialogs, DabLinkSettingInfo changes sent by the tuner and the FM link mode.

var favorites = require("./favorites");

var BANDS = { BandIIISelected: "BAND_BAND3", LBandSelected: "BAND_LBAND", BOTHSelected: "BAND_BOTH" };

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "dab", params: { payload: payload } }; }

function current(d) { return d.services[d.service]; }

function ensemble(d, ensId) { return d.ensembles.filter(function (e) { return e.ensId === ensId; })[0]; }

// the tuned service and the request for its names
// The staged load always succeeds: FULL_LIST_NOT_SUCCESSFUL, which the stock tuner sends when the ensemble list
// is incomplete, is never sent.
function channel(d) {
  var c = current(d);
  return [
    msg("ChannelInfo", { ChannelInfo: { chNum: c.chNum, ensId: c.ensId, sid: c.sid, cmpId: c.cmpId } }),
    msg("MeataDataInfoChange", { MetadataChangeDetails: { metadata_radio_text_changed: false, dlplus_content_type: "DLPLUS_NONE" } })
  ];
}

// the messages that fill the station list: ensembles, then the components of each ensemble, then the end of the update
function listFrames(d) {
  var out = [msg("EnsembleListStatus", { ListStatus: true })];
  d.ensembles.forEach(function (e) {
    if (d.services.some(function (v) { return v.ensId === e.ensId; })) out.push(msg("ComponentListStatus", { ListStatus: { status: true, ens_id: e.ensId } }));
  });
  return out.concat(msg("FullListUpdateStatus", { FullListUpdate: "FULL_LIST_SUCCESSFUL" }));
}

// the index of the service named by the ids a station list row sends, -1 when there is none
function serviceOf(d, c) {
  var i, v;
  if (!c) return -1;
  for (i = 0; i < d.services.length; i++) {
    v = d.services[i];
    if (v.ensId === c.ens_id && v.sid === c.serv_id && v.cmpId === c.comp_id && v.chNum === c.chNum) return i;
  }
  return -1;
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
  UpdateStationList: function (s) { return { frames: listFrames(s.dab) }; },
  PlayComponent: function (s, p) {
    var i = serviceOf(s.dab, p.ComponentDetails);
    if (i < 0) return {};
    s.dab.service = i;
    return { frames: channel(s.dab) };
  },
  SelectFavoriteStation: function (s, p) {
    var i = serviceOf(s.dab, p.componentDetails), v = s.dab.services[i];
    if (i < 0) return {};
    favorites.store(s, { band: "dab", ensId: v.ensId, sid: v.sid, cmpId: v.cmpId });
    return {};
  },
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
    DABBands: function (s) { return [band(s.dab)]; },
    StationList: function (s) { return listFrames(s.dab); }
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
    },
    "radio/DabComponentList": function (s, p) {
      var list = s.dab.services.filter(function (v) { return p && v.ensId === p.ensId; });
      if (!list.length) return { eCode: 1 };
      return { eCode: 0, totalCount: list.length, componentList: list.map(function (v) {
        return { ensId: v.ensId, cmpId: v.cmpId, cmpName: v.componentName, srvId: v.sid, srvName: v.serviceName };
      }) };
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
