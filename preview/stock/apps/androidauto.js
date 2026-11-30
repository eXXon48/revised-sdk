// Android Auto app module: the first-use consent screen. The projection surface is native and is not rendered; the preview paints a labelled "Projection" placeholder for AndroidAutoUI (preview/stub/preview/surfaces.js).
//
// Contract ids (names only), read from the stock androidauto app (its _contextTable and _messageTable):
//   androidauto  DeviceName   payload { deviceName }    the phone named in the consent text; cached once per page, so it goes in after.connect
//   screens      NoteOnUseData
// Entry: system SelectAndroidAuto (Applications list), in routes.json. state.androidauto.deviceName.
//
// Variants. The one entry event opens either AndroidAutoUI or NoteOnUseData; NoteOnUseData is shown. AndroidAutoUI is
// the transparent native projection surface: it has no controls and no not-connected state of its own, so it shows only that
// placeholder, and is reachable only with `preview ctx`. The other dialogs (NoteOnUseAudio, ErrorCondition_DNR, ErrorCondition_DSU, ErrorCondition_NVSSU,
// TerminateCPAndLaunchAA, TerminateCPForLaunchAA) are not reached.
// Dialog buttons (ruling R29): both buttons of NoteOnUseData, Disagree (ChangeDialogNoteOnUseAudio) and Agree (SelectAndroidAuto), close the
// dialog and nothing else (routes.json). Agreeing starts no projection and stores no consent, so the state never changes.

module.exports = {
  after: {
    connect: function (s) {
      var n = s.androidauto && s.androidauto.deviceName;
      if (typeof n !== "string" || !n) return [];
      return [{ msgType: "msg", msgId: "DeviceName", uiaId: "androidauto", params: { payload: { deviceName: n } } }];
    }
  }
};
