// USB audio app module: fixture library, the browse screens, play, pause, next, previous, seek and jump.
//
// Contract ids (names only), read from the stock usbaudio app:
//   usbaudio TimedSbn_ConnectionStatus  payload { status: "Connected", usb: "A", name, deviceId, type }   once per GUI page
//   usbaudio MetadataBrowsingPossible   payload { deviceId, isEmpty, isEmptyRadio }   enables the root menu entries
//   usbaudio DeviceSelected             payload { deviceId }
//   usbaudio NowPlayingData             payload { filters { filterEnum, idLevel1..3 }, playListName, trackId,
//                                                 trackIdOffSetInList, repeatMode, shuffleMode }
//   usbaudio ObjectInfo                 payload { trackIndex, trackIdOffSetInList, genre, artist, title, album }
//   usbaudio PlaybackStatus             payload { deviceId, trackDuration, elapsedTime }   seconds
//   usbaudio PlayerState                payload { playerState: "PLAY" | "PAUSE" }
//   usbaudio browse screens             ctxtChg payload { path, metadata { genreName, genreId, ... } } or { path, folderId, folderName }
//                                       selects the request; usbbrowse.js lists the paths
//   appsdk   usbms/BrowseContext        request params.browseContext { filterList { filter [{ filterEnum, idLevel1..3 }] }, offset, count }
//                                       reply   params.browseContextReply { totalCount, itemList [{ itemName, itemId, itemType }] }
//   appsdk   usbms/GetBrowseFolderInfo  request params.getBrowseFolderInfo { itemId }
//                                       reply   params.getBrowseFolderInfoReply { result, folderName, parentId, parentName }
//   appsdk   usbms/GetAlphabet          reply   params.getAlphabetReply { item: [] }
//   events   BrowsePlaylists, BrowseArtists, BrowseAlbums, BrowseGenres, BrowseFolders, BrowseSongs, SongList   open a browse screen
//   events   BrowsePlaylist, BrowseGenre, BrowseArtistGUI, BrowseArtistAlbum, BrowseAlbumArtist, BrowseFolder, BrowseAll   a list row
//   events   PlaySongIndex              payload { filter, objectId }       song row; objectId is the row index in the list of the filter
//   events   PlaybackJumpToPosition     payload { percent }                progress bar, a whole number from 0 to 100
//   events   SelectRootFolder, SelectSourceMenu       menu and now playing buttons
//   usbaudio RepeatShuffleStatus        payload { repeat: USBM_REPEAT_MODE_NONE | ALL | ONE, shuffle: USBM_SHUFFLE_MODE_NONE | TRACKS }
//   events   Repeat, Shuffle                                                  now playing buttons; answered with RepeatShuffleStatus
//   events   SelectSettings                                                   now playing button (routes.json)
//   events   Global.Play, Resume, Pause, Next, Previous (uiaId common)        now playing transport buttons
//   events   Global.PreviousHoldStart, NextHoldStart, PreviousHoldStop, NextHoldStop (uiaId common)   the hold of prev and next
//   events   Global.MenuUp (uiaId common)                                    left button of the root menu and the list screens
// itemType 1 is a row that opens a list (a genre, an artist, an album, a playlist, a folder) and 2 a playable file.
// state.usbaudio.repeat and shuffle hold the two modes (absent means off). The GUI does not say in which order the MMUI steps through the
// repeat modes: the simulator uses none, all, one; shuffle toggles. NowPlayingData carries the modes too.
//
// Browse. A list row opens the list one level down and the deepest level, a song list, plays. The screen that is open and the
// path of its list are the state usbaudio.view; usbaudio.trail holds the views above it. usbbrowse.js builds every list from the fixture
// and says which path a row press opens. The song that is played comes from the filter in the PlaySongIndex payload, and the songs
// of that list are the queue that next and previous walk through (all songs when nothing was played from a list).
//
// Menu up: the GUI only sends Global.MenuUp (leftBtnStyle menuUp on USBAudio and the browse lists); the MMUI picks the screen, and the
// stock GUI sources do not say which. The simulator goes from a browse list to the list above it (the trail), from the first list to the
// root menu (usbaudio/USBAudio), and from the root menu to the source menu (system/Entertainment, where SelectSourceMenu goes).
// The now playing screen has no such button and gets no handler.
//
// Playback position. state.usbaudio.elapsed is the position in seconds. It starts at 0 with every track and is changed only by the user:
// a jump on the progress bar sets it, and the end of a hold of prev or next moves it by one seek step (clock.js says why). A hold that
// ends with the other button than it started with changes nothing. Pause, resume and the list screens leave it alone.
// Left unmapped: GenerateMoreLikeThis (the stock button is enabled only by the MltPossible msg, which this module never sends, so it
// stays disabled). The press and release events that every button also sends (PlayPausePress, RepeatPress and the like) get no handler:
// the stock GUI waits for no answer to them.
var browse = require("../usbbrowse"), clock = require("../clock");

var INVALID = browse.INVALID, ALL_SONGS = 6;
var REPEAT = ["USBM_REPEAT_MODE_NONE", "USBM_REPEAT_MODE_ALL", "USBM_REPEAT_MODE_ONE"];
var SHUFFLE = ["USBM_SHUFFLE_MODE_NONE", "USBM_SHUFFLE_MODE_TRACKS"];
var SCREENS = Object.keys(browse.ENTRY);

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "usbaudio", params: { payload: payload } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v >= 0; }

// the connection and device frames come first; the connection notice is only sent once per GUI page
function device(s) {
  var u = s.usbaudio, out = [];
  if (!u.announced) {
    u.announced = true;
    out.push(msg("TimedSbn_ConnectionStatus", { status: "Connected", usb: "A", name: u.name, deviceId: u.deviceId, type: "UMASS" }));
  }
  return out.concat(
    msg("MetadataBrowsingPossible", { deviceId: u.deviceId, isEmpty: false, isEmptyRadio: false }),
    msg("DeviceSelected", { deviceId: u.deviceId }));
}

// the tracks that next and previous walk through: the list the song was played from, or all tracks
function queueOf(u) {
  if (u.queue && u.queue.indexOf(u.playing) >= 0) return u.queue;
  return u.tracks.map(function (t, i) { return i; });
}

function status(s) {
  var u = s.usbaudio;
  return msg("PlaybackStatus", { deviceId: u.deviceId, trackDuration: u.tracks[u.playing].duration, elapsedTime: u.elapsed || 0 });
}

function track(s) {
  var u = s.usbaudio, t = u.tracks[u.playing];
  if (!t) return [];   // empty device
  return [
    msg("ObjectInfo", { trackIndex: u.playing, trackIdOffSetInList: queueOf(u).indexOf(u.playing), genre: t.genre || "", artist: t.artist, title: t.title, album: t.album }),
    status(s),
    player(s)
  ];
}

function player(s) {
  return msg("PlayerState", { playerState: s.usbaudio.state === "Playing" ? "PLAY" : "PAUSE" });
}

// the repeat and shuffle modes; both start off
function mode(s) {
  var u = s.usbaudio;
  return { repeat: u.repeat || REPEAT[0], shuffle: u.shuffle || SHUFFLE[0] };
}

function modeFrame(s) { return msg("RepeatShuffleStatus", mode(s)); }

// a button press moves to the next mode of its list and wraps
function cycle(key, list) {
  return function (s) {
    var u = s.usbaudio;
    u[key] = list[(list.indexOf(mode(s)[key]) + 1) % list.length];
    return { frames: [modeFrame(s)] };
  };
}

function allSongs() { return { filterEnum: ALL_SONGS, idLevel1: INVALID, idLevel2: INVALID, idLevel3: INVALID }; }

function nowPlaying(s) {
  var u = s.usbaudio, f = u.filter || allSongs(), playlist = f.filterEnum === 22 && u.playlists && u.playlists[f.idLevel1];
  if (!u.tracks.length) return [];
  return [msg("NowPlayingData", {
    filters: f,
    playListName: playlist ? playlist.name : "", trackId: u.playing, trackIdOffSetInList: queueOf(u).indexOf(u.playing),
    repeatMode: mode(s).repeat, shuffleMode: mode(s).shuffle })].concat(track(s));
}

// a track starts: it begins at 0 and a hold of the buttons that was under way is forgotten
function start(u, i) {
  u.playing = i;
  u.state = "Playing";
  u.elapsed = 0;
  delete u.seek;
}

// A song row was pressed: the filter names the list and objectId the row in it. A missing or empty filter means all songs.
function playIndex(s, p) {
  var u = s.usbaudio, f = p.filter, r, item;
  if (f === undefined || (f && typeof f === "object" && f.filterEnum === undefined)) f = allSongs();
  r = browse.rows(u, f);
  item = r && whole(p.objectId) && r.items[p.objectId];
  if (!item || item.type !== browse.FILE) return {};
  u.queue = r.tracks;
  u.filter = { filterEnum: f.filterEnum, idLevel1: f.idLevel1, idLevel2: f.idLevel2, idLevel3: f.idLevel3 };
  start(u, item.id);
  return { frames: nowPlaying(s), go: "usbaudio/NowPlaying" };
}

// the transport buttons come from the common app; loader.js calls these only while USB_A is the active source
function transport(fn) {
  return function (s, p, top) { return fn(s.usbaudio, s, top); };
}

// move by n tracks of the queue, wrapping past either end
function skip(n) {
  return transport(function (u, s) {
    var q = queueOf(u);
    if (!u.tracks.length || !q.length) return {};
    u.queue = q;
    start(u, q[(q.indexOf(u.playing) + n + q.length) % q.length]);
    return { frames: track(s) };
  });
}

// the hold of prev or next: it starts a seek in one direction and ends it
function holdStart(dir) {
  return transport(function (u) {
    if (!u.tracks[u.playing]) return {};
    u.seek = dir;
    return {};
  });
}

function holdStop(dir) {
  return transport(function (u, s) {
    var t = u.tracks[u.playing];
    if (!t || u.seek !== dir) return {};
    delete u.seek;
    u.elapsed = clock.move(u.elapsed || 0, t.duration, dir, 1);
    return { frames: [status(s)] };
  });
}

// the progress bar was released at a percent of the track
function jump(s, p) {
  var u = s.usbaudio, t = u.tracks[u.playing];
  if (!t || typeof p.percent !== "number" || p.percent % 1 !== 0 || p.percent < 0 || p.percent > 100) return {};
  u.elapsed = Math.round(t.duration * p.percent / 100);
  return { frames: [status(s)] };
}

// The view that a browse screen shows. A screen that was not opened from the main menu (the GUI page opened it directly)
// shows the first view of its kind.
function viewOf(u, screen) {
  if (!u.view || browse.screenOf(u.view) !== screen) { u.view = browse.entry(screen); u.trail = []; }
  u.trail = u.trail || [];
  return u.view;
}

// the browse screen that the open screen "usbaudio/<name>" is, or null
function screenOf(top) {
  var p = top ? top.split("/") : [];
  return p[0] === "usbaudio" && SCREENS.indexOf(p[1]) >= 0 ? p[1] : null;
}

function enter(screen) {
  return function (s) {
    var u = s.usbaudio;
    u.view = browse.entry(screen);
    u.trail = [];
    return { go: "usbaudio/" + screen };
  };
}

// One level of a folder tree. Folders of every depth share one screen, and usbaudio.trail already holds the
// levels above the open one, so a move that stays on the same screen replaces it rather than stacking a copy of
// it: Back then leaves the tree instead of redrawing the same folder once per level.
function level(top, screen) {
  var target = "usbaudio/" + screen;
  return { go: target, replace: target === top };
}

// a row of the open list was pressed: go one level down
function open(eventId) {
  return function (s, p, top) {
    var u = s.usbaudio, screen = screenOf(top), v, n;
    if (!screen) return {};
    v = viewOf(u, screen);
    n = browse.next(u, v, eventId, p);
    if (!n) return {};
    u.trail.push(v);
    u.view = n;
    return level(top, browse.screenOf(n));
  };
}

// the left button of a browse screen goes up one level
function menuUp(s, p, top) {
  var u = s.usbaudio, screen = screenOf(top);
  if (top === "usbaudio/USBAudio") return { go: "system/Entertainment" };
  if (!screen) return {};
  viewOf(u, screen);
  if (!u.trail.length) return { go: "usbaudio/USBAudio" };
  u.view = u.trail.pop();
  return level(top, browse.screenOf(u.view));
}

function setState(state) {
  return transport(function (u, s) { u.state = state; return { frames: [player(s)] }; });
}

function browseContext(s, p) {
  var b = p.browseContext || {}, f = b.filterList && b.filterList.filter && b.filterList.filter[0] || allSongs();
  var r = browse.rows(s.usbaudio, f) || { items: [] }, offset = Math.max(0, b.offset || 0), count = Math.max(0, b.count || 0);
  return { browseContextReply: { totalCount: r.items.length, itemList: r.items.slice(offset, offset + count).map(function (row) {
    return { itemName: row.name, itemId: row.id, itemType: row.type };
  }) } };
}

// the name of a folder and of the one above it; the root has no name
function folderInfo(s, p) {
  var u = s.usbaudio, f = browse.folderOf(u, (p.getBrowseFolderInfo || {}).itemId), up = f && browse.folderOf(u, f.parent);
  if (!f) return { getBrowseFolderInfoReply: { result: 1 } };
  return { getBrowseFolderInfoReply: {
    result: 0, folderName: f.id === browse.ROOT ? "" : f.name, parentId: up ? up.id : INVALID, parentName: up ? up.name : ""
  } };
}

var ctx = {
  USBAudio: device,
  NowPlaying: function (s) { return device(s).concat(nowPlaying(s)); }
}, payload = {}, events = {
  PlaySongIndex: playIndex,
  PlaybackJumpToPosition: jump,
  Repeat: cycle("repeat", REPEAT),
  Shuffle: cycle("shuffle", SHUFFLE),
  BrowseSongs: enter("Songs"),
  SongList: enter("Songs")
};
SCREENS.forEach(function (screen) {
  ctx[screen] = device;
  payload[screen] = function (s) { return browse.payload(s.usbaudio, viewOf(s.usbaudio, screen)); };
  if (screen !== "Songs") events["Browse" + screen] = enter(screen);
});
["BrowsePlaylist", "BrowseGenre", "BrowseArtistGUI", "BrowseArtistAlbum", "BrowseAlbumArtist", "BrowseFolder", "BrowseAll"].forEach(function (id) {
  events[id] = open(id);
});

var usbaudio = {
  ctx: ctx,
  reset: reset,
  payload: payload,
  events: events,
  appsdk: {
    "usbms/BrowseContext": browseContext,
    "usbms/GetBrowseFolderInfo": folderInfo,
    "usbms/GetAlphabet": function () { return { getAlphabetReply: { item: [] } }; }
  }
};

function reset(s) { delete s.usbaudio.announced; }

module.exports = {
  apps: { usbaudio: usbaudio },
  transport: { USB_A: {
    "Global.Play": setState("Playing"), "Global.Resume": setState("Playing"), "Global.Pause": setState("Paused"),
    "Global.Next": skip(1), "Global.Previous": skip(-1), "Global.MenuUp": menuUp,
    "Global.PreviousHoldStart": holdStart(-1), "Global.NextHoldStart": holdStart(1),
    "Global.PreviousHoldStop": holdStop(-1), "Global.NextHoldStop": holdStop(1)
  } }
};
