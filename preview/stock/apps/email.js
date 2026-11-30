// Email app module: the inbox, the account selector and the message detail screen. The list itself comes from the msg service (msg.js).
//
// Contract ids (names only), read from the stock email app:
//   email  NotificationPayload          payload.NotifyPayload { NotificationType: "NOTIFICATION_TYPE_MAP_CONNECTED" }   once per GUI page (connect)
//   email  AppDownloadedMessagesPayload payload.messageList { instanceID, sender { typeMask, contactID } }              the instance the inbox lists
//   email  MainListAccountDetails       payload.accountDetails { name, id }                           the account the inbox title names
//   email  SelectInboxSelectorPayload   payload.emailInstances { count, instances: [{ name, id }] }   the rows of the account selector; sent on every entry of InboxSelector
//   email  SelectEmailItemPayload       payload.message_display { instance { id }, datetime, sender { name },
//                                       recipients { contacts: [{ name, type }] }, subject, hasAttachments, body, isFirst, isLast }
//   screens  EmailInbox, InboxSelector, EmailMessageDetail
//   events   SelectInboxSelector                                                                      opens InboxSelector (routes.json)
//   events   SelectCommunication, SelectInbox                                                         control panel buttons (routes.json): the Communication menu and the inbox
//   events   SelectAccountName      payload { InstanceID, accountName }                               an account row of the selector
//   events   SelectAllAccounts                                                                        the all accounts row
//   events   SelectImportEmail                                                                        the update row; answered with AppDownloadedMessagesPayload again, which makes the GUI ask for the list
//   events   SelectEmailItem        payload { emailItem }                                             an inbox row; emailItem is the message id
// state.email: accounts, account (the selected account id, 65535 = all), messages (id, account, sender, datetime, status 1 = unread,
// subject, body) and selected.
//
// Gate. The stock app enables the email settings and the Email menu item only after the MAP_CONNECTED notification, which connect
// sends. The email item of the Communication menu also starts hidden: the system module shows it. No other gate was found.
//
// Reply, text and send. The detail screen sets isFirst and isLast, so previous and next stay disabled (they would otherwise seek the
// active audio source); its Reply, Reply all and Delete buttons are enabled.
//   events   SelectReply, SelectReplyAll   open EmailReply (the stock app names no screen: the simulator opens the screen of that name).
//                                          The compose msg goes first, so the screen's ready function finds its rows: SelectReplyPayload or
//                                          SelectReplyAllPayload payload.composePayload { instanceID { id, name }, subject, recipients { count,
//                                          contacts: [{ type, name, photoPath, addressList { count, addresses } }] }, body }. The recipient is
//                                          the sender of the open message, the subject is the original behind "Re: " and the body starts empty.
//                                          Both buttons get the same recipient: the snapshot messages have one sender and no copies.
//   events   SelectDelete   opens EmailDeleteConfirm; the dialog sends the same event from its Delete button, which closes the
//                           dialog (ruling R29), so no message is deleted. Its Back button is common Global.GoBack (routes.json).
// The text of a reply is not typed. The stock email app has no keyboard screen: the Message row (SelectMessage) opens the PresetMessages
// list, which the app fills from the appsdk call msg/GetPresetMessageList (msg.js, state.presetMessages), and a row sends
//   events   SelectPreset { presetMessage }   the text of the row. The answer is DraftMessageData with the compose payload and that body,
//                           which the screen needs because the app drops its compose data whenever EmailReply loses focus, and then Back to
//                           EmailReply, which shows the text. A text that is not one of state.presetMessages is rejected. The draft is
//                           state.email.draft, for the life of the preview; the next reply starts a new one.
//   events   SelectSendMessage, SelectSend   the Send row sends SelectSendMessage (SelectSend comes from the voice path); both are answered
//                           alike. The stock app has already greyed the row, so the answer is SBNMessageSentStatus { MessageSentstate: true },
//                           which re-enables it and raises the stock "email sent" notice, and then Back. The text goes nowhere: the inbox lists
//                           only what the mail account holds and the stock app has no sent list, so no message is added and no account is
//                           reached. The draft is dropped.
// Call. A message carries no number: the sender is a name. The stock detail screen enables its Call button when message_display.sender
// has an addressList whose count is not 1, so the simulator sends one for a sender that is a contact with phone numbers, counting the
// mail address plus each number (the stock source does not say what the count counts: this reading is the simulator's), and none otherwise.
//   events   SelectCall   starts an outgoing call at the dialing screen (phone module, startCall) to the first number of that contact
//                         and lands on phone/ActiveCall. The stock app names no choice for a sender with several numbers: the simulator
//                         picks the first. With a call already up it is dialled as the second call; with no number it does nothing.
// Deep flows stop at their first screen. These controls are inert: the discard, error and disambiguation screens.
// SelectMessage (the read-aloud button of the detail screen) is speech with no visible state, and the simulator has no speech: on the
// detail screen it does nothing; from EmailReply it opens the preset list. The Play/Pause button sends Global.Resume or Global.Pause only after a PlayBackState
// msg or a playback error; the message audio is not emulated, so it sends nothing here.
// The recipient of every message is the made-up name "Driver".
//
// Variants. The inbox lists one row per message with the unread style (status 1); the hint style (status 2) is not shown.

var ALL = 65535, ALL_NAME = "All Inboxes";
var TO = "MSG_CONTACT_RECIPIENT_TO";

var phoneApp = require("./phone");

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "email", params: { payload: payload } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v > 0; }
function find(s, id) { return s.email.messages.filter(function (m) { return m.id === id; })[0]; }
// the sender of a message; with phone numbers for it the stock Call button turns on (see Call above)
function sender(s, m) {
  var n = phoneApp.numbersOf(s, m.sender).length, r = { name: m.sender };
  if (n) r.addressList = { count: 1 + n };
  return r;
}
function account(s, id) { return s.email.accounts.filter(function (a) { return a.id === id; })[0]; }

// the compose payload of the open reply, or null while no message is open
function composed(s) {
  var m = s.email.selected && find(s, s.email.selected), a = m && account(s, m.account);
  if (!m || !a) return null;
  return { instanceID: { id: a.id, name: a.name }, subject: "Re: " + m.subject,
    recipients: { count: 1, contacts: [{ type: "MSG_CONTACT_RECIPIENT_TO", name: m.sender, photoPath: "",
      addressList: { count: 1, addresses: [{ type: "", address: "", subTypeMask: "" }] } }] },
    body: s.email.draft || "" };
}
function reply(msgId) {
  return function (s) {
    var c;
    delete s.email.draft;
    c = composed(s);
    return { frames: c ? [msg(msgId, { composePayload: c })] : [], go: "email/EmailReply" };
  };
}
function sent(s) {
  delete s.email.draft;
  return { frames: [msg("SBNMessageSentStatus", { MessageSentstate: true })], go: "back" };
}

function downloaded() { return msg("AppDownloadedMessagesPayload", { messageList: { instanceID: ALL, sender: { typeMask: 0, contactID: 0 } } }); }

function title(s) {
  var a = account(s, s.email.account);
  return msg("MainListAccountDetails", { accountDetails: { name: a ? a.name : ALL_NAME, id: s.email.account } });
}

module.exports = {
  ctx: {
    // leaving EmailReply (to the text list, or by Back) drops the app's compose cache, so every entry sends it again; DraftMessageData
    // refills the open screen. The reply events and SelectPreset also send it first, so the first view is not empty.
    EmailReply: function (s) {
      var c = composed(s);
      return c ? [msg("DraftMessageData", { composePayload: c })] : [];
    },
    // the stock app drops the rows when the screen loses focus, so every entry sends them again
    InboxSelector: function (s) {
      // the all accounts row is an instance named All Inboxes with id 65535; it comes first
      var rows = [{ name: ALL_NAME, id: ALL }].concat(s.email.accounts.map(function (a) { return { name: a.name, id: a.id }; }));
      return [msg("SelectInboxSelectorPayload", { emailInstances: { count: rows.length, instances: rows } })];
    },
    EmailMessageDetail: function (s) {
      var m = s.email.selected && find(s, s.email.selected);
      if (!m) return [];
      return [msg("SelectEmailItemPayload", { message_display: {
        instance: { id: m.id }, datetime: m.datetime, sender: sender(s, m), recipients: { contacts: [{ name: "Driver", type: TO }] },
        subject: m.subject, hasAttachments: false, body: m.body, isFirst: true, isLast: true } })];
    }
  },
  events: {
    SelectReply: reply("SelectReplyPayload"),
    SelectReplyAll: reply("SelectReplyAllPayload"),
    SelectCall: function (s) {
      var m = s.email.selected && find(s, s.email.selected), n = m && phoneApp.numbersOf(s, m.sender)[0];
      return n ? phoneApp.startCall(s, n) : {};
    },
    SelectMessage: function (s, p, top) { return top === "email/EmailReply" ? { go: "email/PresetMessages" } : {}; },
    SelectPreset: function (s, p) {
      var c = composed(s);
      if (!c || !p || typeof p.presetMessage !== "string" || s.presetMessages.indexOf(p.presetMessage) < 0) return {};
      s.email.draft = c.body = p.presetMessage;
      return { frames: [msg("DraftMessageData", { composePayload: c })], go: "back" };
    },
    SelectSendMessage: sent,
    SelectSend: sent,
    // the control panel button opens the confirmation; the same event from its Delete button closes it
    SelectDelete: function (s, p, top) { return { go: top === "email/EmailDeleteConfirm" ? "back" : "email/EmailDeleteConfirm" }; },
    // the update row: the list is already current, so the answer repeats the downloaded-messages message, which ends the Updating state
    SelectImportEmail: function () { return { frames: [downloaded()] }; },
    SelectEmailItem: function (s, p) {
      var m = whole(p.emailItem) && find(s, p.emailItem);
      if (!m) return {};
      m.status = 0;
      s.email.selected = m.id;
      return { go: "email/EmailMessageDetail" };
    },
    SelectAccountName: function (s, p) {
      var a = whole(p.InstanceID) && account(s, p.InstanceID);
      if (!a || a.name !== p.accountName) return {};
      s.email.account = a.id;
      return { frames: [title(s)], go: "back" };
    },
    SelectAllAccounts: function (s) {
      s.email.account = ALL;
      return { frames: [title(s)], go: "back" };
    }
  },
  after: {
    connect: function (s) {
      return [
        msg("NotificationPayload", { NotifyPayload: { NotificationType: "NOTIFICATION_TYPE_MAP_CONNECTED" } }),
        downloaded(),
        title(s)
      ];
    }
  }
};
