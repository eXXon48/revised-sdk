// Contacts app module: the contact list with its letter index, the contact details screen, and the pb contact database calls.
//
// Contract ids (names only), read from the stock contacts app:
//   contacts PhoneConnectionStatus  payload.phoneStatus { phoneConnStatus: "CONNECTED", deviceId }   once per GUI page (connect); without it the list shows one item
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
// state.contacts: contacts (contactId, displayName, numbers, optional address) and selected (the contactId of the open details screen).
// The pb call history calls belong to the phone module.
//
// Deep flows stop at their first screen. A number on the details screen starts a call at the dialing screen (phone module).
// RemoveContact opens RemoveContactConfirmation (routes.json). Its Remove button (SelectRemove) closes the dialog and removes nothing
// (ruling R29); its Back button is common Global.GoBack.
// These controls are inert: ImportAll, ImportSingle, ImportCancel and the other import screens,
// the favorites and read-aloud buttons, and the address screen. Not emulated: pb/FindContactsByNumber, contact photos
// (ctoPath is always empty), the phonetic name and the ambiguous contact lists.
//
// Variants. The address block shows for a contact that has one. The Japan layout of the details screen is not shown.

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
    SelectPhoneNumber: function (s, p) { return startCall(s, p.phoneNumber); }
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
    connect: function (s) { return [msg("PhoneConnectionStatus", { phoneStatus: { phoneConnStatus: "CONNECTED", deviceId: s.phone.deviceId } })]; }
  }
};
