// Favorites app module: the radio presets tab, long press edit, delete and store. The presets point at the FM and
// AM state of radio.js, so a preset tunes the radio the same way the preset buttons of the radio screens do.
//
// Contract ids (names only), read from the stock favorites app:
//   appsdk  fav/GetFavoriteList   request params { requestId, deviceId, category, startIndex, maxItems }   category 0 = radio, 1 = communication
//                                 reply   params { return_category, favList { arr_fav [{ id, name, type, stationName, frequency }] } }   type 1 = FM, 0 = AM
//   favorites  ActiveFavId           payload { favId, favPlayStatus }          the tuned preset gets the now playing icon
//   favorites  AudioStatusRadioPlay  payload { radioPlay: "FM" | "AM" | "None", displayName, stationName }   the station that Store adds
//   screens    FavoritesRadioTab, AddEditFavoritesRadio, EditFavoritesRadio (payload { favoritesTab, favId, position })
//   events     SelectFavoriteList        payload { favoritesTab, favId, position, selection }   preset row: tune and show now playing
//   events     SelectFavoriteListLong    payload { favoritesTab, favId, position }              preset row long press: opens the edit screen
//   events     SelectAddEditFavorite     the first list row (routes.json opens AddEditFavoritesRadio)
//   events     SelectAddRadioCurrent     stores the tuned station
//   events     SelectEditDelete          payload { favId, position }                            removes the preset
//   events     RenameFavorite            payload { favId, favoritesTab, displayName }           the keyboard OK button of QwertyEntry: the preset
//                                        shows displayName (state.favorites.radio[].name) in the list and Back follows. Rejected: another
//                                        tab, an unknown favId, and a name that is not a string of 1 to 64 characters (the stock keyboard
//                                        sets no limit; the cap only keeps the state small)
// state.favorites.radio holds { id, band: "fmradio" | "amradio", frequency (kHz), name (set by a rename) }; max is the list size. The station
// names come from the station lists of fmradio and amradio. state.favorites.edit is the preset of the edit screen.
//
// Variants. The tab bar has three tabs; only the radio tab is shown. The communication tab needs a paired phone
// and the navigation tab a navigation SD card, so both stay disabled and their screens (FavoritesCommTab,
// FavoritesNaviTab, AddEditFavoritesComm, EditFavoritesComm, AddEditFavoritesNavi, EditFavoritesNavi,
// FavoritesContactDetails, SelectPosition) are not reachable. QwertyEntry, the rename keyboard, is reachable only by a direct jump
// (preview ctx): the stock radio edit screen has no rename row, only the communication and navigation edit screens do. A jump shows it with the
// payload { favoritesTab, favId } of the preset last opened for editing, and its Back button is common Global.GoBack.
// Not emulated: the move, replace and rename screens (SelectFavoriteToMove, ToReplace, ToRename, ToDelete),
// SelectEditReplace and SelectEditMove, the delete confirmation, the max favorites notice (a store on a full list
// or of a station already stored does nothing and the screen stays), DAB and satellite presets and the
// Japan list layout.

var radio = require("./radio");

var BANDS = { fmradio: { type: 1, source: "FMRadio", unit: 1000 }, amradio: { type: 0, source: "AMRadio", unit: 1 } };

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "favorites", params: { payload: payload } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v >= 0; }

function find(s, favId) {
  return whole(favId) ? s.favorites.radio.filter(function (f) { return f.id === favId; })[0] : undefined;
}

function freqText(f) { return f.band === "fmradio" ? (f.frequency / 1000).toFixed(1) : String(f.frequency); }

function stationName(s, band, frequency) {
  var st = s[band].stations.filter(function (x) { return x.frequency === frequency; })[0];
  return st ? st.stationName : "";
}

function row(s, f) {
  var name = stationName(s, f.band, f.frequency);
  return { id: f.id, name: f.name || name || freqText(f), type: BANDS[f.band].type, stationName: name, frequency: freqText(f) };
}

// the band the radio is playing, or null while another source is active
function playing(s) {
  return Object.keys(BANDS).filter(function (b) { return BANDS[b].source === s.system.activeSource; })[0] || null;
}

function radioPlay(s) {
  var band = playing(s);
  if (!band) return msg("AudioStatusRadioPlay", { radioPlay: "None" });
  var f = { band: band, frequency: s[band].freq }, name = stationName(s, band, f.frequency);
  return msg("AudioStatusRadioPlay", { radioPlay: band === "fmradio" ? "FM" : "AM", displayName: name || freqText(f), stationName: name });
}

function activeFav(s) {
  var band = playing(s), hit = band && s.favorites.radio.filter(function (f) { return f.band === band && f.frequency === s[band].freq; })[0];
  return hit ? [msg("ActiveFavId", { favId: hit.id, favPlayStatus: true })] : [];
}

module.exports = {
  ctx: {
    FavoritesRadioTab: function (s) { return [radioPlay(s)].concat(activeFav(s)); },
    AddEditFavoritesRadio: function (s) { return [radioPlay(s)]; },
    EditFavoritesRadio: function (s) { return [radioPlay(s)]; }
  },
  payload: {
    EditFavoritesRadio: function (s) { var e = s.favorites.edit; return e ? { favoritesTab: "Radio", favId: e.favId, position: e.position } : null; },
    QwertyEntry: function (s) { var e = s.favorites.edit; return e ? { favoritesTab: "Radio", favId: e.favId } : null; }
  },
  events: {
    SelectFavoriteList: function (s, p) {
      var f = find(s, p.favId), b = f && BANDS[f.band];
      // radio.js owns the step grid of each band: a preset off the grid is not tuned
      if (!b || !radio.onGrid(f.band, s, f.frequency)) return {};
      radio.apps[f.band].events.SelectFavoritesStation(s, { radioData: { frequency: f.frequency / b.unit } });
      s.system.activeSource = b.source;
      return { go: f.band + "/NowPlaying" };
    },
    SelectFavoriteListLong: function (s, p) {
      var f = find(s, p.favId);
      if (!f) return {};
      s.favorites.edit = { favId: f.id, position: s.favorites.radio.indexOf(f) };
      return { go: "favorites/EditFavoritesRadio" };
    },
    SelectEditDelete: function (s, p) {
      var f = find(s, p.favId);
      if (!f) return {};
      s.favorites.radio.splice(s.favorites.radio.indexOf(f), 1);
      s.favorites.edit = null;
      return { go: "back" };
    },
    RenameFavorite: function (s, p) {
      var f = p && p.favoritesTab === "Radio" && find(s, p.favId), n = p && p.displayName;
      if (!f || typeof n !== "string" || !n || n.length > 64) return {};
      f.name = n;
      return { go: "back" };
    },
    SelectAddRadioCurrent: function (s) {
      var band = playing(s), fav = s.favorites;
      if (!band || fav.radio.length >= fav.max) return {};
      var frequency = s[band].freq;
      if (fav.radio.some(function (f) { return f.band === band && f.frequency === frequency; })) return {};
      var id = fav.radio.reduce(function (m, f) { return Math.max(m, f.id); }, 0) + 1;
      fav.radio.push({ id: id, band: band, frequency: frequency });
      return { go: "back" };
    }
  },
  appsdk: {
    "fav/GetFavoriteList": function (s, p) {
      p = p || {};
      var all = p.category === 0 ? s.favorites.radio : [], start = whole(p.startIndex) ? p.startIndex : 0, count = whole(p.maxItems) ? p.maxItems : 0;
      return { return_category: p.category, favList: { arr_fav: all.slice(start, start + count).map(function (f) { return row(s, f); }) } };
    }
  },
  after: {
    // the app caches the tuned station whatever screen shows
    connect: function (s) { return [radioPlay(s)]; }
  }
};
