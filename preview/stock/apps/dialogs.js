// The common Global.Yes handler: runs the Yes handler that an app module registered for the open dialog (see ../dialogs.js).
module.exports = { apps: { common: { events: { "Global.Yes": require("../dialogs").yes } } } };
