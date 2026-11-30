// SMS app module: the message inbox and the message detail screen. The list itself comes from the msg service (msg.js).
//
// Contract ids (names only), read from the stock sms app:
//   sms  AutoDownloadStatus         payload { Status }                                            once per GUI page (connect)
//   sms  NotificationPayload        payload.notifyPayload { NotificationType: "NOTIFICATION_TYPE_MAP_CONNECTED" }   makes the GUI open the msg connection
//   sms  DownloadedMessagesPayload  payload.messageList { instanceID, sender { typeMask, contactID } }  the instance the inbox lists
//   sms  SelectConversationPayload  payload.messageDisplay { instance { instanceID }, datetime, sender { name, senderPhotoPath },
//                                   hasAttachments, body, OPTION_Play, OPTION_Reply, OPTION_Delete, OPTION_Call, isFirst, isLast }
//   (ImportMessages is answered with DownloadedMessagesPayload again: that message makes the GUI ask for the list and ends Updating)
//   screens  SMSInbox, SMSMessageDetail
//   events   ImportMessages                                                                      the update row
//   events   SelectCommunication, SelectInbox                                                    control panel buttons (routes.json): the Communication menu and the inbox
//   events   SelectConversation     payload { conversation }                                      an inbox row; conversation is the message id
// state.sms: instanceId, messages (id, sender, datetime, status 1 = unread, body). The detail screen shows the message last selected.
// Opening a message marks it read: the list, the inbox styling and the unread counter on the Communication menu follow.
//
// Reply, text and send. The detail screen shows its Reply and Delete options on, so those two buttons can be pressed; Play stays
// off, and isFirst and isLast are on, so the previous and next buttons stay disabled (they would otherwise seek the active audio source).
//   events   Reply     opens SMSReply (the stock app names no screen: the simulator opens the screen of that name). The compose msg goes
//                      first, so the screen's ready function finds its rows: ReplyOrSavePayload payload.composePayload { instance { instanceID },
//                      recipients { count, contacts: [{ type, name, photoPath, addressList { count, addresses } }] }, body }. The recipient is
//                      the sender of the open message; the body starts empty.
//   events   Delete    opens SMSDeleteConfirm; the dialog sends the same event from its Delete button, which closes the dialog
//                      (ruling R29), so no message is deleted. Its Back button is common Global.GoBack (routes.json).
// The text of a reply is not typed. The stock sms app has no keyboard screen: the Message row (SelectBody) opens the PresetMessages
// list, which the app fills from the appsdk call msg/GetPresetMessageList (msg.js, state.presetMessages), and a row sends
//   events   SelectPresetBody { body }   the text of the row. The answer is the compose msg again with that body, which the screen needs
//                      because the app drops it whenever SMSReply loses focus, and then Back to SMSReply, which shows the text.
//                      A body that is not one of state.presetMessages is rejected. The draft is state.sms.draft, for the life of the
//                      preview; the next Reply starts a new one.
//   events   Send, SelectSend   the Send row sends Send (SelectSend comes from the voice path); both are answered alike. The stock app has
//                      already greyed the row and shows a pending row in the inbox, so the answer is MessageSentStatusInSBN { MessageSentstate:
//                      true }, which clears both and raises the stock "text message sent" notice, and then Back. The text goes nowhere: the
//                      inbox lists only what the phone holds and the stock app has no sent list, so no message is added and no phone is
//                      reached. The draft is dropped.
// Call. A message carries no number: the sender is a name, so the Call button is on (OPTION_Call) when a contact of that name holds a
// number, and
//   events   CallPhoneNumber   starts an outgoing call at the dialing screen (phone module, startCall) to the first number of that contact.
//                      The stock app names no screen or number choice for a sender with several numbers: the simulator picks the first and
//                      lands on phone/ActiveCall. With a call already up it is dialled as the second call; with no number it does nothing.
// Deep flows stop at their first screen. These controls are inert: SelectContinueTextMessage, and the error and contact disambiguation screens.
// The Play/Pause button sends Global.Resume or Global.Pause only after a playback msg or error; the message audio is not emulated.
//
// Variants. The detail screen has one layout. The unread style (status 1) is shown; the hint style (status 2) is not.

var phoneApp = require("./phone");

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "sms", params: { payload: payload } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v > 0; }
function downloaded(s) { return msg("DownloadedMessagesPayload", { messageList: { instanceID: s.sms.instanceId, sender: { typeMask: 0, contactID: 0 } } }); }
function find(s, id) { return s.sms.messages.filter(function (m) { return m.id === id; })[0]; }
// the compose msg of the open reply, or nothing while no message is open
function compose(s) {
  var m = s.sms.selected && find(s, s.sms.selected);
  if (!m) return [];
  return [msg("ReplyOrSavePayload", { composePayload: {
    instance: { instanceID: s.sms.instanceId },
    recipients: { count: 1, contacts: [{ type: "MSG_CONTACT_RECIPIENT_TO", name: m.sender, photoPath: "",
      addressList: { count: 1, addresses: [{ type: "", address: "", subTypeMask: "" }] } }] },
    body: s.sms.draft || "" } })];
}
function sent(s) {
  delete s.sms.draft;
  return { frames: [msg("MessageSentStatusInSBN", { MessageSentstate: true })], go: "back" };
}

module.exports = {
  ctx: {
    // leaving SMSReply (to the text list, or by Back) drops the app's compose cache, so every entry sends it again; the msg handler
    // refills the open screen. Reply and SelectPresetBody also send it first, so the first view is not empty.
    SMSReply: compose,
    SMSMessageDetail: function (s) {
      var m = s.sms.selected && find(s, s.sms.selected);
      if (!m) return [];
      return [msg("SelectConversationPayload", { messageDisplay: {
        instance: { instanceID: s.sms.instanceId }, datetime: m.datetime, sender: { name: m.sender, senderPhotoPath: "" }, hasAttachments: false,
        body: m.body, OPTION_Play: false, OPTION_Reply: true, OPTION_Delete: true, OPTION_Call: phoneApp.numbersOf(s, m.sender).length > 0, isFirst: true, isLast: true } })];
    }
  },
  events: {
    Reply: function (s) {
      delete s.sms.draft;
      return { frames: compose(s), go: "sms/SMSReply" };
    },
    CallPhoneNumber: function (s) {
      var m = s.sms.selected && find(s, s.sms.selected), n = m && phoneApp.numbersOf(s, m.sender)[0];
      return n ? phoneApp.startCall(s, n) : {};
    },
    SelectBody: function () { return { go: "sms/PresetMessages" }; },
    SelectPresetBody: function (s, p) {
      if (!p || typeof p.body !== "string" || s.presetMessages.indexOf(p.body) < 0) return {};
      s.sms.draft = p.body;
      return { frames: compose(s), go: "back" };
    },
    Send: sent,
    SelectSend: sent,
    // the control panel button opens the confirmation; the same event from its Delete button closes it
    Delete: function (s, p, top) { return { go: top === "sms/SMSDeleteConfirm" ? "back" : "sms/SMSDeleteConfirm" }; },
    // the update row: the list is already current, so the answer repeats the downloaded-messages message, which ends the Updating state
    ImportMessages: function (s) { return { frames: [downloaded(s)] }; },
    SelectConversation: function (s, p) {
      var m = whole(p.conversation) && find(s, p.conversation);
      if (!m) return {};
      m.status = 0;
      s.sms.selected = m.id;
      return { go: "sms/SMSMessageDetail" };
    }
  },
  after: {
    connect: function (s) {
      return [
        msg("AutoDownloadStatus", { Status: false }),
        msg("NotificationPayload", { notifyPayload: { NotificationType: "NOTIFICATION_TYPE_MAP_CONNECTED" } }),
        downloaded(s)
      ];
    }
  }
};
