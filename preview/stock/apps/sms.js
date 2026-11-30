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
// Deep flows stop at their first screen. The detail screen shows its Play, Reply, Delete and Call options off, and isFirst and
// isLast on, so the previous and next buttons stay disabled (they would otherwise seek the active audio source). These controls
// are inert: Reply, CallPhoneNumber, Delete (the control panel buttons), SelectBody, Send, SelectContinueTextMessage, and the
// preset message, reply, delete confirmation, error and contact disambiguation screens. No message is ever composed or sent.
// The Play/Pause button sends Global.Resume or Global.Pause only after a playback msg or error; the message audio is not emulated.
//
// Variants. The detail screen has one layout. The unread style (status 1) is shown; the hint style (status 2) is not.

function msg(msgId, payload) { return { msgType: "msg", msgId: msgId, uiaId: "sms", params: { payload: payload } }; }
function whole(v) { return typeof v === "number" && v % 1 === 0 && v > 0; }
function downloaded(s) { return msg("DownloadedMessagesPayload", { messageList: { instanceID: s.sms.instanceId, sender: { typeMask: 0, contactID: 0 } } }); }
function find(s, id) { return s.sms.messages.filter(function (m) { return m.id === id; })[0]; }

module.exports = {
  ctx: {
    SMSMessageDetail: function (s) {
      var m = s.sms.selected && find(s, s.sms.selected);
      if (!m) return [];
      return [msg("SelectConversationPayload", { messageDisplay: {
        instance: { instanceID: s.sms.instanceId }, datetime: m.datetime, sender: { name: m.sender, senderPhotoPath: "" }, hasAttachments: false,
        body: m.body, OPTION_Play: false, OPTION_Reply: false, OPTION_Delete: false, OPTION_Call: false, isFirst: true, isLast: true } })];
    }
  },
  events: {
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
