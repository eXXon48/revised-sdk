// Network management app module: the Wi-Fi screens reached from Settings > Devices with fictitious networks.
// A choice from the GUI is written to state.netmgmt and echoed, so the screen shows it.
//
// Contract ids (names only), read from the stock netmgmt app (its _contextTable, _messageTable and list callbacks):
//   Screens (ctxtId): NetworkOptions, NetworkOptionsOffAP, NetworkOptionsStation, Connect, Disconnect, OtherNetwork,
//   SecurityOptions, Connecting, Aborting, KeyboardInput, WEPKeyboard, InvalidPassword, ConnectionError,
//   ConnectionRequired, DisconnectInfo, MaxNetwork, DeleteNetwork, DeleteConfirmation, Mode2, Mode3,
//   LeaveCarPlay, LeaveConnectedService.
//   state.netmgmt is keyed by msg id; each value is that msg's payload, plus "selected" (the network chosen last), "keyboard" (what the open keyboard is for), "passwords" (typed, by bssid), "keys" (what each invented network accepts, by bssid), "attempt" (the connect last tried) and "error" (its ConnectionError reasonId).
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
// Dialog buttons: both buttons of DeleteConfirmation close the dialog. Cancel is common Global.Cancel and changes nothing;
// Delete is SelectDelete and removes the network (see Remembered networks below).
// The keyboard. The Other network rows SelectNameSSID and SelectPassword, and the Password row of Connect (SelectPassword { bssid }), open it.
// The stock keyboard screens send nothing from the OK button unless their screen payload is set, so the screen is shown with
// payload { value, isPassword }: KeyboardInput, or WEPKeyboard (hex layout, isPassword on) when the network is WEP (security type 2). The
// field starts with the stored value, if any. OK sends
//   SubmitKeyboardInput { input, type, isValid }     type name | pass | wep; the GUI checks the text itself: a name is always valid, a
//                                                    password has 8 to 63 characters, a WEP key is exactly 10 or 26 hex digits
// and the answer is the text in state: the name and the password of the Other network in HiddenNetworkInfo (echoed), the password of a
// scanned network in state.netmgmt.passwords by bssid; then Back to the screen that opened the keyboard. A text the GUI marked invalid
// opens InvalidPassword, whose OK button is common Global.Yes and returns to the keyboard. An input whose type is not the one the open
// keyboard was shown for, or whose validity does not match the rules above, is rejected.
//
// Connect and disconnect. Rows of the stock screens, and what the simulator does with them (the stock GUI names no outcome):
//   Connect screen   SelectVisibleNetworkConnect { bssid }   the row "Connect to <network>". The stock row is disabled until the NewNetworkPassword
//                    msg { password } says there is one, so the screen gets that msg after it is up: the stored password, or a placeholder for a
//                    network that needs none (open, or remembered with its key kept), and an empty text otherwise (the row stays disabled).
//   Other network    SelectConnect                           connects the network named in HiddenNetworkInfo, if the scan has it.
//   Disconnect       SelectDisconnect                        disconnects the network the screen shows.
//   Error dialog     RetryConnection (Retry); Cancel is common Global.Cancel, routes.json. ConnectionRequired: ConnectionSetup opens the network
//                    options screen of the current mode in its place; Cancel is Global.Cancel.
// A connect and a disconnect finish inside the event. The simulator shows no Connecting or Aborting screen: they have no button and stock
// closes them on a timer, which the simulator does not have. A connect goes back to the options screen, whose lists then show the result.
// A disconnect puts the DisconnectInfo dialog up in place of the Disconnect screen (text only, no button). Stock closes it by itself after
// a short time; the simulator has no timer, so it waits for Back (Global.GoBack), which lands on the options screen. The disconnect itself
// is already done when the dialog is shown.
//   Success   connectionState is 1 for the network and 0 for every other one in both lists; WifiStatus follows (connectedState 3 and the
//             network's signal, or 0 and 0 after a disconnect). The password is kept in state.netmgmt.passwords.
//   Failure   ConnectionError replaces the screen (Retry runs the attempt again; Cancel and Back leave it) with state.netmgmt.error as its
//             reasonId: 3 when the network refuses the key, 1 when the scan does not have a network of that name. A network accepts a key
//             when it is open, remembered, or the key matches state.netmgmt.keys[bssid] (a network without an entry accepts any key).
// Remembered networks: DeleteConfirmation's OK (SelectDelete) removes the chosen network from RememberedNetworksList. A deleted connected
// network is disconnected in both lists and in WifiStatus. Back at the delete list when it still has entries, else at the options screen.
// Not emulated: MaxNetwork (a connect does not add to the remembered list), Mode2, LeaveCarPlay, LeaveConnectedService, InvalidPassword for a
// refused key (it is the keyboard's own check).
var settings = require("../settings"), frames = settings.framesOf("netmgmt"), oneOf = settings.oneOf;
var mode = oneOf([0, 1, 2]), security = oneOf([0, 2, 4, 8, 12]), toggle = oneOf([0, 1]);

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
ctx.Connect = function (s) {
  var n = s.netmgmt.selected, typed = n && (s.netmgmt.passwords || {})[n.bssid];
  return n ? [settings.msg("netmgmt", "NewNetworkPassword", { password: typed || (n.secType === 0 || remembered(s, n.bssid) ? NO_KEY : "") })] : [];
};

// a placeholder for NewNetworkPassword: any text enables the row, and the screen never shows it
var NO_KEY = "-";
var LISTS = ["ScannedNetworksList", "RememberedNetworksList"];

function scanned(s) { return ((s.netmgmt.ScannedNetworksList || {}).list) || []; }
function remembered(s, bssid) { return (((s.netmgmt.RememberedNetworksList || {}).list) || []).some(function (n) { return n.bssid === bssid; }); }
function accepts(s, net, typed) {
  var key = (s.netmgmt.keys || {})[net.bssid];
  return net.securityType === 0 || remembered(s, net.bssid) || (typeof typed === "string" && typed.length > 0 && (key === undefined || key === typed));
}
// bssid of the connected network, or null for none: both lists and the status icon follow
function setConnected(s, net) {
  LISTS.forEach(function (id) {
    var l = s.netmgmt[id];
    if (l) s.netmgmt[id] = Object.assign({}, l, { list: l.list.map(function (n) { return Object.assign({}, n, { connectionState: net && n.bssid === net.bssid ? 1 : 0 }); }) });
  });
  s.netmgmt.WifiStatus = Object.assign({}, s.netmgmt.WifiStatus, { connectedState: net ? 3 : 0, signalStrength: net ? net.signalStrength : 0 });
}
// the connect attempt state.netmgmt.attempt names: { kind: "visible", bssid } or { kind: "other" }
function attempt(s) {
  var a = s.netmgmt.attempt, net, typed, h = hidden(s);
  net = scanned(s).filter(function (n) { return a.kind === "visible" ? n.bssid === a.bssid : !!h.networkName && n.name === h.networkName; })[0];
  typed = a.kind === "visible" ? (s.netmgmt.passwords || {})[a.bssid] : h.password;
  if (!net || !accepts(s, net, typed)) {
    s.netmgmt.error = net ? 3 : 1;
    return { go: "netmgmt/ConnectionError", replace: true };
  }
  setConnected(s, net);
  return { frames: frames(s, ["WifiStatus"]), go: "back" };
}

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
  SelectVisibleNetworkConnect: function (s, p, top) {
    var net = top === "netmgmt/Connect" && p && typeof p.bssid === "string" && scanned(s).filter(function (n) { return n.bssid === p.bssid; })[0];
    if (!net) return {};
    s.netmgmt.attempt = { kind: "visible", bssid: net.bssid };
    return attempt(s);
  },
  SelectConnect: function (s, p, top) {
    if (top !== "netmgmt/OtherNetwork") return {};
    s.netmgmt.attempt = { kind: "other" };
    return attempt(s);
  },
  RetryConnection: function (s, p, top) { return top === "netmgmt/ConnectionError" && s.netmgmt.attempt ? attempt(s) : {}; },
  ConnectionSetup: function (s, p, top) {
    return top === "netmgmt/ConnectionRequired" ? { go: "netmgmt/" + ((s.netmgmt.WifiMode || {}).mode === 1 ? "NetworkOptionsStation" : "NetworkOptionsOffAP"), replace: true } : {};
  },
  // OK of DeleteConfirmation: the chosen network leaves the remembered list. Deleting the connected one disconnects it. The event goes back
  // to the delete list, or to the options screen when that list is now empty.
  SelectDelete: function (s, p, top) {
    var sel = s.netmgmt.selected, rl = s.netmgmt.RememberedNetworksList, gone, out;
    if (top !== "netmgmt/DeleteConfirmation" || !sel || !rl) return {};
    gone = rl.list.filter(function (n) { return sel.id !== undefined ? n.id === sel.id : n.name === sel.name; })[0];
    if (!gone) return { go: "back" };
    s.netmgmt.RememberedNetworksList = Object.assign({}, rl, { list: rl.list.filter(function (n) { return n !== gone; }), size: rl.list.length - 1 });
    s.netmgmt.selected = null;
    out = [];
    if (gone.connectionState === 1) { setConnected(s, null); out = frames(s, ["WifiStatus"]); }
    if (s.netmgmt.RememberedNetworksList.list.length) return { frames: out, go: "back" };
    var target = "netmgmt/" + ((s.netmgmt.WifiMode || {}).mode === 1 ? "NetworkOptionsStation" : "NetworkOptionsOffAP");
    return { frames: out, go: target, unwind: target };
  },
  SelectDisconnect: function (s, p, top) {
    if (top !== "netmgmt/Disconnect") return {};
    setConnected(s, null);
    return { frames: frames(s, ["WifiStatus"]), go: "netmgmt/DisconnectInfo", replace: true };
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
    ConnectionError: function (s) { return { reasonId: s.netmgmt.error }; },
    KeyboardInput: keyboardPayload,
    WEPKeyboard: keyboardPayload,
    SecurityOptions: function (s) { return { currentSecurityType: (s.netmgmt.HiddenNetworkInfo || {}).securityType || 0 }; }
  }
};
