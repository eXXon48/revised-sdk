// Helpers shared by the settings style app modules (syssettings, audiosettings, vehsettings, netmgmt): the state msg frame, the frames of
// a list of cached msgs, the value validators, and the table driven change events.
//
// A state msg of these apps is kept as state[uiaId][msgId] = payload. A change table maps a GUI event to
//   [state msg id, GUI payload field, state payload field, validator]
// and bindChanges() builds the event handler for every entry: a valid value is written to the state and echoed, anything else is ignored.
// This file is not an app module: it sits beside apps/ so that the loader does not read it as one.

var ONOFF = ["On", "Off"];

function msg(uiaId, msgId, payload) {
  return { msgType: "msg", msgId: msgId, uiaId: uiaId, params: { payload: payload } };
}

// the frames of the msgs in ids that the app has cached
function frames(s, uiaId, ids) {
  return ids.filter(function (id) { return s[uiaId][id]; }).map(function (id) { return msg(uiaId, id, s[uiaId][id]); });
}

// frames(s, ids) bound to one app
function framesOf(uiaId) {
  return function (s, ids) { return frames(s, uiaId, ids); };
}

function oneOf(values) { return function (v) { return values.indexOf(v) >= 0; }; }
function int(min, max) { return function (v) { return typeof v === "number" && v % 1 === 0 && v >= min && v <= max; }; }

// adds one event per entry of the change table to events
function bindChanges(uiaId, changes, events) {
  Object.keys(changes).forEach(function (id) {
    var c = changes[id];
    events[id] = function (s, p) {
      if (!p || typeof p !== "object" || !c[3](p[c[1]])) return {};   // reject, keep state
      var pl = Object.assign({}, s[uiaId][c[0]]);
      pl[c[2]] = p[c[1]];
      s[uiaId][c[0]] = pl;
      return { frames: frames(s, uiaId, [c[0]]) };
    };
  });
}

module.exports = { ONOFF: ONOFF, msg: msg, frames: frames, framesOf: framesOf, oneOf: oneOf, int: int, bindChanges: bindChanges };
