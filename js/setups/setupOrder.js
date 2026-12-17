// The order of the player's own setups in the Setups page's list ("Your setups"). Since task 49 the list shows the order
// of the game's save file, the order the game lists them in, and a move is written into it (page.js moveInGame,
// savefile.js moveSetup); nothing is kept in the browser. What is left here: the new order a move shows while it is
// written. Pure.

/** The list with the item at `from` taken out and put at `to` (its place in the new list, held to the ends). A new list. */
export function moved(list, from, to) {
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, item);
  return out;
}
