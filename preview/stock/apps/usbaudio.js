// USB audio app module: fixture track list, browse over AppSDK, play, pause, next, previous.
//
// Contract ids (names only), read from the stock usbaudio app:
//   usbaudio TimedSbn_ConnectionStatus  payload { status: "Connected", usb: "A", name, deviceId, type }   once per GUI page
//   usbaudio MetadataBrowsingPossible   payload { deviceId, isEmpty, isEmptyRadio }   enables the root menu entries
//   usbaudio DeviceSelected             payload { deviceId }
//   usbaudio NowPlayingData             payload { filters { filterEnum, idLevel1..3 }, playListName, trackId,
//                                                 trackIdOffSetInList, repeatMode, shuffleMode }
//   usbaudio ObjectInfo                 payload { trackIndex, trackIdOffSetInList, genre, artist, title, album }
//   usbaudio PlaybackStatus             payload { deviceId, trackDuration, elapsedTime }
//   usbaudio PlayerState                payload { playerState: "PLAY" | "PAUSE" }
//   usbaudio Songs context              ctxtChg payload { path: "AllSongs" } selects the request
//   appsdk   usbms/BrowseContext        request params.browseContext { offset, count }
//                                       reply   params.browseContextReply { totalCount, itemList [{ itemName, itemId, itemType }] }
//   appsdk   usbms/GetAlphabet          reply   params.getAlphabetReply { item: [] }
//   events   PlaySongIndex              payload { filter, objectId }       song list item
//   events   BrowseSongs, SongList, SelectRootFolder, SelectSourceMenu       menu and now playing buttons
//   usbaudio RepeatShuffleStatus        payload { repeat: USBM_REPEAT_MODE_NONE | ALL | ONE, shuffle: USBM_SHUFFLE_MODE_NONE | TRACKS }
//   events   Repeat, Shuffle                                                  now playing buttons; answered with RepeatShuffleStatus
//   events   SelectSettings                                                   now playing button (routes.json)
//   events   Global.Play, Resume, Pause, Next, Previous (uiaId common)        now playing transport buttons
//   events   Global.MenuUp (uiaId common)                                    left button of the root menu and the list screens
// itemType 2 is a playable file. The track and list ids are indexes into state.usbaudio.tracks.
// state.usbaudio.repeat and shuffle hold the two modes (absent means off). The GUI does not say in which order the MMUI steps through the
// repeat modes: the simulator uses none, all, one; shuffle toggles. NowPlayingData carries the modes too.
//
// Menu up: the GUI only sends Global.MenuUp (leftBtnStyle menuUp on USBAudio, Songs and the other browse lists); the MMUI picks the
// screen, and the stock GUI sources do not say which. The simulator goes from Songs to the root menu and from the root menu to the
// source menu (system/Entertainment, where SelectSourceMenu goes). The other browse lists (Playlists, Artists, Albums and the like)
// are not simulated, so they have no menu up. The now playing screen has no such button and gets no handler.
// Control panel buttons left unmapped: GenerateMoreLikeThis (the stock button is enabled only by the MltPossible msg, which this module
// never sends, so it stays disabled), and the hold of prev and next (Global.NextHoldStart, Global.PreviousHoldStart): the simulator has no
// playback clock, so there is no position to scan. The press and release events that every button also sends (PlayPausePress,
// RepeatPress and the like) get no handler: the stock GUI waits for no answer to them.

var INVALID = 2147483647, ALL_SONGS = 6, PLAYABLE_FILE = 2;
var REPEAT = ["USBM_REPEAT_MODE_NONE", "USBM_REPEAT_MODE_ALL", "USBM_REPEAT_MODE_ONE"];
var SHUFFLE = ["USBM_SHUFFLE_MODE_NONE", "USBM_SHUFFLE_MODE_TRACKS"];

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "usbaudio", params: { payload: payload } }; }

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

function track(s) {
  var u = s.usbaudio, t = u.tracks[u.playing];
  if (!t) return [];   // empty device
  return [
    msg("ObjectInfo", { trackIndex: u.playing, trackIdOffSetInList: u.playing, genre: "", artist: t.artist, title: t.title, album: t.album }),
    msg("PlaybackStatus", { deviceId: u.deviceId, trackDuration: t.duration, elapsedTime: 0 }),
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

function nowPlaying(s) {
  if (!s.usbaudio.tracks.length) return [];
  return [msg("NowPlayingData", {
    filters: { filterEnum: ALL_SONGS, idLevel1: INVALID, idLevel2: INVALID, idLevel3: INVALID },
    playListName: "", trackId: s.usbaudio.playing, trackIdOffSetInList: s.usbaudio.playing,
    repeatMode: mode(s).repeat, shuffleMode: mode(s).shuffle })].concat(track(s));
}

// play the track at index i, shown on the now playing screen
function play(s, i) {
  if (typeof i !== "number" || i % 1 !== 0 || i < 0 || i >= s.usbaudio.tracks.length) return {};
  s.usbaudio.playing = i;
  s.usbaudio.state = "Playing";
  return { frames: nowPlaying(s), go: "usbaudio/NowPlaying" };
}

// the transport buttons come from the common app; loader.js calls these only while USB_A is the active source
function transport(fn) {
  return function (s) { return fn(s.usbaudio, s); };
}

// move by n tracks, wrapping past either end of the list
function skip(n) {
  return transport(function (u, s) {
    if (!u.tracks.length) return {};
    u.playing = (u.playing + n + u.tracks.length) % u.tracks.length;
    u.state = "Playing";
    return { frames: track(s) };
  });
}

// the left button of a browse screen goes up one level; only the root menu and Songs exist here
function menuUp(s, p, top) {
  if (top === "usbaudio/Songs") return { go: "usbaudio/USBAudio" };
  if (top === "usbaudio/USBAudio") return { go: "system/Entertainment" };
  return {};
}

function setState(state) {
  return transport(function (u, s) { u.state = state; return { frames: [player(s)] }; });
}

var usbaudio = {
  ctx: {
    USBAudio: device,
    Songs: device,
    NowPlaying: function (s) { return device(s).concat(nowPlaying(s)); }
  },
  reset: reset,
  payload: { Songs: { path: "AllSongs" } },
  events: {
    PlaySongIndex: function (s, p) { return play(s, p.objectId); },
    Repeat: cycle("repeat", REPEAT),
    Shuffle: cycle("shuffle", SHUFFLE)
  },
  appsdk: {
    "usbms/BrowseContext": function (s, p) {
      var b = p.browseContext || {}, all = s.usbaudio.tracks, offset = Math.max(0, b.offset || 0), count = Math.max(0, b.count || 0);
      return { browseContextReply: { totalCount: all.length, itemList: all.slice(offset, offset + count).map(function (t, i) {
        return { itemName: t.title, itemId: offset + i, itemType: PLAYABLE_FILE };
      }) } };
    },
    "usbms/GetAlphabet": function () { return { getAlphabetReply: { item: [] } }; }
  }
};

function reset(s) { delete s.usbaudio.announced; }

module.exports = {
  apps: { usbaudio: usbaudio },
  transport: { USB_A: {
    "Global.Play": setState("Playing"), "Global.Resume": setState("Playing"), "Global.Pause": setState("Paused"),
    "Global.Next": skip(1), "Global.Previous": skip(-1), "Global.MenuUp": menuUp
  } }
};
