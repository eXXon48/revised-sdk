// Favorites app module: the radio presets tab, long press edit, delete and store. The presets point at the FM and
// AM state of radio.js, so a preset tunes the radio the same way the preset buttons of the radio screens do.
//
// Contract ids (names only), read from the stock favorites app:
//   appsdk  fav/GetFavoriteList   request params { requestId, deviceId, category, startIndex, maxItems }   category 0 = radio, 1 = communication
//                                 reply   params { return_category, favList { arr_fav [{ id, name, type, stationName, frequency }] } }   type 1 = FM, 0 = AM, 3 = DAB
//   favorites  ActiveFavId           payload { favId, favPlayStatus }          the tuned preset gets the now playing icon
//   favorites  AudioStatusRadioPlay  payload { radioPlay: "FM" | "AM" | "DAB" | "None", displayName, stationName }   the station that Store adds
//   screens    FavoritesRadioTab, AddEditFavoritesRadio, EditFavoritesRadio (payload { favoritesTab, favId, position })
//   events     SelectFavoriteList        payload { favoritesTab, favId, position, selection }   preset row: tune and show now playing
//   events     SelectFavoriteListLong    payload { favoritesTab, favId, position }              preset row long press: opens the edit screen
//   events     SelectAddEditFavorite     the first list row (routes.json opens AddEditFavoritesRadio)
//   events     SelectAddRadioCurrent     stores the tuned station
//   events     common Global.AddToFavorites   long press of the Favorites button (fmradio, amradio, dab) and of the Tune dial centre (fmradio,
//                                        amradio); see "Add to favorites" below
//   events     SelectEditDelete          payload { favId, position }                            asks to delete the preset (DeleteConfirmation)
//   events     RenameFavorite            payload { favId, favoritesTab, displayName }           the keyboard OK button of QwertyEntry: the preset
//                                        shows displayName (state.favorites.radio[].name) in the list and Back follows. Rejected: another
//                                        tab, an unknown favId, and a name that is not a string of 1 to 64 characters (the stock keyboard
//                                        sets no limit; the cap only keeps the state small)
// state.favorites.radio holds { id, band: "fmradio" | "amradio", frequency (kHz), name (set by a rename) } or, for a DAB service,
// { id, band: "dab", ensId, sid, cmpId, name }; max is the list size. A DAB row is type 3 and shows the service name. The station
// names come from the station lists of fmradio and amradio. state.favorites.edit is the preset of the edit screen.
//
// Add to favorites. The stock GUI sends common Global.AddToFavorites and names no outcome, so the simulator picks one, as it does for
// Global.MenuUp: the tuned station of the active source goes into the first free slot (the end of the list), the same store as the Add screen,
// and the radio tab shows it afterwards. A full list or a station already stored does nothing. The event is answered only while the source is
// FMRadio, AMRadio or DAB and the open screen belongs to that radio app, so it stays unanswered for every other source. The DAB station list
// long press (dab SelectFavoriteStation) stores that service through the same store (dab.js).
//
// Edit, move, replace and delete. Both list tabs share the screens below; every one works on the list of its own tab.
//   events     SelectEditMove, SelectEditDelete, SelectEditReplace   payload { favId, position }   rows of the edit screen opened by the long press.
//                                        The favId must be the favorite being edited.
//   screens    SelectPosition (payload { favoritesTab, favId, currentPosition }): one row per favorite; a row sends
//              MoveFavorite { favoritesTab, favId, oldPosition, newPosition }, which moves the favorite to the row index and closes up the
//              others. It is refused when the favorite, its old position or the new position does not fit the list. The tab shows
//              the new order and Back from it does not return to the position list.
//   screens    DeleteConfirmation (payload { favoritesTab, favId }): its Delete button (SelectDelete) removes the favorite; Back keeps it.
//   screens    SelectFavoriteToMove, SelectFavoriteToDelete (payload { favoritesTab }): the Move and Delete rows of the add screens
//              (AddEditFavoritesRadio, AddEditFavoritesComm) open them; a row (SelectFavoriteList) goes on to the position list or the
//              confirmation. SelectFavoriteList and SelectDelete mean different things on different screens and are told apart by the open one.
//   Replace    (radio only) gives the edited preset the station tuned now, in its slot and with its id. It does nothing when no radio
//              source is active or another slot holds that station.
// Not emulated: stock ids are list positions and its move and delete answer with ResultFavorite messages; the simulator keeps stable ids and
// the tabs read the list again on entry, so those messages are not sent. SelectFavoriteToReplace, SelectFavoriteToRename, the maximum
// favorites notice and the replace and rename rows of the communication edit screen are not emulated.
//
// The communication tab (FavoritesCommTab) is shared by the phone and the contacts apps. It is enabled by the PhoneStatus message
// { phoneStatus: "Connected", phoneDeviceID }, which goes out on connect. state.favorites.comm holds { id, kind: "number" | "contact",
// name, number | contactId }. appsdk fav/GetFavoriteList category 1 lists it as { id, name, type, image } with type 0 = contact and
// 1 = phone number. What "add" means:
//   a number   phone SelectFavoritesNumber (long press of a recent call, payload { phoneNumber, contactId, name }) and contacts
//              SelectFavoritesNumber (long press of a number on the details screen, payload { phoneNumber }) add a number row. The name is
//              the contact that owns the number, or the number itself. The same number written differently is the same favorite.
//   a contact  contacts SelectFavoritesContact (long press of a list row, payload { contactInfo { contactId, contactName } }) and
//              SelectFavoritesCurrentContact (the details screen button, no payload) add a contact row, named from the stored contact.
//   an address contacts SelectFavoritesAddress changes nothing: the communication list has no address type, and the simulator has no
//              navigation favorites (the navigation tab needs a navigation SD card and stays disabled).
// A full list or a favorite that is stored already adds nothing. The stock GUI names no screen for these events, so the screen stays and the
// favorite shows in the tab. A number row dials. A contact row opens FavoritesContactDetails (payload { favoriteId }), whose list comes from
// appsdk fav/GetFavoriteContactDetail (params { favId }, reply { return_displayName, favCommNum { arr_favComm [{ number, category }] },
// favCommAddr? }; categories 1002 Mobile, 1000 Home, 10000 Work). A number there (SelectDetailsNumber) dials; an address
// (SelectDetailsAddress) opens the navigation stand-in emnavi/Active. The tab bar (SelectFavoritesTab) swaps the radio and communication
// tabs in place (routes.json); the Favorites item of the Communication menu opens the communication tab.
//
// Variants. The tab bar has three tabs; the radio and communication tabs are shown. The navigation tab needs a navigation SD card, so
// it stays disabled and its screens (FavoritesNaviTab, AddEditFavoritesNavi, EditFavoritesNavi) are not reachable. The communication add
// screen opens (AddEditFavoritesComm) but its contact rows need the contact picker, which is not emulated. QwertyEntry, the rename keyboard,
// is reachable only by a direct jump (preview ctx): the stock radio edit screen has no rename row, only the communication and navigation
// edit screens do. A jump shows it with the payload { favoritesTab, favId } of the preset last opened for editing, and its Back button is
// common Global.GoBack. Not emulated: satellite presets and the Japan list layout.

var link = require("../phonelink");
var radio = require("./radio");
var phone = require("./phone");

var BANDS = { fmradio: { type: 1, source: "FMRadio", unit: 1000 }, amradio: { type: 0, source: "AMRadio", unit: 1 }, dab: { type: 3, source: "DAB" } };

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "favorites", params: { payload: payload } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v >= 0; }

var TABS = { Radio: "radio", Communication: "comm" };
var TAB_SCREEN = { Radio: "favorites/FavoritesRadioTab", Communication: "favorites/FavoritesCommTab" };
var EDIT_SCREEN = { Radio: "favorites/EditFavoritesRadio", Communication: "favorites/EditFavoritesComm" };
var CATEGORY = { Mobile: 1002, Home: 1000, Work: 10000 };   // the appsdk phone number categories the details screen converts

function list(s, tab) { return TABS.hasOwnProperty(tab) ? s.favorites[TABS[tab]] : null; }
function find(s, favId, tab) {
  var l = list(s, tab || "Radio");
  return whole(favId) && l ? l.filter(function (f) { return f.id === favId; })[0] : undefined;
}
function digits(n) { return String(n).replace(/[^0-9]/g, ""); }
function contact(s, id) { return whole(id) ? s.contacts.contacts.filter(function (c) { return c.contactId === id; })[0] : undefined; }
function nextId(l) { return l.reduce(function (m, f) { return Math.max(m, f.id); }, 0) + 1; }

function freqText(f) { return f.band === "fmradio" ? (f.frequency / 1000).toFixed(1) : String(f.frequency); }

function stationName(s, band, frequency) {
  var st = s[band].stations.filter(function (x) { return x.frequency === frequency; })[0];
  return st ? st.stationName : "";
}

// the index in state.dab.services of a DAB preset, -1 when the service is gone
function dabIndex(s, f) {
  var i, v = s.dab.services;
  for (i = 0; i < v.length; i++) if (v[i].ensId === f.ensId && v[i].sid === f.sid && v[i].cmpId === f.cmpId) return i;
  return -1;
}

function row(s, f) {
  if (f.band === "dab") {
    var v = s.dab.services[dabIndex(s, f)], n = v ? v.serviceName : "";
    return { id: f.id, name: f.name || n, type: BANDS.dab.type, stationName: n, frequency: "" };
  }
  var name = stationName(s, f.band, f.frequency);
  return { id: f.id, name: f.name || name || freqText(f), type: BANDS[f.band].type, stationName: name, frequency: freqText(f) };
}

// a communication favorite as the appsdk lists it: type 0 = contact, 1 = phone number
function commRow(f) { return { id: f.id, name: f.name, type: f.kind === "contact" ? 0 : 1, image: "" }; }

// A communication favorite goes to the end of the list. Not stored: a full list, or the same number or contact already stored.
function addComm(s, entry) {
  var l = s.favorites.comm;
  if (l.length >= s.favorites.max || l.some(function (c) {
    return c.kind === entry.kind && (entry.kind === "contact" ? c.contactId === entry.contactId : digits(c.number) === digits(entry.number));
  })) return false;
  entry.id = nextId(l);
  l.push(entry);
  return true;
}

// the band the radio is playing, or null while another source is active
function playing(s) {
  return Object.keys(BANDS).filter(function (b) { return BANDS[b].source === s.system.activeSource; })[0] || null;
}

function radioPlay(s) {
  var band = playing(s), v;
  if (band === "dab") {
    v = s.dab.services[s.dab.service];
    return v ? msg("AudioStatusRadioPlay", { radioPlay: "DAB", displayName: v.serviceName, stationName: v.serviceName }) : msg("AudioStatusRadioPlay", { radioPlay: "None" });
  }
  if (!band) return msg("AudioStatusRadioPlay", { radioPlay: "None" });
  var f = { band: band, frequency: s[band].freq }, name = stationName(s, band, f.frequency);
  return msg("AudioStatusRadioPlay", { radioPlay: band === "fmradio" ? "FM" : "AM", displayName: name || freqText(f), stationName: name });
}

function activeFav(s) {
  var band = playing(s), hit = band && s.favorites.radio.filter(function (f) {
    return f.band === band && (band === "dab" ? dabIndex(s, f) === s.dab.service : f.frequency === s[band].freq);
  })[0];
  return hit ? [msg("ActiveFavId", { favId: hit.id, favPlayStatus: true })] : [];
}

// the tuned station of a band as a preset without its id, or null when nothing is tuned
function entryOf(s, band) {
  var v;
  if (band === "dab") {
    v = s.dab.services[s.dab.service];
    return v ? { band: "dab", ensId: v.ensId, sid: v.sid, cmpId: v.cmpId } : null;
  }
  return { band: band, frequency: s[band].freq };
}

function same(a, b) {
  return a.band === b.band && (a.band === "dab" ? a.ensId === b.ensId && a.sid === b.sid && a.cmpId === b.cmpId : a.frequency === b.frequency);
}

// Store a preset in the first free slot. Not stored: no station, a full list, or a preset already in the list.
function store(s, entry) {
  var fav = s.favorites;
  if (!entry || fav.radio.length >= fav.max || fav.radio.some(function (f) { return same(f, entry); })) return false;
  entry.id = nextId(fav.radio);
  fav.radio.push(entry);
  return true;
}

// Global.AddToFavorites is a common event: the loader hands it to the active source. Answered only while the open screen is that radio app's.
var APP = { FMRadio: "fmradio", AMRadio: "amradio", DAB: "dab" };
function addToFavorites(source) {
  return function (s, p, top) {
    if (String(top).split("/")[0] === APP[source]) store(s, entryOf(s, APP[source]));
    return {};
  };
}

var NUMBER = /^[0-9*#+-]{1,30}$/;

// the tab a screen of the add, edit, pick and position chain belongs to
function tabOf(top) { return /Comm$/.test(String(top)) ? "Communication" : "Radio"; }

// Starts the move of a favorite: the position list shows the whole list of its tab and a row sends the new position.
function startMove(s, tab, f) {
  s.favorites.move = { tab: tab, favId: f.id, position: list(s, tab).indexOf(f) };
  return { go: "favorites/SelectPosition" };
}
function startDelete(s, tab, f) {
  s.favorites.del = { tab: tab, favId: f.id };
  return { go: "favorites/DeleteConfirmation" };
}
// the edit screen of the open tab holds the favorite its rows act on; the event payload must name the same one
function edited(s, p) {
  var e = s.favorites.edit, f = e && p && p.favId === e.favId && find(s, p.favId, e.tab);
  return f ? { tab: e.tab, fav: f } : null;
}
function back(s, tab) { return { go: TAB_SCREEN[tab], unwind: TAB_SCREEN[tab] }; }

var favorites = {
  ctx: {
    FavoritesRadioTab: function (s) { return [radioPlay(s)].concat(activeFav(s)); },
    AddEditFavoritesRadio: function (s) { return [radioPlay(s)]; },
    EditFavoritesRadio: function (s) { return [radioPlay(s)]; }
  },
  payload: {
    EditFavoritesRadio: function (s) { var e = s.favorites.edit; return e && e.tab === "Radio" ? { favoritesTab: "Radio", favId: e.favId, position: e.position } : null; },
    EditFavoritesComm: function (s) { var e = s.favorites.edit; return e && e.tab === "Communication" ? { favId: e.favId, position: e.position } : null; },
    QwertyEntry: function (s) { var e = s.favorites.edit; return e ? { favoritesTab: e.tab, favId: e.favId } : null; },
    SelectFavoriteToMove: function (s) { return { favoritesTab: s.favorites.pick }; },
    SelectFavoriteToDelete: function (s) { return { favoritesTab: s.favorites.pick }; },
    SelectPosition: function (s) { var m = s.favorites.move; return m ? { favoritesTab: m.tab, favId: m.favId, currentPosition: m.position } : null; },
    DeleteConfirmation: function (s) { var d = s.favorites.del; return d ? { favoritesTab: d.tab, favId: d.favId } : null; },
    FavoritesContactDetails: function (s) { return { favoriteId: s.favorites.detail }; }
  },
  events: {
    SelectFavoriteList: function (s, p, top) {
      var tab = p && p.favoritesTab || "Radio", f = find(s, p && p.favId, tab), b = f && BANDS[f.band], i;
      if (!f) return {};
      if (top === "favorites/SelectFavoriteToMove") return startMove(s, tab, f);
      if (top === "favorites/SelectFavoriteToDelete") return startDelete(s, tab, f);
      if (tab === "Communication") {
        // a number is dialled; a contact opens the details screen of its numbers and address
        if (f.kind === "number") return phone.startCall(s, f.number);
        s.favorites.detail = f.id;
        return { go: "favorites/FavoritesContactDetails" };
      }
      if (f.band === "dab") {
        i = dabIndex(s, f);
        if (i < 0) return {};
        s.dab.service = i;
        s.system.activeSource = b.source;
        return { go: "dab/NowPlaying" };
      }
      // radio.js owns the step grid of each band: a preset off the grid is not tuned
      if (!b || !radio.onGrid(f.band, s, f.frequency)) return {};
      radio.apps[f.band].events.SelectFavoritesStation(s, { radioData: { frequency: f.frequency / b.unit } });
      s.system.activeSource = b.source;
      return { go: f.band + "/NowPlaying" };
    },
    SelectFavoriteListLong: function (s, p) {
      var tab = p && p.favoritesTab || "Radio", f = find(s, p && p.favId, tab);
      if (!f) return {};
      s.favorites.edit = { tab: tab, favId: f.id, position: list(s, tab).indexOf(f) };
      return { go: EDIT_SCREEN[tab] };
    },
    // the add screen of the communication tab; the radio tab keeps its route
    SelectAddEditFavorite: function (s, p, top) { return top === "favorites/FavoritesCommTab" ? { go: "favorites/AddEditFavoritesComm" } : {}; },
    // Move and Delete of the add screens first ask which favorite; the pick lists send SelectFavoriteList
    SelectMove: function (s, p, top) {
      if (!/^favorites\/AddEditFavorites(Radio|Comm)$/.test(String(top))) return {};
      s.favorites.pick = tabOf(top);
      return { go: "favorites/SelectFavoriteToMove" };
    },
    // SelectDelete is the Delete row of the add screens and the Delete button of the confirmation dialog
    SelectDelete: function (s, p, top) {
      var d = s.favorites.del, f;
      if (/^favorites\/AddEditFavorites(Radio|Comm)$/.test(String(top))) {
        s.favorites.pick = tabOf(top);
        return { go: "favorites/SelectFavoriteToDelete" };
      }
      if (top !== "favorites/DeleteConfirmation" || !d || !(f = find(s, d.favId, d.tab))) return {};
      list(s, d.tab).splice(list(s, d.tab).indexOf(f), 1);
      s.favorites.del = null; s.favorites.edit = null;
      return back(s, d.tab);
    },
    SelectEditMove: function (s, p) {
      var e = edited(s, p);
      return e ? startMove(s, e.tab, e.fav) : {};
    },
    SelectEditDelete: function (s, p) {
      var e = edited(s, p);
      return e ? startDelete(s, e.tab, e.fav) : {};
    },
    // MoveFavorite: the favorite goes to newPosition and the others close up around it
    MoveFavorite: function (s, p) {
      var m = s.favorites.move, l = m && list(s, m.tab), f = m && find(s, m.favId, m.tab), from = f && l.indexOf(f);
      if (!p || !f || p.favoritesTab !== m.tab || p.favId !== m.favId || p.oldPosition !== from || !whole(p.newPosition) || p.newPosition >= l.length) return {};
      l.splice(from, 1);
      l.splice(p.newPosition, 0, f);
      s.favorites.move = null; s.favorites.edit = null;
      return back(s, m.tab);
    },
    // the edit screen's Replace row: the favorite takes the tuned station and keeps its slot. Not done: no station tuned, or a station
    // that another slot holds already.
    // a number of a contact favorite, on its details screen
    SelectDetailsNumber: function (s, p) { return p && typeof p.phoneNumber === "string" ? phone.startCall(s, p.phoneNumber) : {}; },
    SelectDetailsAddress: function (s, p) { return p && p.streetAddress ? { go: "emnavi/Active" } : {}; },
    SelectEditReplace: function (s, p) {
      var e = edited(s, p), band = playing(s), entry = band && entryOf(s, band);
      if (!e || e.tab !== "Radio" || !entry || s.favorites.radio.some(function (f) { return f !== e.fav && same(f, entry); })) return {};
      entry.id = e.fav.id;
      s.favorites.radio[s.favorites.radio.indexOf(e.fav)] = entry;
      s.favorites.edit = null;
      return back(s, "Radio");
    },
    RenameFavorite: function (s, p) {
      var f = p && p.favoritesTab === "Radio" && find(s, p.favId), n = p && p.displayName;
      if (!f || typeof n !== "string" || !n || n.length > 64) return {};
      f.name = n;
      return { go: "back" };
    },
    SelectAddRadioCurrent: function (s) {
      var band = playing(s);
      return band && store(s, entryOf(s, band)) ? { go: "back" } : {};
    }
  },
  appsdk: {
    "fav/GetFavoriteList": function (s, p) {
      p = p || {};
      var all = p.category === 0 ? s.favorites.radio : p.category === 1 ? s.favorites.comm : [], start = whole(p.startIndex) ? p.startIndex : 0, count = whole(p.maxItems) ? p.maxItems : 0;
      return { return_category: p.category, favList: { arr_fav: all.slice(start, start + count).map(function (f) { return p.category === 1 ? commRow(f) : row(s, f); }) } };
    },
    // the numbers and the address of a contact favorite; the stored contact is read at the time of the call
    "fav/GetFavoriteContactDetail": function (s, p) {
      var f = p && find(s, p.favId, "Communication"), c = f && f.kind === "contact" && contact(s, f.contactId), r;
      if (!c) throw new Error("no such contact favorite");
      r = { return_displayName: c.displayName, return_companyName: "", return_image: "",
        favCommNum: { arr_favComm: c.numbers.map(function (n) { return { number: n.number, category: CATEGORY[n.category] || 0 }; }) } };
      if (c.address) r.favCommAddr = { street: c.address.street, city: c.address.city, region: c.address.region, country: c.address.country, zipCode: c.address.zipcode };
      return r;
    }
  },
  after: {
    // the app caches the tuned station whatever screen shows; the communication tab is enabled once the phone is connected
    connect: function (s) { return [radioPlay(s)].concat(link.favorites(s)); }
  }
};

// The long press of a number or contact in the phone and contacts apps adds it to the communication tab. The stock GUI names no screen
// for these events, so the simulator stays where it is; the favorite shows in the tab.
function number(s, p) {
  var n = p && typeof p.phoneNumber === "string" && NUMBER.test(p.phoneNumber) && p.phoneNumber, c, name;
  if (!n) return {};
  c = contact(s, p.contactId) || s.contacts.contacts.filter(function (x) { return x.numbers.some(function (m) { return digits(m.number) === digits(n); }); })[0];
  name = c ? c.displayName : n;
  addComm(s, { kind: "number", number: n, name: name });
  return {};
}
function addContact(s, c) {
  if (c) addComm(s, { kind: "contact", contactId: c.contactId, name: c.displayName });
  return {};
}

module.exports = {
  apps: {
    favorites: favorites,
    phone: { events: { SelectFavoritesNumber: number } },
    contacts: { events: {
      SelectFavoritesNumber: number,
      SelectFavoritesContact: function (s, p) { var i = p && p.contactInfo; return addContact(s, i && contact(s, i.contactId)); },
      SelectFavoritesCurrentContact: function (s) { return addContact(s, contact(s, s.contacts.selected)); },
      // an address has no row in the communication tab and the simulator has no navigation favorites
      SelectFavoritesAddress: function () { return {}; }
    } }
  },
  transport: {
    FMRadio: { "Global.AddToFavorites": addToFavorites("FMRadio") },
    AMRadio: { "Global.AddToFavorites": addToFavorites("AMRadio") },
    DAB: { "Global.AddToFavorites": addToFavorites("DAB") }
  },
  store: store,
  entryOf: entryOf
};
