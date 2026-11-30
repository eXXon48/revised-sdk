// Contacts app module: the contact list with its letter index, the contact details screen, and the pb contact database calls.
//
// Contract ids (names only), read from the stock contacts app:
//   contacts PhoneConnectionStatus  payload.phoneStatus { phoneConnStatus: "CONNECTED" | "DISCONNECTED", deviceId }   once per GUI page (connect); without it the list shows one item.
//                                   The value follows the phone link (phonelink.js): DISCONNECTED when no phone is connected over Bluetooth.
//   contacts SendContactId          payload { contactId }                                        names the contact the details screen loads
//   screens  Contacts, ContactDetails, EditContacts
//   events   BrowseContactName      payload.contactDetails { contactName, id, ... }              a list row; id is the contactId
//   events   SelectPhoneNumber      payload { phoneNumber }                                      a number on the details screen: starts a call
//   events   ImportContacts                                                                      opens EditContacts (routes.json)
//   dbapi    pb/OpenContactsDb, pb/CloseContactsDb, pb/FreeContactObjectsByIds     { eCode }
//   dbapi    pb/GetContactsIndex    params { deviceId, filter }    reply { eCode, count, indexList: [{ label, index }] }   index counts from 0; -1 = no contact
//   dbapi    pb/GetContacts         params { deviceId, limit, offset, ctoType, sort, filter: "All" | "Calls" }
//                                   reply { eCode, totalCount, count, offset, contacts: [{ displayName, contactId, ctoPath, dbSeqNo }] }
//   dbapi    pb/GetContactDetails   params { deviceId, contactId, ctoType, region }
//                                   reply { eCode, displayName, contactId, numbers: [{ number, category }], orderId, ctoPath, dbSeqNo, address? }
//   dbapi    pb/GetContactByMatchedNumber   params { deviceId, number, ctoType }   reply { eCode, contacts: [{ contactId, displayName, ctoPath, dbSeqNo, numbers }] }
// state.contacts: contacts (contactId, displayName, numbers, optional address), selected (the contactId of the open details screen) and
// importable (contacts an import has not moved yet).
// The pb call history calls belong to the phone module.
//
// A number on the details screen starts a call (phone module). RemoveContact opens RemoveContactConfirmation (routes.json). Its Remove
// button (SelectRemove) closes the dialog and removes nothing (ruling R29); its Back button is common Global.GoBack.
// Import. The stock import runs in steps (Importing, Parsing, Sorting, Done) and shows a progress row with a Cancel row on EditContacts.
// The simulator finishes inside the event: the contacts of state.contacts.importable (invented names) move into the list and
// ImportedContactsStatus payload.importedContactsDetails { importedEntries, totalEntries, importStatus: "Done" } follows. No progress
// state or banner is left up.
//   events   ImportAll                 moves every contact of the pool; nothing happens when the pool is empty
//   events   ImportSingle              moves the first contact of the pool (stock lets the user pick one on the phone; the simulator picks)
//   events   ImportCancel              leaves EditContacts without importing, because an import is never running when the user can press it
// Speech and the address. SelectReadContactName reads the name aloud: it has no screen and no state and sends nothing. ShowSelectedAddress
// (payload { streetAddress { addressLine1, addressLine2, city, stateProvince, country, code } }) opens navigation. The stock GUI names no target
// and the navigation app is a stand-in, so the simulator opens emnavi/Active (routes.json); Back returns to the details screen.
// The favorites controls (SelectFavoritesNumber, SelectFavoritesContact, SelectFavoritesCurrentContact, SelectFavoritesAddress) add to the
// communication tab of the favorites app; favorites.js owns them and its header says what each adds.
// Not emulated: pb/FindContactsByNumber, contact photos (ctoPath is always empty), the phonetic name and the ambiguous contact lists.
//
// Variants. The address block shows for a contact that has one. The Japan layout of the details screen is not shown.

var link = require("../phonelink");
var startCall = require("./phone").startCall;

var BAD = { eCode: 1 };
var LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "contacts", params: { payload: payload } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v >= 0; }
function known(s, p) { return p && p.deviceId === s.phone.deviceId; }
function digits(n) { return String(n).replace(/[^0-9]/g, ""); }
function byName(a, b) { return a.displayName < b.displayName ? -1 : a.displayName > b.displayName ? 1 : 0; }

// the contacts a filter shows, in list order. "Calls" keeps those with a number in the call history
function listed(s, filter) {
  var seen = s.phone.calls.map(function (c) { return digits(c.number); });
  return s.contacts.contacts.slice().sort(byName).filter(function (c) {
    return filter !== "Calls" || c.numbers.some(function (n) { return seen.indexOf(digits(n.number)) >= 0; });
  });
}
function filterOf(p) { return p.filter === undefined || p.filter === "All" || p.filter === "Calls" ? p.filter || "All" : null; }
function find(s, id) { return s.contacts.contacts.filter(function (c) { return c.contactId === id; })[0]; }
function row(c) { return { displayName: c.displayName, contactId: c.contactId, ctoPath: "", dbSeqNo: 0 }; }

function index(s, p) {
  var f = known(s, p) && filterOf(p);
  if (!f) return BAD;
  var list = listed(s, f);
  return { eCode: 0, count: LETTERS.length, indexList: LETTERS.map(function (l) {
    for (var i = 0; i < list.length; i++) if (list[i].displayName.charAt(0).toUpperCase() === l) return { label: l, index: i };
    return { label: l, index: -1 };
  }) };
}

function page(s, p) {
  var f = known(s, p) && whole(p.limit) && whole(p.offset) && filterOf(p);
  if (!f) return BAD;
  var list = listed(s, f), rows = list.slice(p.offset, p.offset + p.limit).map(row);
  return { eCode: 0, totalCount: list.length, count: rows.length, offset: p.offset, contacts: rows };
}

function details(s, p) {
  var c = known(s, p) && whole(p.contactId) && find(s, p.contactId);
  if (!c) return BAD;
  var r = { eCode: 0, displayName: c.displayName, contactId: c.contactId, numbers: c.numbers, orderId: c.contactId, ctoPath: "", dbSeqNo: 0 };
  if (c.address) r.address = c.address;
  return r;
}

function matched(s, p) {
  var d = known(s, p) && typeof p.number === "string" && digits(p.number);
  if (!d) return BAD;
  var hits = s.contacts.contacts.filter(function (c) { return c.numbers.some(function (n) { return digits(n.number) === d; }); });
  if (!hits.length) return BAD;
  return { eCode: 0, contacts: hits.map(function (c) { var r = row(c); r.numbers = c.numbers; return r; }) };
}

// An import moves contacts from state.contacts.importable into the list and keeps their ids.
function imported(s, count) {
  var moved = s.contacts.importable.splice(0, count);
  s.contacts.contacts = s.contacts.contacts.concat(moved);
  return moved.length;
}
function importStatus(s, n, total) {
  return [msg("ImportedContactsStatus", { importedContactsDetails: { importedEntries: n, totalEntries: total, importStatus: "Done" } })];
}

function ok(s, p) { return known(s, p) ? { eCode: 0 } : BAD; }

module.exports = {
  ctx: {
    ContactDetails: function (s) { return s.contacts.selected ? [msg("SendContactId", { contactId: s.contacts.selected })] : []; }
  },
  events: {
    BrowseContactName: function (s, p) {
      var d = p.contactDetails, c = d && whole(d.id) && find(s, d.id);
      if (!c) return {};
      s.contacts.selected = c.contactId;
      return { go: "contacts/ContactDetails" };
    },
    SelectPhoneNumber: function (s, p) { return startCall(s, p.phoneNumber); },
    // The stock import is asynchronous (status Importing, Parsing, Sorting, Done). The simulator finishes within the event and reports
    // Done at once, so no progress screen or banner is left up and the cancel row of the stock screen has nothing to stop.
    ImportAll: function (s) {
      var total = s.contacts.importable.length, n = imported(s, total);
      return n ? { frames: importStatus(s, n, total) } : {};
    },
    ImportSingle: function (s) {
      var n = imported(s, 1);
      return n ? { frames: importStatus(s, n, n) } : {};
    },
    // ImportCancel leaves the import screen without importing anything
    ImportCancel: function () { return { go: "back" }; },
    // Reading the name aloud is speech: no screen or state, nothing is sent back
    SelectReadContactName: function () { return {}; }
  },
  dbapi: {
    "pb/OpenContactsDb": ok,
    "pb/CloseContactsDb": ok,
    "pb/FreeContactObjectsByIds": ok,
    "pb/GetContactsIndex": index,
    "pb/GetContacts": page,
    "pb/GetContactDetails": details,
    "pb/GetContactByMatchedNumber": matched
  },
  after: {
    connect: function (s) { return link.contacts(s); }
  }
};
