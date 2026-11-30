// Playback position of a media source, shared by the usbaudio, cd and btaudio modules.
//
// The simulator has no clock that runs by itself: the vehicle snapshot is static and every change is fictitious, so a
// position that creeps forward with no one touching the screen would be one more thing to fake. The position is plain
// state instead. It starts at 0 whenever a track starts, and only the user's controls change it: a seek, or a jump on
// the progress bar. The screen shows what the controls left, and stays there while the track "plays".
//
// A held seek on the car repeats until the button is released. The model has no timer, so a hold counts as one step
// of SEEK_SECONDS, applied once when the hold ends (when it starts, for a source that sends no event at the end).
var SEEK_SECONDS = 10;

// the position after a seek of one step, direction 1 (forward) or -1 (back), kept inside the track.
// perSecond is the unit of the position and length: 1 for seconds, 1000 for milliseconds.
function move(pos, length, dir, perSecond) {
  return Math.max(0, Math.min(length, pos + dir * SEEK_SECONDS * perSecond));
}

module.exports = { move: move, SEEK_SECONDS: SEEK_SECONDS };
