// System update app module: the first screens and the installed versions. Nothing is searched or installed.
//
// Contract ids (names only), read from the stock sysupdate app (its _contextTable, _messageTable and event senders):
//   sysupdate  OSVersion          payload { version }
//   sysupdate  GraceNoteVersion   payload { version }
//   sysupdate  FailSafeVersion    payload { version }
//   sysupdate  AvailableUpdates   payload { updates { updatesList: [{ type, version }] } }    not sent
//   screens  SearchMusicDBUpdates, SoftwareInfo, AvailableMusicPackages (list), AvailableSoftwarePackages (list), and the install,
//            progress and result dialogs
//   events   SearchForUpdates, SelectPackage { package }, ConfirmInstall
// Entry: syssettings SelectMusicDatabaseUpdate opens SearchMusicDBUpdates (routes.json). syssettings SelectVersion (the Version Info row of the About
// list, reached from Settings, System tab, About) opens SoftwareInfo (routes.json). state.sysupdate: os, gracenote, failsafe (version strings).
//
// after.connect: the stock handlers keep each version in a page-wide cache, so the msgs go once per page on connect. An empty or
// non-string version is not sent.
// Variants. The package lists and the dialogs after a search need a search result; with no package found the first screens are
// the whole app, so the lists and dialogs are not reachable.
// Dialog buttons (ruling R29): the buttons of SearchMusicDBUpdates and SoftwareInfo close the dialog and nothing else (routes.json). Cancel is
// common Global.Cancel, Search is SearchForUpdates and OK is common Global.Yes. A search never starts.
// Inert (deep flows, ruling R15): SelectPackage, ConfirmInstall. Nothing is installed.
// No GUI-driven change, so the state never changes.

var MSGS = [["OSVersion", "os"], ["GraceNoteVersion", "gracenote"], ["FailSafeVersion", "failsafe"]];

module.exports = {
  after: {
    connect: function (s) {
      var c = s.sysupdate || {};
      return MSGS.filter(function (m) { return typeof c[m[1]] === "string" && c[m[1]].length > 0; }).map(function (m) {
        return { msgType: "msg", msgId: m[0], uiaId: "sysupdate", params: { payload: { version: c[m[1]] } } };
      });
    }
  }
};
