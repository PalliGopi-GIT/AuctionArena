// Run against a locally bundled Worker. Only Miniflare's private DO namespace
// receives the identity headers normally forwarded by the authenticated Worker.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const root = await mkdtemp(join(tmpdir(), 'at-'));
const options = convertV4MiniflareOptions({
  host: '127.0.0.1',
  port: 0,
  cf: false,
  modules: true,
  scriptPath: resolve(process.argv[2]),
  resourcePersistencePath: root,
  telemetry: { enabled: false },
  compatibilityDate: '2026-11-13',
  compatibilityFlags: ['nodejs_compat'],
  durableObjects: {
    ROOM: { className: 'RoomDurableObject', useSQLite: true },
    DIRECTORY: { className: 'DirectoryDurableObject', useSQLite: true },
  },
});
let runtime, stub;
const code = 'AB12CD',
  path = '/api/rooms/' + code;
async function boot() {
  runtime = new Miniflare(options);
  const rooms = await runtime.getDurableObjectNamespace('ROOM');
  stub = rooms.get(rooms.idFromName(code));
}
async function request(user, url, body) {
  const response = await stub.fetch('http://room.internal' + url, {
    method: body ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      'X-Auction-User-Id': user,
      'X-Auction-User-Name': user,
      'X-Auction-Room-Code': code,
      'X-Auction-Request-Id': randomUUID(),
    },
    body: body && JSON.stringify(body),
  });
  const data = await response.json();
  assert.ok(response.ok, url + ' ' + response.status + ' ' + (data.code ?? ''));
  return data;
}
const action = async (user, type, extra = {}) =>
  (await request(user, path + '/actions', { type, id: randomUUID(), ...extra })).room;
try {
  await boot();
  const created = await request('host', '/api/rooms', {
    mode: 'quick',
    name: 'Timer recovery',
    teamCount: 2,
    budget: 6000,
    minSquad: 5,
    maxSquad: 5,
    maxOverseas: 2,
    timerSeconds: 15,
    autoAdvance: false,
  });
  await request('guest', path + '/join', { inviteToken: created.inviteToken });
  await action('host', 'claim', { teamId: 't1' });
  await action('guest', 'claim', { teamId: 't2' });
  const live = await action('host', 'start');
  await delay(Math.max(0, live.deadline - Date.now() - 7500));
  await request('host', path);
  const lot = live.players[live.currentPlayerIndex];
  const accepted = await action('guest', 'bid', { playerId: lot.id, amount: lot.basePrice });
  assert.ok(accepted.deadline > live.deadline);
  const bid = accepted.history.filter((e) => e.type === 'bid').at(-1);
  assert.equal(accepted.deadline, bid.at + 10000);
  await runtime.dispose();
  await boot();
  const restored = (await request('host', path)).room;
  assert.equal(restored.status, 'PAUSED');
  const pause = restored.history.findLast((e) => e.type === 'paused');
  assert.ok(pause);
  assert.ok(restored.pausedRemaining > 0 && restored.pausedRemaining <= 10000);
  assert.equal(restored.pausedRemaining, accepted.deadline - pause.at);
  assert.equal(restored.currentBid, lot.basePrice);
  const resumed = await action('host', 'resume');
  await delay(Math.max(0, resumed.deadline - Date.now() - 4000));
  await request('host', path);
  await delay(Math.max(0, resumed.deadline - Date.now()) + 500);
  const final = (await request('guest', path)).room;
  assert.equal(final.status, 'RESULT');
  assert.equal(final.history.filter((e) => e.type === 'sold').length, 1);
  assert.deepEqual(final.teams[1].squad, [{ playerId: lot.id, price: lot.basePrice }]);
  assert.equal(final.teams[1].budget, 6000 - lot.basePrice);
  console.log('PASS: extended bid, SQLite runtime restart, host resume, one sale, exact debit.');
} finally {
  await runtime?.dispose();
}
