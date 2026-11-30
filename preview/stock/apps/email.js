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
// Reply and delete. The detail screen sets isFirst and isLast, so previous and next stay disabled (they would otherwise seek the
// active audio source); its Reply, Reply all and Delete buttons are enabled.
//   events   SelectReply, SelectReplyAll   open EmailReply (routes.json; the stock app names no screen: the simulator opens the
//                                          screen of that name). The compose payload is not sent, so the screen shows its empty rows.
//   events   SelectDelete   opens EmailDeleteConfirm; the dialog sends the same event from its Delete button, which closes the
//                           dialog (ruling R29), so no message is deleted. Its Back button is common Global.GoBack (routes.json).
// Deep flows stop at their first screen. These controls are inert: SelectCall, SelectMessage, and the preset, discard, error
// and disambiguation screens.
// The Play/Pause button sends Global.Resume or Global.Pause only after a PlayBackState msg or a playback error; the message audio is
// not emulated, so it sends nothing here.
// The recipient of every message is the made-up name "Driver". No mail is ever composed or sent.
//
// Variants. The inbox lists one row per message with the unread style (status 1); the hint style (status 2) is not shown.

var ALL = 65535, ALL_NAME = "All Inboxes";
var TO = "MSG_CONTACT_RECIPIENT_TO";

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "email", params: { payload: payload } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v > 0; }
function find(s, id) { return s.email.messages.filter(function (m) { return m.id === id; })[0]; }
function account(s, id) { return s.email.accounts.filter(function (a) { return a.id === id; })[0]; }

function downloaded() { return msg("AppDownloadedMessagesPayload", { messageList: { instanceID: ALL, sender: { typeMask: 0, contactID: 0 } } }); }

function title(s) {
  var a = account(s, s.email.account);
  return msg("MainListAccountDetails", { accountDetails: { name: a ? a.name : ALL_NAME, id: s.email.account } });
}

module.exports = {
  ctx: {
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
        instance: { id: m.id }, datetime: m.datetime, sender: { name: m.sender }, recipients: { contacts: [{ name: "Driver", type: TO }] },
        subject: m.subject, hasAttachments: false, body: m.body, isFirst: true, isLast: true } })];
    }
  },
  events: {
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
