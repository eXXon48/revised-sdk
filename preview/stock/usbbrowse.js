// The browse library of the usbaudio module: the lists behind the Playlists, Artists, Albums, Genres, Folders and Songs screens,
// all built from the one usbaudio fixture (state.usbaudio: tracks, playlists, folders).
//
// What the stock GUI decides, and what this file stands in for. The GUI names the screen it shows by a path (ctxtChg payload.path)
// and asks the device for the rows with a filter { filterEnum, idLevel1..3 } over usbms/BrowseContext. The id levels hold the genre, artist,
// album, playlist or folder the user picked on the way down. The MMUI picks the next path when a row is pressed; the stock sources do not
// show that table, so TRANS below is the simulator's own choice. It follows the path names of the stock browsing table: a genre leads to
// its artists, an artist with several albums to the album list, an artist with one album straight to the songs, and so on.
//
// Ids are positions: a genre, artist or album id is the index in the sorted list of all names of that kind, a playlist id the index
// in state.usbaudio.playlists, a song id the index in state.usbaudio.tracks, and a folder id is the id in state.usbaudio.folders (the root is 1).
// Album names are unique in the fixture, so an album is told apart by its name alone and no artist disambiguation screen is needed.
// Genre, artist and album lists are sorted by name. Song lists keep the order of the fixture, and a playlist the order of its entries.
// This file is not an app module: it sits beside apps/ so that the loader does not read it as one.

var INVALID = 2147483647, FILE = 2, BROWSABLE = 1, ROOT = 1;

// path: [screen, filterEnum, the kinds of the picked ids in id level order], from the stock browsing table
var PATHS = {
  AllPlaylists: ["Playlists", 5],
  PlaylistSongs: ["Songs", 22, "playlist"],
  AllGenres: ["Genres", 14],
  GenreArtists: ["Artists", 17, "genre"],
  GenresAllArtists: ["Artists", 8],
  Genre_AllAlbums: ["Albums", 15, "genre"],
  Genre_ArtistAlbums: ["Albums", 18, "genre", "artist"],
  GenresAllArtists_ArtistAlbums: ["Albums", 9, "artist"],
  GenresAllArtists_AllAlbums: ["Albums", 0],
  AllArtists: ["Artists", 8],
  ArtistAlbums: ["Albums", 9, "artist"],
  AllArtistsAllAlbums: ["Albums", 0],
  AllAlbums: ["Albums", 0],
  AllSongs: ["Songs", 6],
  AlbumSongs: ["Songs", 3, "album"],
  AlbumsAllSongs: ["Songs", 6],
  Artist_AlbumSongs: ["Songs", 10, "artist", "album"],
  Artist_OneAlbumSongs: ["Songs", 10, "artist", "album"],
  Artist_AllSongs: ["Songs", 11, "artist"],
  ArtistsAllAlbums_AlbumSongs: ["Songs", 3, "album"],
  ArtistsAllAlbums_AllSongs: ["Songs", 6],
  Genre_Artist_AlbumSongs: ["Songs", 19, "genre", "artist", "album"],
  Genre_Artist_OneAlbumSongs: ["Songs", 19, "genre", "artist", "album"],
  Genre_Artist_AllSongs: ["Songs", 20, "genre", "artist"],
  Genre_AllAlbums_AlbumSongs: ["Songs", 16, "genre", "album"],
  Genre_AllAlbums_AllSongs: ["Songs", 21, "genre"],
  GenresAllArtists_Artist_AlbumSongs: ["Songs", 10, "artist", "album"],
  GenresAllArtists_Artist_OneAlbumSongs: ["Songs", 10, "artist", "album"],
  GenresAllArtists_Artist_AllSongs: ["Songs", 11, "artist"],
  GenresAllArtists_AllAlbums_AlbumSongs: ["Songs", 3, "album"],
  GenresAllArtists_AllAlbums_AllSongs: ["Songs", 6],
  FolderSongs: ["Folders", 4, "folder"],
  FolderAllSongs: ["Folders", 7, "folder"]
};

// the path a screen starts on when the main menu opens it
var ENTRY = {
  Playlists: "AllPlaylists", Genres: "AllGenres", Artists: "AllArtists", Albums: "AllAlbums", Songs: "AllSongs", Folders: "FolderSongs"
};

// what a row press does: path, then the event the GUI sends, then the path the simulator opens
var TRANS = {
  AllPlaylists: { BrowsePlaylist: "PlaylistSongs" },
  AllGenres: { BrowseGenre: "GenreArtists", BrowseAll: "GenresAllArtists" },
  GenreArtists: { BrowseArtistGUI: "Genre_ArtistAlbums", BrowseArtistAlbum: "Genre_Artist_OneAlbumSongs", BrowseAll: "Genre_AllAlbums" },
  Genre_ArtistAlbums: { BrowseAlbumArtist: "Genre_Artist_AlbumSongs", BrowseAll: "Genre_Artist_AllSongs" },
  Genre_AllAlbums: { BrowseAlbumArtist: "Genre_AllAlbums_AlbumSongs", BrowseAll: "Genre_AllAlbums_AllSongs" },
  GenresAllArtists: { BrowseArtistGUI: "GenresAllArtists_ArtistAlbums", BrowseArtistAlbum: "GenresAllArtists_Artist_OneAlbumSongs", BrowseAll: "GenresAllArtists_AllAlbums" },
  GenresAllArtists_ArtistAlbums: { BrowseAlbumArtist: "GenresAllArtists_Artist_AlbumSongs", BrowseAll: "GenresAllArtists_Artist_AllSongs" },
  GenresAllArtists_AllAlbums: { BrowseAlbumArtist: "GenresAllArtists_AllAlbums_AlbumSongs", BrowseAll: "GenresAllArtists_AllAlbums_AllSongs" },
  AllArtists: { BrowseArtistGUI: "ArtistAlbums", BrowseArtistAlbum: "Artist_OneAlbumSongs", BrowseAll: "AllArtistsAllAlbums" },
  ArtistAlbums: { BrowseAlbumArtist: "Artist_AlbumSongs", BrowseAll: "Artist_AllSongs" },
  AllArtistsAllAlbums: { BrowseAlbumArtist: "ArtistsAllAlbums_AlbumSongs", BrowseAll: "ArtistsAllAlbums_AllSongs" },
  AllAlbums: { BrowseAlbumArtist: "AlbumSongs", BrowseAll: "AlbumsAllSongs" },
  FolderSongs: { BrowseFolder: "FolderSongs", BrowseAll: "FolderAllSongs" }
};

// the payload fields of each event that names a pick: kind -> [name field, id field]
var PICK = {
  BrowsePlaylist: { playlist: ["playlistName", "playlistId"] },
  BrowseGenre: { genre: ["genreName", "genreId"] },
  BrowseArtistGUI: { artist: ["artistName", "artistId"] },
  BrowseArtistAlbum: { artist: ["artistName", "artistId"], album: ["albumName", "albumId"] },
  BrowseAlbumArtist: { album: ["albumName", "albumId"] },
  BrowseFolder: { folder: [null, "folderId"] },
  BrowseAll: {}
};

// filterEnum: what the rows are, and which kinds of id narrow them
var CAT = {
  0: { list: "album", kinds: [] }, 3: { list: "song", kinds: ["album"] }, 4: { list: "folder" }, 5: { list: "playlist", kinds: [] },
  6: { list: "song", kinds: [] }, 7: { list: "tree" }, 8: { list: "artist", kinds: [] }, 9: { list: "album", kinds: ["artist"] },
  10: { list: "song", kinds: ["artist", "album"] }, 11: { list: "song", kinds: ["artist"] }, 14: { list: "genre", kinds: [] },
  15: { list: "album", kinds: ["genre"] }, 16: { list: "song", kinds: ["genre", "album"] }, 17: { list: "artist", kinds: ["genre"] },
  18: { list: "album", kinds: ["genre", "artist"] }, 19: { list: "song", kinds: ["genre", "artist", "album"] },
  20: { list: "song", kinds: ["genre", "artist"] }, 21: { list: "song", kinds: ["genre"] }, 22: { list: "song", kinds: ["playlist"] }
};

function whole(v) { return typeof v === "number" && v % 1 === 0 && v >= 0; }

// the sorted names of each kind, so that an id is a position in one of these lists
function lib(u) {
  function names(key) {
    var seen = {}, out = [];
    u.tracks.forEach(function (t) { if (t[key] && !seen[t[key]]) { seen[t[key]] = true; out.push(t[key]); } });
    return out.sort();
  }
  return { genre: names("genre"), artist: names("artist"), album: names("album"), playlist: (u.playlists || []).map(function (p) { return p.name; }) };
}

function folderOf(u, id) {
  if (id === ROOT) return { id: ROOT, name: "/", parent: INVALID };
  return (u.folders || []).filter(function (f) { return f.id === id; })[0] || null;
}

// the folder and all folders below it
function subtree(u, id) {
  var ids = [id];
  (u.folders || []).forEach(function (f) { if (f.parent === id) ids = ids.concat(subtree(u, f.id)); });
  return ids;
}

// the track indexes a filter picks, in list order; null when an id does not name anything
function tracksOf(u, kinds, ids) {
  var L = lib(u), base = [], out = [], ok = true, at = kinds.indexOf("playlist");
  kinds.forEach(function (k, n) { if (!whole(ids[n]) || ids[n] >= L[k].length) ok = false; });
  if (!ok) return null;
  if (at >= 0) base = u.playlists[ids[at]].tracks.filter(function (i) { return !!u.tracks[i]; });
  else u.tracks.forEach(function (t, i) { base.push(i); });
  base.forEach(function (i) {
    var keep = true;
    kinds.forEach(function (k, n) { if (k !== "playlist" && u.tracks[i][k] !== L[k][ids[n]]) keep = false; });
    if (keep) out.push(i);
  });
  return out;
}

// The rows a filter lists: { items: [{ name, id, type }], tracks: [the playable track indexes in row order] }, or null for an unknown filter.
function rows(u, filter) {
  var c = filter && CAT[filter.filterEnum], ids, tr, L, items = [], seen = {}, inside;
  if (!c) return null;
  ids = [filter.idLevel1, filter.idLevel2, filter.idLevel3];
  L = lib(u);
  if (c.list === "folder" || c.list === "tree") {
    if (!folderOf(u, ids[0])) return null;
    inside = c.list === "tree" ? subtree(u, ids[0]) : [ids[0]];
    if (c.list === "folder") (u.folders || []).forEach(function (f) { if (f.parent === ids[0]) items.push({ name: f.name, id: f.id, type: BROWSABLE }); });
    u.tracks.forEach(function (t, i) { if (inside.indexOf(t.folder || ROOT) >= 0) items.push({ name: t.title, id: i, type: FILE }); });
  } else if (c.list === "playlist") {
    L.playlist.forEach(function (name, i) { items.push({ name: name, id: i, type: BROWSABLE }); });
  } else {
    tr = tracksOf(u, c.kinds, ids);
    if (!tr) return null;
    if (c.list === "song") tr.forEach(function (i) { items.push({ name: u.tracks[i].title, id: i, type: FILE }); });
    else {
      tr.forEach(function (i) { seen[u.tracks[i][c.list]] = true; });
      L[c.list].forEach(function (name, i) { if (seen[name]) items.push({ name: name, id: i, type: BROWSABLE }); });
    }
  }
  return { items: items, tracks: items.filter(function (r) { return r.type === FILE; }).map(function (r) { return r.id; }) };
}

// the filter that lists a view; a view is { path, sel: { kind: id } }
function filterOf(view) {
  var p = PATHS[view.path], f = { filterEnum: p[1], idLevel1: INVALID, idLevel2: INVALID, idLevel3: INVALID };
  p.slice(2).forEach(function (k, n) { f["idLevel" + (n + 1)] = view.sel[k]; });
  return f;
}

function screenOf(view) { return PATHS[view.path][0]; }

// the view a screen shows when the main menu opens it
function entry(screen) {
  var v = { path: ENTRY[screen], sel: {} };
  if (screen === "Folders") v.sel.folder = ROOT;
  return v;
}

// the ctxtChg payload of a view: the path and the picks that the screen title and the next request are built from
function payload(u, view) {
  var kinds = PATHS[view.path].slice(2), L = lib(u), p = { path: view.path }, f;
  if (!kinds.length) return p;
  if (kinds[0] === "folder") {
    f = folderOf(u, view.sel.folder);
    p.folderId = view.sel.folder;
    p.folderName = f ? f.name : "/";
    return p;
  }
  p.metadata = {};
  kinds.forEach(function (k) { p.metadata[k + "Name"] = L[k][view.sel[k]]; p.metadata[k + "Id"] = view.sel[k]; });
  return p;
}

// The view a row press leads to, or null when the event does not fit the screen or names something that is not in its list.
function next(u, view, eventId, p) {
  var to = TRANS[view.path] && TRANS[view.path][eventId], pick = PICK[eventId], L = lib(u), sel = {}, v = { path: to, sel: {} };
  var listed = CAT[PATHS[view.path][1]].list, list, kind, id, name, count;
  if (!to) return null;
  list = rows(u, filterOf(view));
  for (kind in view.sel) sel[kind] = view.sel[kind];
  for (kind in pick) {
    id = p[pick[kind][1]];
    name = pick[kind][0] ? p[pick[kind][0]] : null;
    if (!whole(id) || (name !== null && L[kind][id] !== name)) return null;
    sel[kind] = id;
  }
  // the first pick is a row of this screen
  if (pick[listed] && !list.items.some(function (r) { return r.type === BROWSABLE && r.id === sel[listed]; })) return null;
  if (!PATHS[to].slice(2).every(function (k) { v.sel[k] = sel[k]; return sel[k] !== undefined; })) return null;
  if (eventId === "BrowseArtistGUI" || eventId === "BrowseArtistAlbum") {
    // the GUI counts the artist's albums first: several lead to the album list, one straight to its songs
    count = rows(u, view.sel.genre === undefined
      ? { filterEnum: 9, idLevel1: sel.artist, idLevel2: INVALID, idLevel3: INVALID }
      : { filterEnum: 18, idLevel1: view.sel.genre, idLevel2: sel.artist, idLevel3: INVALID });
    if (!count || (count.items.length > 1) !== (eventId === "BrowseArtistGUI")) return null;
    if (eventId === "BrowseArtistAlbum" && count.items[0].id !== sel.album) return null;
  }
  return v;
}

module.exports = {
  INVALID: INVALID, FILE: FILE, BROWSABLE: BROWSABLE, ROOT: ROOT, PATHS: PATHS, TRANS: TRANS, ENTRY: ENTRY,
  lib: lib, folderOf: folderOf, rows: rows, filterOf: filterOf, screenOf: screenOf, entry: entry, payload: payload, next: next
};
