// The "msg" message service, shared by the sms and email apps: one connection and one list call, told apart by the instance id.
//
// No `apps` key: the loader registers this module under uiaId "msg" from the filename. The sms and email apps both reach its
// msg/Connect and msg/GetMessageList handlers through the appsdk lookup.
//
// Contract ids (names only), read from the stock sms and email apps:
//   appsdk   msg/Connect          params { context_in, client_type_in, callbacks_in }          reply { status: 100, connection }
//   appsdk   msg/GetMessageList   params { connection_in, context_in, filter { instanceID, sender }, request_type }
//                                 reply { status: 100, message_list { messages, totalMessagesCount, newMessagesAvailable } }
//            message             { id, sender, senderPhotoPath, datetime (epoch seconds), status (1 = unread), instance? }
// The sms instance is state.sms.instanceId. An email instance is an account id from state.email.accounts, and 65535 means all accounts.
// A request without a filter, or for an unknown instance, throws; the model answers it with a method error.
//
//   appsdk   msg/GetPresetMessageList   params { connection_in, context_in, type }                     type 0 = for a message being composed, 1 = for the settings
//                                       reply { status: 100, list { presetMessagesCount, presetMessages } }   state.presetMessages, the car-wide list
//                                       the settings screen edits (syssettings.js)
//
//   appsdk   msg/GetNewMessagesList    params { connection_in, context_in, request_type }          request_type 3 = new data; the Notifications list
//                                       reply { status: 100, message_list { messages } } with the unread sms and email messages, newest first, or
//                                       { status: 107 } when nothing is unread. A message is { id, sender, datetime, clientType, instance? }:
//                                       clientType 1 = email (instance is the account name), 2 = sms.
//   appsdk   msg/Disconnect            params { connection_in, context_in }                        the list screen closes its connection; no reply is read
//
// Not emulated: the other message service calls (send, delete, reply).

var ALL_ACCOUNTS = 65535;

function whole(v) { return typeof v === "number" && v % 1 === 0 && v > 0; }
function newestFirst(list) { return list.slice().sort(function (a, b) { return b.datetime - a.datetime; }); }
function item(m, instance) {
  var r = { id: m.id, sender: m.sender, senderPhotoPath: "", datetime: m.datetime, status: m.status };
  if (instance !== undefined) r.instance = instance;
  return r;
}

function messages(s, id) {
  if (id === s.sms.instanceId) return newestFirst(s.sms.messages).map(function (m) { return item(m); });
  var accounts = s.email.accounts.map(function (a) { return a.id; });
  if (id !== ALL_ACCOUNTS && accounts.indexOf(id) < 0) throw new Error("unknown instance");
  return newestFirst(s.email.messages.filter(function (m) { return id === ALL_ACCOUNTS || m.account === id; })).map(function (m) { return item(m, m.account); });
}

// the unread sms and email messages as the Notifications list reads them, newest first
function unreadList(s) {
  var out = [];
  s.sms.messages.forEach(function (m) { if (m.status === 1) out.push({ id: m.id, sender: m.sender, datetime: m.datetime, clientType: 2 }); });
  s.email.messages.forEach(function (m) {
    var a = s.email.accounts.filter(function (x) { return x.id === m.account; })[0];
    if (m.status === 1) out.push({ id: m.id, sender: m.sender, datetime: m.datetime, clientType: 1, instance: a ? a.name : "" });
  });
  return out.sort(function (a, b) { return b.datetime - a.datetime; });
}

module.exports = {
  appsdk: {
    "msg/Disconnect": function (s, p) {
      if (!p || !whole(p.connection_in)) throw new Error("bad disconnect request");
      return { status: 100 };
    },
    "msg/GetNewMessagesList": function (s, p) {
      if (!p || !whole(p.connection_in) || p.request_type !== 3) throw new Error("bad new messages request");
      var list = unreadList(s);
      return list.length ? { status: 100, message_list: { messages: list } } : { status: 107 };
    },
    "msg/Connect": function (s, p) {
      if (!p || typeof p !== "object") throw new Error("bad connect request");
      return { status: 100, connection: 1 };
    },
    "msg/GetPresetMessageList": function (s, p) {
      if (!p || typeof p !== "object" || !whole(p.connection_in) || (p.type !== 0 && p.type !== 1)) throw new Error("bad preset list request");
      return { status: 100, list: { presetMessagesCount: s.presetMessages.length, presetMessages: s.presetMessages.slice() } };
    },
    "msg/GetMessageList": function (s, p) {
      var id = p && p.filter && p.filter.instanceID;
      if (!whole(id)) throw new Error("bad list request");
      var list = messages(s, id);
      return { status: 100, message_list: { messages: list, totalMessagesCount: list.length, newMessagesAvailable: false } };
    }
  }
};
