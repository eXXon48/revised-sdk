// The phone link: whether a phone is connected over Bluetooth, and the status msgs the phone, contacts and favorites apps read to
// tell. state.btpairing decides it in one place: Bluetooth is on and a paired device is connected with its phone profile
// (device.connection bit 1). Without a phone link the phone tab is disabled and the contact and call lists are greyed out.
// This file is not an app module: it sits beside apps/ so that the loader does not read it as one.
var settings = require("./settings");

// the connected phone, or null
function phone(s) {
  var b = s.btpairing;
  if (!b || !b.enabled || !Array.isArray(b.devices)) return null;
  return b.devices.filter(function (d) { return (d.connection | 0) & 1; })[0] || null;
}

// favorites: the communication tab is enabled by "Connected"
function favorites(s) {
  return [settings.msg("favorites", "PhoneStatus", { phoneStatus: phone(s) ? "Connected" : "Disconnected", phoneDeviceID: s.phone.deviceId })];
}

// phone: the lists need the connected status; the default of the lists is greyed out
function dialer(s) {
  var on = !!phone(s);
  return [settings.msg("phone", "PbConnectStatus", { connStatus: on ? "connected" : "noDevice", deviceId: s.phone.deviceId }),
    settings.msg("phone", "DbGreyOut", { ContactsDb: !on, CallHistoryDb: !on })];
}

// contacts: without it the list shows one item
function contacts(s) {
  return [settings.msg("contacts", "PhoneConnectionStatus", { phoneStatus: { phoneConnStatus: phone(s) ? "CONNECTED" : "DISCONNECTED", deviceId: s.phone.deviceId } })];
}

// everything a live change of the link has to tell the open page
function all(s) { return favorites(s).concat(dialer(s), contacts(s)); }

module.exports = { phone: phone, favorites: favorites, dialer: dialer, contacts: contacts, all: all };
