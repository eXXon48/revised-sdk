// Bluetooth pairing app module: the device list with its on/off switch, the settings list, and the first pairing screen.
//
// Contract ids (names only), read from the stock btpairing app:
//   btpairing  BTStatusAndList        payload.pairedDeviceList { status (1 = on), listItem: [{ itemLabel, status (1 = connected),
//                                     connect_disconnect_Success, isDeviceConnectedToCarPlay }] }       once per GUI page (connect)
//   btpairing  BatteryStatus          payload { currValue, PhoneBatteryStatusAvailable }                  status bar battery; once per GUI page
//   btpairing  SignalStrengthStatus   payload { signalStrengthValue }                                     status bar signal, 0 to 5; negative hides it
//   btpairing  DeviceInfo             payload.DeviceInfoMsg { deviceName, deviceAddr }                    head unit name and address; once per GUI page (connect)
//   btpairing  Connect                payload { code }                                                    the passkey, sent on entering Discoverable
//   screens  BTConnectionManager, BluetoothSettings, Discoverable
//   events   ToggleBluetoothOn, ToggleBluetoothOff                                                        the switch on the device list
//   events   SelectBluetoothSettings, AddNewDevice                                                        open BluetoothSettings and Discoverable (routes.json)
// state.btpairing: enabled, passkey, deviceName, deviceAddr, devices (name, battery, signal). Only the first device is the connected phone.
//
// Dialog button (ruling R29): Cancel of Discoverable (common Global.Cancel, routes.json) closes the dialog and nothing else.
// Deep flows stop at their first screen. Pairing ends at Discoverable, which is sent a made-up passkey and never completes.
// These controls are inert: SelectDevice (the paired device row and its connection type screen), SelectPhoneAndAudio, SelectPhoneOnly,
// SelectAudioOnly, SelectDisconnect, RemoveDevice, SelectAllDevices, ChangePairCode, ChangePairCodeYes, SelectBluetoothInfo, and the
// confirm, success, failure, connecting and delete screens. Turning Bluetooth off only changes the status; the stock list then
// hides the paired device and disables Add New Device, while the battery and signal values stay as they were.
//
// Variants. The list shows one connected phone (connect_disconnect_Success 3: phone and audio). The phone-only and audio-only
// states (1 and 2) and the CarPlay and Android Auto states are not shown.

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "btpairing", params: { payload: payload } }; }

function list(s) {
  var b = s.btpairing;
  return msg("BTStatusAndList", { pairedDeviceList: { status: b.enabled ? 1 : 0, listItem: b.devices.map(function (d) {
    return { itemLabel: d.name, status: 1, connect_disconnect_Success: 3, isDeviceConnectedToCarPlay: false };
  }) } });
}

function toggle(on) {
  return function (s) {
    s.btpairing.enabled = on;
    return { frames: [list(s)] };
  };
}

module.exports = {
  ctx: {
    Discoverable: function (s) { return [msg("Connect", { code: s.btpairing.passkey })]; }
  },
  events: {
    ToggleBluetoothOn: toggle(true),
    ToggleBluetoothOff: toggle(false)
  },
  after: {
    connect: function (s) {
      var d = s.btpairing.devices[0];
      return [
        list(s),
        msg("BatteryStatus", d ? { currValue: d.battery, PhoneBatteryStatusAvailable: true } : { currValue: -1, PhoneBatteryStatusAvailable: false }),
        msg("SignalStrengthStatus", { signalStrengthValue: d ? d.signal : -1 }),
        msg("DeviceInfo", { DeviceInfoMsg: { deviceName: s.btpairing.deviceName, deviceAddr: s.btpairing.deviceAddr } })
      ];
    }
  }
};
