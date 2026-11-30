// Network management app module: the Wi-Fi screens reached from Settings > Devices with fictitious networks.
// A choice from the GUI is written to state.netmgmt and echoed, so the screen shows it.
//
// Contract ids (names only), read from the stock netmgmt app (its _contextTable, _messageTable and list callbacks):
//   Screens (ctxtId): NetworkOptions, NetworkOptionsOffAP, NetworkOptionsStation, Connect, Disconnect, OtherNetwork,
//   SecurityOptions, Connecting, Aborting, KeyboardInput, WEPKeyboard, InvalidPassword, ConnectionError,
//   ConnectionRequired, DisconnectInfo, MaxNetwork, DeleteNetwork, DeleteConfirmation, Mode2, Mode3,
//   LeaveCarPlay, LeaveConnectedService.
//   state.netmgmt is keyed by msg id; each value is that msg's payload, plus "selected" (the network chosen last), "keyboard" (what the open keyboard is for) and "passwords" (typed, by bssid).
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
// The keyboard. The Other network rows SelectNameSSID and SelectPassword, and the Password row of Connect (SelectPassword { bssid }), open it.
// The stock keyboard screens send nothing from the OK button unless their screen payload is set, so the screen is shown with
// payload { value, isPassword }: KeyboardInput, or WEPKeyboard (hex layout, isPassword on) when the network is WEP (security type 2). The
// field starts with the stored value, if any. OK sends
//   SubmitKeyboardInput { input, type, isValid }     type name | pass | wep; the GUI checks the text itself: a name is always valid, a
//                                                    password has 8 to 63 characters, a WEP key is exactly 10 or 26 hex digits
// and the answer is the text in state: the name and the password of the Other network in HiddenNetworkInfo (echoed), the password of a
// scanned network in state.netmgmt.passwords by bssid; then Back to the screen that opened the keyboard. A text the GUI marked invalid
// opens InvalidPassword, whose OK button is common Global.Yes and returns to the keyboard. An input whose type is not the one the open
// keyboard was shown for, or whose validity does not match the rules above, is rejected. No connection is made: the connect and
// disconnect confirmations and the error and info dialogs stay unreached, and the stored password is used for nothing.
function msg(msgId, payload) {
  return { msgType: "msg", msgId: msgId, uiaId: "netmgmt", params: { payload: payload } };
}
function frames(s, ids) {
  return ids.filter(function (id) { return s.netmgmt[id]; }).map(function (id) { return msg(id, s.netmgmt[id]); });
}
function oneOf() { var a = Array.prototype.slice.call(arguments); return function (v) { return a.indexOf(v) >= 0; }; }
var mode = oneOf(0, 1, 2), security = oneOf(0, 2, 4, 8, 12), toggle = oneOf(0, 1);

// the stock rules of the keyboard check (name | pass | wep)
var RULES = {
  name: function () { return true; },
  pass: function (v) { return /^.{8,63}$/.test(v); },   // the stock rule, so a line break is refused too
  wep: function (v) { return /^([A-F0-9]{10}|[A-F0-9]{26})$/i.test(v); }
};

var NETWORK = ["OffAP", "Station"].map(function (n) { return "NetworkOptions" + n; }).concat("NetworkOptions");
var ctx = {};
NETWORK.forEach(function (c) { ctx[c] = function (s) { return frames(s, ["WifiMode", "WifiStatus", "ScannedNetworksList"]); }; });
ctx.OtherNetwork = function (s) { return frames(s, ["HiddenNetworkInfo"]); };
ctx.DeleteNetwork = function (s) { return frames(s, ["RememberedNetworksList"]); };

function chosen(s) {
  var n = s.netmgmt.selected;
  return n ? { networkName: n.name, bssid: n.bssid } : {};
}

function hidden(s) { return s.netmgmt.HiddenNetworkInfo || {}; }
// open a keyboard for text "type": s.netmgmt.keyboard says what the answer is for
function keyboard(s, type, bssid) {
  var wep = type !== "name" && (bssid ? (s.netmgmt.selected || {}).secType : hidden(s).securityType) === 2;
  s.netmgmt.keyboard = { type: wep ? "wep" : type, bssid: bssid };
  return { go: "netmgmt/" + (wep ? "WEPKeyboard" : "KeyboardInput") };
}
function keyboardPayload(s) {
  var k = s.netmgmt.keyboard;
  if (!k) return null;
  var v = k.type === "name" ? hidden(s).networkName : (k.bssid ? (s.netmgmt.passwords || {})[k.bssid] : hidden(s).password);
  return { value: v || null, isPassword: k.type !== "name" };
}

var events = {
  SelectNameSSID: function (s) { return keyboard(s, "name"); },
  SelectPassword: function (s, p) { return keyboard(s, "pass", p && typeof p.bssid === "string" ? p.bssid : undefined); },
  SubmitKeyboardInput: function (s, p) {
    var k = s.netmgmt.keyboard, valid;
    if (!k || !p || typeof p.input !== "string" || p.type !== k.type || typeof p.isValid !== "boolean") return {};
    valid = RULES[k.type](p.input);
    if (p.isValid !== valid) return {};
    if (!valid) return { go: "netmgmt/InvalidPassword" };
    if (k.type === "name") s.netmgmt.HiddenNetworkInfo = Object.assign({}, hidden(s), { networkName: p.input });
    else if (k.bssid) (s.netmgmt.passwords = s.netmgmt.passwords || {})[k.bssid] = p.input;
    else s.netmgmt.HiddenNetworkInfo = Object.assign({}, hidden(s), { password: p.input });
    delete s.netmgmt.keyboard;
    return { frames: frames(s, ["HiddenNetworkInfo"]), go: "back" };
  },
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
    KeyboardInput: keyboardPayload,
    WEPKeyboard: keyboardPayload,
    SecurityOptions: function (s) { return { currentSecurityType: (s.netmgmt.HiddenNetworkInfo || {}).securityType || 0 }; }
  }
};
