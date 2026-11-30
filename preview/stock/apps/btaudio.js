// Bluetooth audio app module: now playing, shuffle, repeat and scan toggles, play/pause/next/previous, folder browsing.
//
// Contract ids (names only), read from the stock btaudio app:
//   btaudio  DeviceInfo          payload { connected, deviceName }            once per GUI page (connect)
//   btaudio  DeviceCapability    payload.capability { repeat, random, scanPlay }   "ON" shows the toggle button
//   btaudio  SettingsSupported   payload.SupportedSettings { RepeatOff|Single|All, ShuffleOff|Group|All, ScanOff|Group|All }
//   btaudio  ObjectInfo          payload.songDetails { titleInfo, trackDuration (ms) }
//   btaudio  PlayerState         payload { playerState: "PLAYING" | "PAUSED" | "STOPPED" }
//   btaudio  ElapsedTime         payload { time (ms) }
//   btaudio  ShuffleState        payload { shuffle: "Off" | "Group" | "All" }
//   btaudio  RepeatState         payload { repeat: "Off" | "Single" | "All" }
//   btaudio  ScanState           payload { scan: "Off" | "Group" | "All" }
//   btaudio  CurrentFolder       payload { folderName, subItemCount, isRootFolder, isPlaylist }   FileNavigation
//   btaudio  FolderItem          payload.folderItem { name, index, attribute, type: "File" | "Folder" }   one per list row; index counts from 1
//   screens  NowPlayingAVRCP14, FileNavigation
//   events   ToggleShuffle, ToggleRepeat, ScanPlay                    each steps to the next value, wrapping
//   events   SelectRootMenu                                           opens FileNavigation at the root
//   events   GetSongList         payload { count, offset (from 0) }            answered with FolderItem frames
//   events   SelectFolder, SelectTrack   payload { folder | track, index, attribute }   list row; index is the FolderItem index
//   events   SelectSource, SelectSettings                             control panel buttons (routes.json)
//   events   Global.Play, Resume, Pause, Next, Previous, MenuUp (uiaId common)   transport block below, BTAudio source only
// state.btaudio.tracks is the track list; folders and rootTracks index into it; path is the open folder (null at the root).
//
// Variants. The GUI picks one now playing screen by the phone profile: NowPlayingAVRCP14 (full controls and
// browsing, shown), NowPlayingAVRCP13, NowPlayingAVRCP10 and NowPlayingA2DP (fewer controls, not shown).
// Not emulated: the Disconnect, DeviceUnsupported, MobileDeviceError, SongUnsupported, BrowsingUnsupported and
// ReconnectingBtDevice screens. The hold of prev and next (Global.Rewind, Global.FastForward) is left unmapped: it needs a playback
// clock, and the simulator has none. The scrubber has no handler.

var NEXT = {
  shuffle: { Off: "Group", Group: "All", All: "Off" },
  repeat: { Off: "Single", Single: "All", All: "Off" },
  scan: { Off: "Group", Group: "All", All: "Off" }
};
var ROOT_NAME = "Bluetooth";
var SUPPORTED = { RepeatOff: true, RepeatSingle: true, RepeatAll: true, ShuffleOff: true, ShuffleGroup: true, ShuffleAll: true, ScanOff: true, ScanGroup: true, ScanAll: true };

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "btaudio", params: { payload: payload } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v >= 0; }

// the rows of the open folder: folders first at the root, then the tracks
function rows(b) {
  var out = [];
  if (b.path === null) {
    b.folders.forEach(function (f, i) { out.push({ name: f.name, type: "Folder", folder: i }); });
    b.rootTracks.forEach(function (t) { out.push({ name: b.tracks[t].titleInfo, type: "File", track: t }); });
  } else {
    b.folders[b.path].tracks.forEach(function (t) { out.push({ name: b.tracks[t].titleInfo, type: "File", track: t }); });
  }
  return out;
}

function currentFolder(b) {
  return msg("CurrentFolder", { folderName: b.path === null ? ROOT_NAME : b.folders[b.path].name, subItemCount: rows(b).length, isRootFolder: b.path === null, isPlaylist: false });
}

function track(b) {
  var t = b.tracks[b.playing];
  return [
    msg("ObjectInfo", { songDetails: { titleInfo: t.titleInfo, trackDuration: t.trackDuration } }),
    msg("PlayerState", { playerState: b.state }),
    msg("ElapsedTime", { time: 0 })
  ];
}

function toggle(key, msgId, field) {
  return function (s) {
    var b = s.btaudio;
    if (!NEXT[key][b[key]]) return {};
    b[key] = NEXT[key][b[key]];
    var p = {}; p[field] = b[key];
    return { frames: [msg(msgId, p)] };
  };
}

// the connection facts and the controls the phone supports
function device(s) {
  var b = s.btaudio;
  return [
    msg("DeviceInfo", { connected: b.connected, deviceName: b.deviceName }),
    msg("SettingsSupported", { SupportedSettings: SUPPORTED }),   // before the capability: the GUI builds the buttons from both
    msg("DeviceCapability", { capability: { repeat: "ON", random: "ON", scanPlay: "ON" } })
  ];
}

var btaudio = {
  ctx: {
    NowPlayingAVRCP14: function (s) {
      var b = s.btaudio;
      if (!b.tracks[b.playing]) return [];   // nothing to show for an empty phone
      return track(b).concat(
        msg("ShuffleState", { shuffle: b.shuffle }), msg("RepeatState", { repeat: b.repeat }), msg("ScanState", { scan: b.scan }));
    },
    FileNavigation: function (s) { return [currentFolder(s.btaudio)]; }
  },
  events: {
    ToggleShuffle: toggle("shuffle", "ShuffleState", "shuffle"),
    ToggleRepeat: toggle("repeat", "RepeatState", "repeat"),
    ScanPlay: toggle("scan", "ScanState", "scan"),
    SelectRootMenu: function (s) { s.btaudio.path = null; return { go: "btaudio/FileNavigation" }; },
    GetSongList: function (s, p) {
      if (!whole(p.count) || !whole(p.offset)) return {};
      return { frames: rows(s.btaudio).slice(p.offset, p.offset + p.count).map(function (r, i) {
        return msg("FolderItem", { folderItem: { name: r.name, index: p.offset + i + 1, attribute: 0, type: r.type } });
      }) };
    },
    SelectFolder: function (s, p) {
      var r = whole(p.index) && rows(s.btaudio)[p.index - 1];
      if (!r || r.type !== "Folder") return {};
      s.btaudio.path = r.folder;
      return { frames: [currentFolder(s.btaudio)] };
    },
    SelectTrack: function (s, p) {
      var r = whole(p.index) && rows(s.btaudio)[p.index - 1];
      if (!r || r.type !== "File") return {};
      s.btaudio.playing = r.track; s.btaudio.state = "PLAYING";
      return { go: "btaudio/NowPlayingAVRCP14" };
    }
  },
  after: { connect: device }
};


// the transport buttons come from the common app; loader.js calls these only while BTAudio is the active source
function transport(fn) { return function (s) { return fn(s.btaudio); }; }
function setState(state) {
  return transport(function (b) { b.state = state; return { frames: [msg("PlayerState", { playerState: state })] }; });
}
// move by n tracks, wrapping past either end of the list
function skip(n) {
  return transport(function (b) {
    if (!b.tracks.length) return {};
    b.playing = (b.playing + n + b.tracks.length) % b.tracks.length;
    b.state = "PLAYING";
    return { frames: track(b) };
  });
}

module.exports = {
  apps: { btaudio: btaudio },
  transport: { BTAudio: {
    "Global.Play": setState("PLAYING"), "Global.Resume": setState("PLAYING"), "Global.Pause": setState("PAUSED"),
    "Global.Next": skip(1), "Global.Previous": skip(-1),
    "Global.MenuUp": transport(function (b) {
      if (b.path === null) return {};
      b.path = null;
      return { frames: [currentFolder(b)] };
    })
  } }
};
