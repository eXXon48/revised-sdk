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
//   events   Global.Play, Resume, Pause, Next, Previous (uiaId common)        now playing transport buttons
// itemType 2 is a playable file. The track and list ids are indexes into state.usbaudio.tracks.

var INVALID = 2147483647, ALL_SONGS = 6, PLAYABLE_FILE = 2;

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

function nowPlaying(s) {
  if (!s.usbaudio.tracks.length) return [];
  return [msg("NowPlayingData", {
    filters: { filterEnum: ALL_SONGS, idLevel1: INVALID, idLevel2: INVALID, idLevel3: INVALID },
    playListName: "", trackId: s.usbaudio.playing, trackIdOffSetInList: s.usbaudio.playing,
    repeatMode: "USBM_REPEAT_MODE_NONE", shuffleMode: "USBM_SHUFFLE_MODE_NONE" })].concat(track(s));
}

// play the track at index i, shown on the now playing screen
function play(s, i) {
  if (typeof i !== "number" || i % 1 !== 0 || i < 0 || i >= s.usbaudio.tracks.length) return {};
  s.usbaudio.playing = i;
  s.usbaudio.state = "Playing";
  return { frames: nowPlaying(s), go: "usbaudio/NowPlaying" };
}

// the transport buttons come from the common app; only the USB source answers them
function transport(fn) {
  return function (s) {
    if (s.system.activeSource !== "USB_A") return {};
    return fn(s.usbaudio, s);
  };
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
  events: { PlaySongIndex: function (s, p) { return play(s, p.objectId); } },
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

var common = {
  events: {
    "Global.Play": setState("Playing"), "Global.Resume": setState("Playing"), "Global.Pause": setState("Paused"),
    "Global.Next": skip(1), "Global.Previous": skip(-1)
  }
};

module.exports = { apps: { usbaudio: usbaudio, common: common } };
