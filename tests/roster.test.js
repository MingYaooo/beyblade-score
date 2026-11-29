import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as T from '../app/js/core/tournament.js';
import { linkToRoster, mergeData } from '../app/js/core/roster.js';

test('舊比賽依名字建立名冊、同名視為同一人、照片會帶過去', () => {
  const t1 = T.createTournament({ name: 'a', playerNames: ['小明', '阿豪'], playerAvatars: ['data:img1'], format: 'single', settings: {} });
  const t2 = T.createTournament({ name: 'b', playerNames: ['阿豪', '小美', '小明'], format: 'roundrobin', settings: {} });
  const res = linkToRoster([t1, t2], []);
  assert.equal(res.players.length, 3);
  assert.equal(res.changedTournaments.length, 2);
  const ming = res.players.find((p) => p.name === '小明');
  assert.equal(ming.avatar, 'data:img1');
  assert.equal(t1.players.find((p) => p.name === '小明').rosterId, ming.id);
  assert.equal(t2.players.find((p) => p.name === '小明').rosterId, ming.id);
  // 再跑一次不會重複建立
  const again = linkToRoster([t1, t2], res.players);
  assert.equal(again.players.length, 3);
  assert.equal(again.changedTournaments.length, 0);
});

test('臨時玩家、已從名冊刪除的玩家不會被自動建回名冊', () => {
  const t = T.createTournament({ name: 'a', playerNames: ['小明', '路人', '舊人'], playerRosterIds: ['r1', null, 'r-deleted'], format: 'single', settings: {} });
  t.players[1].temp = true;
  const res = linkToRoster([t], [{ id: 'r1', name: '小明' }]);
  assert.equal(res.players.length, 1);
  assert.equal(res.changedTournaments.length, 0);
  assert.equal(t.players[1].rosterId, undefined);
  assert.equal(t.players[2].rosterId, 'r-deleted');
});

test('本機資料合併到雲端：同名玩家合併、rosterId 改成雲端的 id', () => {
  const cloudPlayers = [{ id: 'c1', name: '小明' }];
  const localPlayers = [
    { id: 'l1', name: '小明', avatar: 'data:x' },
    { id: 'l2', name: 'Leo' },
  ];
  const t = T.createTournament({ name: 'a', playerNames: ['小明', 'Leo', '新人'], playerRosterIds: ['l1', 'l2'], format: 'single', settings: {} });
  const out = mergeData({ players: localPlayers, tournaments: [t] }, cloudPlayers);
  const names = out.players.map((p) => p.name).sort();
  assert.deepEqual(names, ['Leo', '小明', '新人'].sort());
  const ming = out.players.find((p) => p.name === '小明');
  assert.equal(ming.id, 'c1');
  assert.equal(ming.avatar, 'data:x');
  const ids = out.tournaments[0].players.map((p) => p.rosterId);
  assert.equal(ids[0], 'c1');
  assert.equal(ids[1], 'l2');
  assert.ok(ids[2]);
  // 原本的比賽物件不被修改
  assert.equal(t.players[0].rosterId, 'l1');
});
