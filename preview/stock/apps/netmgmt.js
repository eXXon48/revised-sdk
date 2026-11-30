// Network management app module: the Wi-Fi screens reached from Settings > Devices with fictitious networks.
// A choice from the GUI is written to state.netmgmt and echoed, so the screen shows it.
//
// Contract ids (names only), read from the stock netmgmt app (its _contextTable, _messageTable and list callbacks):
//   Screens (ctxtId): NetworkOptions, NetworkOptionsOffAP, NetworkOptionsStation, Connect, Disconnect, OtherNetwork,
//   SecurityOptions, Connecting, Aborting, KeyboardInput, WEPKeyboard, InvalidPassword, ConnectionError,
//   ConnectionRequired, DisconnectInfo, MaxNetwork, DeleteNetwork, DeleteConfirmation, Mode2, Mode3,
//   LeaveCarPlay, LeaveConnectedService.
//   state.netmgmt is keyed by msg id; each value is that msg's payload, plus "selected" (the network chosen last).
//   state msg (payload fields)
//   WifiMode (mode)                                  0 off | 1 client | 2 access point
//   WifiStatus (onOffState, connectedState, transmissionState, signalStrength)   status bar icon only
//   ScannedNetworksList, RememberedNetworksList (size, list of { name, connectionState, signalStrength,
//     securityType, bssid, id, stateFlags })         connectionState 1 = connected; securityType 0 none,
//                                                    2 WEP, 4 WPA, 8 WPA2, 12 WPA/WPA2; signalStrength 0 .. 100
//   HiddenNetworkInfo (networkName, password, securityType)
//   GUI event (payload field)                        effect
//   SetWifiConnection (offOn 0 | 1)                  WifiMode and WifiStatus
//   SelectWifiMode (wifiMode 0 | 1 | 2)              WifiMode; the screen follows the mode
//   SelectNetwork (wifiNetwork { ssid, bssid, netId, connState, secType, stateFlags })   Connect or Disconnect screen
//   SelectRememberedNetwork (netId, name)            DeleteConfirmation screen
//   SelectSecurityType (securityType)                HiddenNetworkInfo
//   Screens that read their screen payload: Connect, Disconnect, DeleteConfirmation (networkName, bssid),
//   SecurityOptions (currentSecurityType).
// The lists are sent after the screen is up: the app clears its caches when a network screen becomes ready.
// Dialog buttons (ruling R29): both buttons of DeleteConfirmation close the dialog and nothing else. Cancel is common Global.Cancel and Delete
// is SelectDelete (routes.json), so the remembered network stays in the list and the state does not change.
// The Other network rows SelectNameSSID and SelectPassword open KeyboardInput (routes.json). Not emulated: the keyboard OK button
// (SubmitKeyboardInput), the connect and disconnect confirmations, and the error and info dialogs, which no control opens.

function msg(msgId, payload) {
  return { msgType: "msg", msgId: msgId, uiaId: "netmgmt", params: { payload: payload } };
}
function frames(s, ids) {
  return ids.filter(function (id) { return s.netmgmt[id]; }).map(function (id) { return msg(id, s.netmgmt[id]); });
}
function oneOf() { var a = Array.prototype.slice.call(arguments); return function (v) { return a.indexOf(v) >= 0; }; }
var mode = oneOf(0, 1, 2), security = oneOf(0, 2, 4, 8, 12), toggle = oneOf(0, 1);

var NETWORK = ["OffAP", "Station"].map(function (n) { return "NetworkOptions" + n; }).concat("NetworkOptions");
var ctx = {};
NETWORK.forEach(function (c) { ctx[c] = function (s) { return frames(s, ["WifiMode", "WifiStatus", "ScannedNetworksList"]); }; });
ctx.OtherNetwork = function (s) { return frames(s, ["HiddenNetworkInfo"]); };
ctx.DeleteNetwork = function (s) { return frames(s, ["RememberedNetworksList"]); };

function chosen(s) {
  var n = s.netmgmt.selected;
  return n ? { networkName: n.name, bssid: n.bssid } : {};
}

var events = {
  SetWifiConnection: function (s, p) {
    if (!p || typeof p !== "object" || !toggle(p.offOn)) return {};
    s.netmgmt.WifiMode = { mode: p.offOn };
    s.netmgmt.WifiStatus = Object.assign({}, s.netmgmt.WifiStatus, { onOffState: p.offOn });
    return { frames: frames(s, ["WifiMode", "WifiStatus"]) };
  },
  SelectWifiMode: function (s, p) {
    if (!p || typeof p !== "object" || !mode(p.wifiMode)) return {};
    s.netmgmt.WifiMode = { mode: p.wifiMode };
    s.netmgmt.WifiStatus = Object.assign({}, s.netmgmt.WifiStatus, { onOffState: p.wifiMode ? 1 : 0 });
    return { frames: frames(s, ["WifiMode", "WifiStatus"]) };
  },
  SelectNetwork: function (s, p) {
    var n = p && typeof p === "object" && p.wifiNetwork;
    if (!n || typeof n !== "object" || typeof n.ssid !== "string" || !n.ssid) return {};
    s.netmgmt.selected = { name: n.ssid, bssid: n.bssid, id: n.netId, secType: n.secType };
    return { go: "netmgmt/" + (n.connState === 1 ? "Disconnect" : "Connect") };
  },
  SelectRememberedNetwork: function (s, p) {
    if (!p || typeof p !== "object" || typeof p.name !== "string" || !p.name) return {};
    s.netmgmt.selected = { name: p.name, id: p.netId };
    return { go: "netmgmt/DeleteConfirmation" };
  },
  SelectSecurityType: function (s, p) {
    if (!p || typeof p !== "object" || !security(p.securityType)) return {};
    s.netmgmt.HiddenNetworkInfo = Object.assign({}, s.netmgmt.HiddenNetworkInfo, { securityType: p.securityType });
    return { frames: frames(s, ["HiddenNetworkInfo"]) };
  }
};

module.exports = {
  ctx: ctx,
  events: events,
  payload: {
    Connect: chosen,
    Disconnect: chosen,
    DeleteConfirmation: chosen,
    SecurityOptions: function (s) { return { currentSecurityType: (s.netmgmt.HiddenNetworkInfo || {}).securityType || 0 }; }
  }
};
