// CD player app module: a data disc with folders, now playing, repeat and shuffle, track and folder lists.
//
// Contract ids (names only), read from the stock cd app:
//   cd  DiscType           payload { type: "DataCD" | "AudioCD" }            once per GUI page (connect)
//   cd  TotalTrackNumber   payload { number }                                 once per GUI page
//   cd  RepeatSetting      payload { repeatSetting: "RepeatOff" | "RepeatTrack" | "RepeatFolder" }
//   cd  ShuffleSetting     payload { shuffleSetting: "ShuffleOff" | "ShuffleFolder" | "ShuffleDisk" }
//   cd  CurrentMetaData    payload.status.trackMetadata { songName, artistName, albumName, folderName, discName }
//   cd  CurrentTrackPlayStatus   payload.status { length, elapsed (each { hours, minutes, seconds }), currentTrackNumber }
//   cd  OperationStatus    payload { status: "Playing" | "Paused" }
//   cd  UserSelection      payload.content { Selection_Name, FolderIsRoot, DiscIsCDDA }   list title; the list loads after it
//   cd  Go_Back_CD_Event   no payload; the open list asks for its rows again
//   appsdk  cd/GetFolderContents_Req   request params { index, itemsCount }
//                                      reply   params { totalItemsInFolder, listSize, itemList { item_List [{ item_Index, item_Name, item_Type }] } }
//   screens NowPlaying, TrackList, ContentList
//   events  SelectTrackList, SelectRootFolder, SelectCurrentFolder   control panel buttons that open a list
//   events  SelectFolderName      payload { folderIndex }     ContentList folder row
//   events  SelectAudioFileName   payload { audioFileIndex }  ContentList file row
//   events  SelectTrackNumber     payload { trackNumber }     TrackList row
//   events  SelectRepeatData      payload { repeatDataSetting }
//   events  SelectShuffleData     payload { shuffleDataSetting }
//   events  GoSettings, SelectSource       control panel buttons (routes.json)
//   events  Global.Play, Resume, Pause, Next, Previous, MenuUp (uiaId common)   transport block below, CD source only
// item_Type 84 is a file and 70 a folder; an item_Index is the row position in the list that was requested.
// state.cd.folders are the folder names and each track names its folder by index (null in the root).
// state.cd.view tells which list the next GetFolderContents_Req reads.
//
// Variants. A disc is either a data disc (folders and files, shown) or an audio disc. The audio disc side
// (TrackList of numbered tracks, SelectRepeatMusic, SelectShuffleMusic) is not shown.
// Control panel buttons left unmapped: scan (HandleStartScan, HandleStopScan) and the hold of prev and next (Global.Rewind,
// Global.FastForward). The stock app reads the OperationStatus payload two ways (status as the plain string "Playing" in one handler,
// status.operationStatus in another), so the msg that shows scanning cannot be read from the sources. Rewind and fast-forward need a
// playback clock, and the simulator has none: the elapsed time stays 0.
// Menu up (leftBtnStyle menuUp) is set on ContentList and on NowPlaying when it was opened from ContentList. It is answered only inside a
// folder (up to the root list). At the root list and on NowPlaying it does nothing: the MMUI picks that destination and the stock GUI
// sources do not say where it is.
// Not emulated: the disc error and mechanical error screens, and the disc loading and eject states.

var ITEM_FILE = 84, ITEM_FOLDER = 70;
var REPEAT = ["RepeatOff", "RepeatTrack", "RepeatFolder"];
var SHUFFLE = ["ShuffleOff", "ShuffleFolder", "ShuffleDisk"];

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "cd", params: { payload: payload } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v >= 0; }

// the rows of the open list: all tracks in TrackList; folders then files at the root and the folder files below it in ContentList
function rows(c) {
  var out = [];
  function file(t, i) { out.push({ name: c.tracks[i].songName, type: ITEM_FILE, track: i }); }
  if (c.view === "tracks") c.tracks.forEach(file);
  else if (c.path === null) {
    c.folders.forEach(function (name, i) { out.push({ name: name, type: ITEM_FOLDER, folder: i }); });
    c.tracks.forEach(function (t, i) { if (t.folder === null) file(t, i); });
  } else c.tracks.forEach(function (t, i) { if (t.folder === c.path) file(t, i); });
  return out;
}

function selection(c) {
  var tracks = c.view === "tracks", root = tracks || c.path === null;
  return msg("UserSelection", { content: { Selection_Name: tracks ? "track list" : (root ? c.discName : c.folders[c.path]), FolderIsRoot: root, DiscIsCDDA: false } });
}

// the GUI reads a time as hours, minutes and seconds
function hms(sec) { return { hours: Math.floor(sec / 3600), minutes: Math.floor(sec % 3600 / 60), seconds: sec % 60 }; }

function track(c) {
  var t = c.tracks[c.playing];
  return [
    msg("CurrentMetaData", { status: { trackMetadata: { songName: t.songName, artistName: t.artistName, albumName: t.albumName, folderName: t.folderName, discName: c.discName } } }),
    msg("CurrentTrackPlayStatus", { status: { length: hms(t.length), elapsed: hms(0), currentTrackNumber: c.playing + 1 } }),
    msg("OperationStatus", { status: c.state })
  ];
}

function setting(list, key, field, msgId) {
  return function (s, p) {
    if (list.indexOf(p[field]) < 0) return {};
    s.cd[key] = p[field];
    var out = {}; out[msgId === "RepeatSetting" ? "repeatSetting" : "shuffleSetting"] = s.cd[key];
    return { frames: [msg(msgId, out)] };
  };
}

function open(view) {
  return function (s) { s.cd.view = view; return { go: view === "tracks" ? "cd/TrackList" : "cd/ContentList" }; };
}

var cd = {
  ctx: {
    NowPlaying: function (s) { return s.cd.tracks[s.cd.playing] ? track(s.cd) : []; },
    // the list screens set which list the next row request reads
    TrackList: function (s) { s.cd.view = "tracks"; return [selection(s.cd)]; },
    ContentList: function (s) { s.cd.view = "content"; return [selection(s.cd)]; }
  },
  events: {
    SelectTrackList: open("tracks"),
    SelectRootFolder: function (s) { s.cd.path = null; return open("content")(s); },
    SelectCurrentFolder: open("content"),
    SelectFolderName: function (s, p) {
      var r = s.cd.path === null && s.cd.view === "content" && whole(p.folderIndex) && rows(s.cd)[p.folderIndex];
      if (!r || r.type !== ITEM_FOLDER) return {};
      s.cd.path = r.folder;
      return { frames: [selection(s.cd), msg("Go_Back_CD_Event", {})] };
    },
    SelectAudioFileName: function (s, p) {
      var r = s.cd.view === "content" && whole(p.audioFileIndex) && rows(s.cd)[p.audioFileIndex];
      if (!r || r.type !== ITEM_FILE) return {};
      return play(s.cd, r.track);
    },
    SelectTrackNumber: function (s, p) {
      if (!whole(p.trackNumber) || p.trackNumber >= s.cd.tracks.length) return {};
      return play(s.cd, p.trackNumber);
    },
    SelectRepeatData: setting(REPEAT, "repeat", "repeatDataSetting", "RepeatSetting"),
    SelectShuffleData: setting(SHUFFLE, "shuffle", "shuffleDataSetting", "ShuffleSetting")
  },
  appsdk: {
    "cd/GetFolderContents_Req": function (s, p) {
      var all = rows(s.cd), index = whole(p.index) ? p.index : 0, count = whole(p.itemsCount) ? p.itemsCount : 0;
      var page = all.slice(index, index + count);
      return { totalItemsInFolder: all.length, listSize: page.length, itemList: { item_List: page.map(function (r, i) {
        return { item_Index: index + i, item_Name: r.name, item_Type: r.type };
      }) } };
    }
  },
  after: {
    connect: function (s) {
      var c = s.cd;
      return [
        msg("DiscType", { type: c.discType }), msg("TotalTrackNumber", { number: c.tracks.length }),
        msg("RepeatSetting", { repeatSetting: c.repeat }), msg("ShuffleSetting", { shuffleSetting: c.shuffle })
      ];
    }
  }
};

// play the track at index i, shown on the now playing screen
function play(c, i) {
  c.playing = i; c.state = "Playing";
  return { go: "cd/NowPlaying" };
}

// the transport buttons come from the common app; loader.js calls these only while CD is the active source
function transport(fn) { return function (s) { return fn(s.cd); }; }
function setState(state) {
  return transport(function (c) { c.state = state; return { frames: [msg("OperationStatus", { status: state })] }; });
}
// move by n tracks, wrapping past either end of the disc
function skip(n) {
  return transport(function (c) {
    if (!c.tracks.length) return {};
    c.playing = (c.playing + n + c.tracks.length) % c.tracks.length;
    c.state = "Playing";
    return { frames: track(c) };
  });
}

module.exports = {
  apps: { cd: cd },
  transport: { CD: {
    "Global.Play": setState("Playing"), "Global.Resume": setState("Playing"), "Global.Pause": setState("Paused"),
    "Global.Next": skip(1), "Global.Previous": skip(-1),
    // the back button of a folder list goes up one folder and the list asks for its rows again
    "Global.MenuUp": transport(function (c) {
      if (c.view !== "content" || c.path === null) return {};
      c.path = null;
      return { frames: [selection(c), msg("Go_Back_CD_Event", {})] };
    })
  } }
};
