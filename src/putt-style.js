// How a putt is made, by how far it is (the footage and the rules). Inside Circle 1 (10 m) a player may not step past the lie:
// a short one is the push putt (the shipped clip, a straight-arm pendulum), a long one the spin putt (arm bent ~90 deg at the
// belt, a quick ~.25 s stroke, the rear leg kicking back as a counterweight). Circle 2 (10-20 m) is a step putt, the rear leg
// swinging through after the release. Beyond that it is an upshot: a standstill backhand, no clip of its own.
// Purely how the throw LOOKS (the flight is THROWS.putt's whichever it is), so every client derives it from the lie's distance.
// chains.puttStyle ('auto' | 'push' | 'spin') is the local player's override of the Circle 1 choice only.
export const C1 = 10, C2 = 20, PUSH = 7;   // PUSH: the longest putt the push stroke makes when nothing is chosen
export function puttStyle(dist, pref = 'auto') {
  if (dist > C2) return 'backhand';
  if (dist > C1) return 'putt_step';
  return pref === 'push' ? 'putt' : pref === 'spin' || dist > PUSH ? 'putt_spin' : 'putt';
}
export function puttPref() { try { const v = localStorage.getItem('chains.puttStyle'); return v === 'push' || v === 'spin' ? v : 'auto'; } catch { return 'auto'; } }
