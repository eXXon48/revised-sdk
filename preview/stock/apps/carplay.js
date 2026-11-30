// CarPlay app module: the device list and the per-device screen, with no phone projecting. The projection surface is native
// and is not rendered (the preview paints a labelled "Projection" placeholder for CarPlayUI, preview/stub/preview/surfaces.js); the stock not-connected state is the device list with its "show" row disabled.
//
// Contract ids (names only), read from the stock carplay app (its _contextTable, _messageTable and list callbacks):
//   carplay  SendDeviceListInfo      payload { devicelistInfo { CarplayDeviceList: [{ clientId, friendlyName, connectMode,
//                                    serialId, btMacAddress, isPaired }] }, devicelistsize }       connectMode 1 on | 2 off
//   carplay  SendNoneDeviceListInfo  no fields; the empty list
//   carplay  SendCPSessionState      payload { btMacAddress, serialId, friendlyName, state }       state true = a session is running
//   carplay  SendUSBConnectState     payload { serialId, state, friendlyName }                     state true = a phone is on the cable
//   carplay  SendSpeedThreshold      payload { isExceed }                                          true disables adding and deleting
//   screens  DeviceList, Device, ConfirmRemove
//   events   SelectCPDevice          device row of DeviceList, no payload; opens Device (routes.json)
//   events   SelectONtoOFF, SelectOFFtoON   payload { serialId, btMacAddress }   Device enable switch
//   events   DeleteThisDevice        payload { serialId, btMacAddress }          opens ConfirmRemove
// Entry: system SelectCarPlay (Applications list) and SelectCarPlayWifi (Entertainment list), both in routes.json, and syssettings
// SelectAppleCarPlay (the wireless CarPlay row of Settings > Devices). The stock app names no screen for the last one; the simulator opens
// DeviceList, the same screen the other two reach.
// state.carplay: devices (the CarplayDeviceList rows), session, usb, speedExceeded.
//
// Cache. The stock app fills its device, session, usb and speed caches once per page and never clears them (only
// SendNoneDeviceListInfo empties the list), so the msgs go in after.connect. Device reads its row from the click on DeviceList.
// R3: the DeviceList template (carplayList2) loads from its parent screen, state.system.parents.carplay (Applications).
//
// Variants. One entry event opens either CarPlayUI (a session is running) or DeviceList; DeviceList is shown. CarPlayUI is
// the native projection surface; no control opens it, only `preview ctx` does. Connect modes 3 and 4 are not used.
// Dialog buttons (ruling R29): both buttons of ConfirmRemove close the dialog and nothing else. Cancel is carplay CancelDialog and OK is
// common Global.Yes (routes.json), so the device is never removed and the state does not change.
// Inert (deep flows, ruling R15): SelectActiveDevice (disabled without a session), AddNewDevice, PrecheckSelectDevice (Connect), and every
// other dialog (NoteOnUseData, StartUSBCP, ConnectingDevice, ErrorCondition, the Wi-Fi and Bluetooth notices, the terminate dialogs).
// No control opens these screens: only ConfirmRemove is reached.

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "carplay", params: { payload: payload } }; }
function str(v) { return typeof v === "string" && v.length > 0; }
// a field the GUI may send empty or leave out
function opt(v) { return v === undefined || v === null || typeof v === "string"; }

function list(s) {
  var d = s.carplay.devices;
  if (!Array.isArray(d) || !d.length) return msg("SendNoneDeviceListInfo", {});
  return msg("SendDeviceListInfo", { devicelistInfo: { CarplayDeviceList: d }, devicelistsize: d.length });
}

// the device a Device event names: a non-empty serialId or btMacAddress equal to the row's (the stock list matches on either); the other may be empty or absent
function device(s, p) {
  if (!p || typeof p !== "object" || !opt(p.serialId) || !opt(p.btMacAddress) || !s.carplay || !Array.isArray(s.carplay.devices)) return null;
  var hit = s.carplay.devices.filter(function (d) {
    return (str(p.serialId) && p.serialId === d.serialId) || (str(p.btMacAddress) && p.btMacAddress === d.btMacAddress);
  });
  return hit.length === 1 ? hit[0] : null;
}

function enable(mode) {
  return function (s, p) {
    var d = device(s, p);
    if (!d) return {};
    d.connectMode = mode;
    return { frames: [list(s)] };
  };
}

module.exports = {
  events: {
    SelectONtoOFF: enable(2),
    SelectOFFtoON: enable(1),
    DeleteThisDevice: function (s, p) { return device(s, p) ? { go: "carplay/ConfirmRemove" } : {}; }
  },
  after: {
    connect: function (s) {
      var c = s.carplay, out = [list(s)];
      out.push(msg("SendCPSessionState", c.session), msg("SendUSBConnectState", c.usb), msg("SendSpeedThreshold", { isExceed: c.speedExceeded }));
      return out;
    }
  }
};
