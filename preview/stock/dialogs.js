// Confirmation dialogs whose Yes button does something.
//
// Every stock dialog sends the common events Global.Yes and Global.No. The route table closes the dialog for both. An app module that
// wants Yes to change state registers a handler for its dialog screen here:
//   onYes("<uiaId>/<ctxtId>", function (state, payload) { ...; return { frames: [...], go: "back" }; })
// apps/dialogs.js binds the single Global.Yes handler that calls the registered one. Only the open dialog's handler runs; with none
// registered (or on any other screen) the handler returns {} and the route table closes the dialog as before.
var handlers = {};

function onYes(screen, fn) {
  if (handlers[screen]) throw new Error("dialog " + screen + " already has a Yes handler");
  handlers[screen] = fn;
}
function yes(s, p, top) {
  return Object.prototype.hasOwnProperty.call(handlers, top) ? handlers[top](s, p, top) : {};
}

module.exports = { onYes: onYes, yes: yes };
