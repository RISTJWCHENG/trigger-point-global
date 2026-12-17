/** Three distinct bar slots, stable for a market so a reload does not reshuffle them. */

export function barSlots(key: string): [number, number, number] {
  let state = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    state = Math.imul(state ^ key.charCodeAt(index), 16777619);
  }
  const pool = [1, 2, 3, 4, 5, 6];
  for (let index = pool.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const swap = state % (index + 1);
    const held = pool[index];
    pool[index] = pool[swap];
    pool[swap] = held;
  }
  return [pool[0], pool[1], pool[2]];
}
