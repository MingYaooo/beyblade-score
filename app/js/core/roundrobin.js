// 循環賽排程（圓桌法）：每個人和其他人各打一場

import { BYE } from './util.js';

export function roundRobinSchedule(ids) {
  const arr = [...ids];
  if (arr.length % 2) arr.push(BYE);
  const n = arr.length;
  const rounds = [];
  let rot = arr.slice();
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      let a = rot[i];
      let b = rot[n - 1 - i];
      if (a === BYE) [a, b] = [b, a];
      pairs.push([a, b]);
    }
    pairs.sort((x, y) => (x[1] === BYE) - (y[1] === BYE));
    rounds.push(pairs);
    rot = [rot[0], rot[n - 1], ...rot.slice(1, n - 1)];
  }
  return rounds;
}
