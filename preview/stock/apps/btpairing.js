// Bluetooth pairing app module: the device list with its on/off switch, the settings list, the connection type of a paired device, and the
// removal of devices.
//
// Contract ids (names only), read from the stock btpairing app:
//   btpairing  BTStatusAndList        payload.pairedDeviceList { status (1 = on), listItem: [{ itemLabel, status (1 = connected),
//                                     connect_disconnect_Success, isDeviceConnectedToCarPlay }] }       once per GUI page (connect), and after every change
//   btpairing  BatteryStatus          payload { currValue, PhoneBatteryStatusAvailable }                  status bar battery; once per GUI page
//   btpairing  SignalStrengthStatus   payload { signalStrengthValue }                                     status bar signal, 0 to 5; negative hides it
//   btpairing  DeviceInfo             payload.DeviceInfoMsg { deviceName, deviceAddr }                    head unit name and address; once per GUI page (connect)
//   btpairing  Connect                payload { code }                                                    the passkey, sent on entering Discoverable
//   btpairing  DeviceName             payload { deviceName }                                              the device a row selected; titles ConnectionType
//   btpairing  CurrentDisplayedDevice payload { CurrentDeviceId }                                         the list position of that device, sent only for a position above 0. The
//                                                                                                         stock handler tests the id for truth, so a 0 is dropped and the page keeps
//                                                                                                         the id it cached before (0 on a fresh page). The simulator therefore never
//                                                                                                         sends 0 and files the ConnectionType msgs under the id the page holds
//   btpairing  ConnectionType         payload.audiophoneconnect { connectionDeviceId, connected, phoneSupported, audioSupported }   what ConnectionType builds its rows from
//   btpairing  ConnectedProfile       payload.audiophone { connectionDeviceId, audio, phone }             which radio row is on (both = row 1, phone = row 2, audio = row 3)
//   screens  BTConnectionManager, BluetoothSettings, Discoverable, ConnectionType, DeleteWhichDevice, BluetoothInformation, ChangePairCode
//   events   ToggleBluetoothOn, ToggleBluetoothOff                                                        the switch on the device list
//   events   SelectBluetoothSettings, AddNewDevice                                                        open BluetoothSettings and Discoverable (routes.json)
//   events   SelectBluetoothInfo, ChangePairCode, RemoveDevice   BluetoothSettings rows: open BluetoothInformation, ChangePairCode (a dial pad) and
//                                                                DeleteWhichDevice (routes.json). The stock app names no screen; the simulator opens the screen of that name.
//   events   SelectDevice          payload { deviceName }   a device row. On BTConnectionManager it opens ConnectionType; on DeleteWhichDevice it removes that device.
//   events   SelectPhoneAndAudio, SelectPhoneOnly, SelectAudioOnly, SelectDisconnect   rows of ConnectionType
//   events   RemovePairedDevice    payload { deviceName }   row of ConnectionType
//   events   SelectAllDevices      the "remove all" row of DeleteWhichDevice
//   events   ChangePairCodeYes     payload { input }        OK of the dial pad
// state.btpairing: enabled, passkey, deviceName, deviceAddr, devices (name, battery, signal, connection), current (the device ConnectionType shows), held (the id the page caches, see CurrentDisplayedDevice).
// device.connection is what the device is connected with: 0 not connected, 1 phone only, 2 audio only, 3 phone and audio. It is also the value of
// connect_disconnect_Success in the list, and status is 1 for every connected device. The connected phone (a device with bit 1) is the one the battery and
// signal levels belong to, and the one phonelink.js reports to the phone, contacts and favorites apps.
//
// The stock GUI names no outcome for the pairing, connection and removal controls. The simulator's picks, all finished inside the event (there are no
// timers, so the stock wait dialogs ConnectingDevice, DisconnectingDevice, DeleteDevice and their result dialogs are not shown):
//   - The three connection rows write the device's connection (phone and audio 3, phone only 1, audio only 2) and stay on ConnectionType, which then shows
//     the new radio row and an enabled Disconnect row. One phone is connected at a time: connecting a device disconnects the others.
//   - SelectDisconnect writes connection 0 and stays on ConnectionType, whose Disconnect row is then disabled.
//   - RemovePairedDevice removes that device and returns to the device list. The device row of DeleteWhichDevice removes that device and stays on the list.
//     SelectAllDevices removes every device and returns to the device list. There is no confirmation step: ConfirmDelete answers with Global.Yes and
//     Global.No, which other screens share, so the removal happens when the row is pressed.
//   - After every change the list, the battery and signal levels and the phone link are sent again, so the open screens follow.
//   - ChangePairCodeYes with a typed code of 4 to 6 digits makes it the passkey Discoverable shows; with anything else the passkey stays. Both leave the dial pad.
//   - AddNewDevice opens Discoverable with the passkey. Pairing never completes: Cancel is the only way out.
//
// Dialog buttons: Cancel of Discoverable and Cancel of the ChangePairCode dial pad (common Global.Cancel, routes.json) and the OK
// of BluetoothInformation (common Global.Yes) close the screen and nothing else.
// Turning Bluetooth off only changes the status; the stock list then hides the paired devices and disables Add New Device, and the phone link reports
// no phone. The battery and signal values of the stock screens stay as they were.
//
// Variants. The list shows connected devices with their profile (3, 1 and 2); the CarPlay and Android Auto states are not shown. Not emulated: the
// pairing, confirm, success, failure, connecting, disconnecting, delete-complete and max-device dialogs, and the old-entry replacement.
var link = require("../phonelink");

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "btpairing", params: { payload: payload } }; }

function list(s) {
  var b = s.btpairing;
  return msg("BTStatusAndList", { pairedDeviceList: { status: b.enabled ? 1 : 0, listItem: b.devices.map(function (d) {
    var c = d.connection | 0;
    return { itemLabel: d.name, status: c ? 1 : 0, connect_disconnect_Success: c, isDeviceConnectedToCarPlay: false };
  }) } });
}

// the status bar levels belong to the connected phone
function levels(s) {
  var d = link.phone(s);
  return [msg("BatteryStatus", d ? { currValue: d.battery, PhoneBatteryStatusAvailable: true } : { currValue: -1, PhoneBatteryStatusAvailable: false }),
    msg("SignalStrengthStatus", { signalStrengthValue: d ? d.signal : -1 })];
}

// the id the page holds for the device ConnectionType shows: the last position above 0 that was sent, 0 on a fresh page
function held(s) { return s.btpairing.held | 0; }

// what ConnectionType builds its rows from, for the device at list position i, filed under the id the page reads it by
function detail(s, i, id) {
  var c = s.btpairing.devices[i].connection | 0;
  if (id === undefined) id = i;
  return [msg("ConnectionType", { audiophoneconnect: { connectionDeviceId: id, connected: c > 0, phoneSupported: true, audioSupported: true } }),
    msg("ConnectedProfile", { audiophone: { connectionDeviceId: id, audio: (c & 2) > 0, phone: (c & 1) > 0 } })];
}

// everything a change of the devices has to tell the open page
function changed(s) {
  var out = [list(s)].concat(levels(s));
  s.btpairing.devices.forEach(function (d, i) { out = out.concat(detail(s, i)); });
  var c = indexOf(s, s.btpairing.current);   // the open device last, so the id the page holds shows it
  if (c >= 0 && held(s) !== c) out = out.concat(detail(s, c, held(s)));
  return out.concat(link.all(s));
}

function indexOf(s, name) {
  var i, d = s.btpairing.devices;
  if (typeof name !== "string" || !name) return -1;
  for (i = 0; i < d.length; i++) if (d[i].name === name) return i;
  return -1;
}

function toggle(on) {
  return function (s) {
    s.btpairing.enabled = on;
    return { frames: [list(s)].concat(levels(s), link.all(s)) };
  };
}

// a connection row: the device ConnectionType shows is connected with that profile set, and no other device stays connected
function connect(value) {
  return function (s, p, top) {
    var i = indexOf(s, s.btpairing.current);
    if (top !== "btpairing/ConnectionType" || i < 0) return {};
    s.btpairing.devices.forEach(function (d, j) { if (j !== i) d.connection = 0; });
    s.btpairing.devices[i].connection = value;
    return { frames: changed(s) };
  };
}

function remove(s, name) { s.btpairing.devices = s.btpairing.devices.filter(function (d) { return d.name !== name; }); }

module.exports = {
  ctx: {
    Discoverable: function (s) { return [msg("Connect", { code: s.btpairing.passkey })]; },
    // the rows come from the list msg once the screen is up
    DeleteWhichDevice: function (s) { return [list(s)]; }
  },
  events: {
    ToggleBluetoothOn: toggle(true),
    ToggleBluetoothOff: toggle(false),
    SelectDevice: function (s, p, top) {
      var name = p && p.deviceName, i = indexOf(s, name);
      if (i < 0) return {};
      if (top === "btpairing/DeleteWhichDevice") {
        remove(s, name);
        return { frames: changed(s) };
      }
      if (top !== "btpairing/BTConnectionManager") return {};
      s.btpairing.current = name;
      var shown = [msg("DeviceName", { deviceName: name })];
      if (i > 0) { s.btpairing.held = i; shown.push(msg("CurrentDisplayedDevice", { CurrentDeviceId: i })); }
      return { frames: shown.concat(detail(s, i, held(s))), go: "btpairing/ConnectionType" };
    },
    SelectPhoneAndAudio: connect(3),
    SelectPhoneOnly: connect(1),
    SelectAudioOnly: connect(2),
    SelectDisconnect: function (s, p, top) {
      var i = indexOf(s, s.btpairing.current);
      if (top !== "btpairing/ConnectionType" || i < 0 || !s.btpairing.devices[i].connection) return {};
      s.btpairing.devices[i].connection = 0;
      return { frames: changed(s) };
    },
    RemovePairedDevice: function (s, p, top) {
      var name = p && p.deviceName;
      if (top !== "btpairing/ConnectionType" || indexOf(s, name) < 0) return {};
      remove(s, name);
      return { frames: changed(s), go: "btpairing/BTConnectionManager", unwind: "btpairing/BTConnectionManager" };
    },
    SelectAllDevices: function (s, p, top) {
      if (top !== "btpairing/DeleteWhichDevice" || !s.btpairing.devices.length) return {};
      s.btpairing.devices = [];
      return { frames: changed(s), go: "btpairing/BTConnectionManager", unwind: "btpairing/BTConnectionManager" };
    },
    ChangePairCodeYes: function (s, p, top) {
      if (top !== "btpairing/ChangePairCode") return {};
      if (p && typeof p.input === "string" && /^[0-9]{4,6}$/.test(p.input)) s.btpairing.passkey = p.input;
      return { go: "back" };
    }
  },
  after: {
    connect: function (s) {
      s.btpairing.held = 0;   // a new page caches 0
      return [list(s)].concat(levels(s), [msg("DeviceInfo", { DeviceInfoMsg: { deviceName: s.btpairing.deviceName, deviceAddr: s.btpairing.deviceAddr } })]);
    }
  }
};
