import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  settingsForMode,
  settingsSchema,
  type Action,
  type Room,
  type User,
} from '../../packages/shared/src/index';
import { applyAction, createRoom, settle, RuleError } from '../../packages/engine/src/index';
import { LocalRoomStore } from '../../apps/realtime/src/store';
import { createApp } from '../../apps/api/src/app';

const host = { id: 'host', name: 'Host' },
  guest = { id: 'guest', name: 'Guest' };
let sequence = 0;
const act = (type: string, extra = {}) => ({ id: `intent-${++sequence}`, type, ...extra }) as Action;
function fixture(options: Record<string, unknown> = {}) {
  let now = 100000;
  const store = new LocalRoomStore(null, () => now);
  const { room, inviteToken } = store.create(host, settingsSchema.parse({ autoAdvance: false, ...options }));
  store.join(room.code, guest, inviteToken);
  store.action(room.code, host, act('claim', { teamId: 't1' }));
  store.action(room.code, guest, act('claim', { teamId: 't2' }));
  return {
    store,
    code: room.code,
    inviteToken,
    advance(ms: number) {
      now += ms;
      store.sweep();
    },
    now: () => now,
    get: () => store.get(room.code, host),
  };
}
const bid = (room: Room, amount = 100) =>
  act('bid', { amount, playerId: room.players[room.currentPlayerIndex]!.id });
function codeOf(fn: () => unknown) {
  try {
    fn();
    return 'NO_ERROR';
  } catch (error) {
    return (error as RuleError).code;
  }
}

describe('Phase 1 server-authoritative rules', () => {
  it('two invited friends see the same room and unauthorized users cannot read it', () => {
    const f = fixture();
    expect(f.store.get(f.code, guest)).toEqual(f.get());
    expect(codeOf(() => f.store.get(f.code, { id: 'intruder', name: 'Unknown' }))).toBe('ROOM_NOT_FOUND');
  });
  it('a room code alone can join, a supplied invalid token cannot, and invite hashes stay private', () => {
    const f = fixture();
    expect(
      f.store.join(f.code, { id: 'third', name: 'Third' }).members.some((member) => member.id === 'third'),
    ).toBe(true);
    expect(codeOf(() => f.store.join(f.code, { id: 'fourth', name: 'Fourth' }, 'wrong-token'))).toBe(
      'ROOM_NOT_FOUND',
    );
    expect(JSON.stringify(f.get())).not.toContain(f.inviteToken);
  });
  it('simultaneous team claims have exactly one winner', async () => {
    const store = new LocalRoomStore(null);
    const created = store.create(host, settingsSchema.parse({}));
    store.join(created.room.code, guest, created.inviteToken);
    const results = await Promise.allSettled(
      [host, guest].map(async (user) =>
        store.action(created.room.code, user, act('claim', { teamId: 't1' })),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(store.get(created.room.code, host).teams.filter((t) => t.ownerId)).toHaveLength(1);
  });
  it('simultaneous same-price bids accept one position only', async () => {
    const f = fixture();
    f.store.action(f.code, host, act('start'));
    const results = await Promise.allSettled(
      [host, guest].map(async (user) => f.store.action(f.code, user, bid(f.get()))),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(f.get().history.filter((e) => e.type === 'bid')).toHaveLength(1);
  });
  it('rejects bids above budget while reserving money for the minimum squad', () => {
    const f = fixture({ budget: 200, minSquad: 2 });
    f.store.action(f.code, host, act('start'));
    let room = f.get();
    room.currentBid = 190;
    room.leadingTeamId = 't2';
    expect(codeOf(() => applyAction(room, host.id, bid(room, 200), f.now()))).toBe('INSUFFICIENT_BUDGET');
  });
  it('rejects a bid at the exact deadline even before the settlement sweep', () => {
    const f = fixture();
    const room = f.store.action(f.code, host, act('start'));
    expect(codeOf(() => applyAction(room, host.id, bid(room), room.deadline!))).toBe('TOO_LATE');
  });
  it('cannot bid on another team, bid as spectator or use host controls', () => {
    const f = fixture();
    f.store.join(f.code, { id: 'spectator', name: 'Spectator' }, f.inviteToken);
    f.store.action(f.code, host, act('start'));
    expect(codeOf(() => f.store.action(f.code, { id: 'spectator', name: 'Spectator' }, bid(f.get())))).toBe(
      'NO_TEAM',
    );
    expect(codeOf(() => f.store.action(f.code, guest, act('pause')))).toBe('HOST_ONLY');
  });
  it('refresh reads the same confirmed bid and deadline', () => {
    const f = fixture();
    f.store.action(f.code, host, act('start'));
    const accepted = f.store.action(f.code, guest, bid(f.get()));
    expect(f.store.get(f.code, guest).currentBid).toBe(accepted.currentBid);
    expect(f.store.get(f.code, guest).deadline).toBe(accepted.deadline);
  });
  it('participant reconnect keeps claimed team and squad', () => {
    const f = fixture();
    f.advance(11000);
    expect(f.get().members.find((m) => m.id === guest.id)?.connected).toBe(false);
    const returned = f.store.get(f.code, guest, true);
    expect(returned.members.find((m) => m.id === guest.id)?.connected).toBe(true);
    expect(returned.teams[1]!.ownerId).toBe(guest.id);
  });
  it('host disconnection pauses and resume retains remaining time', () => {
    const f = fixture();
    f.store.action(f.code, host, act('start'));
    f.advance(11000);
    const paused = f.get();
    expect(paused.status).toBe('PAUSED');
    expect(paused.pausedRemaining).toBe(20000);
    f.advance(50000);
    f.store.get(f.code, host, true);
    const resumed = f.store.action(f.code, host, act('resume'));
    expect(resumed.deadline).toBe(f.now() + 20000);
  });
  it('host already disconnected during a result cannot leave the next lot running', () => {
    const f = fixture({ timerSeconds: 10, autoAdvance: true, resultSeconds: 20 });
    f.store.action(f.code, host, act('start'));
    f.advance(5000);
    f.store.get(f.code, host, true);
    f.advance(10000);
    expect(f.get().status).toBe('RESULT');
    f.advance(1001);
    expect(f.get().members[0]!.connected).toBe(false);
    f.advance(20000);
    expect(f.get().status).toBe('PAUSED');
    expect(f.get().currentPlayerIndex).toBe(1);
  });
  it('no bids yields an unsold result', () => {
    const f = fixture();
    let room = f.store.action(f.code, host, act('start'));
    settle(room, room.deadline!);
    expect(room.status).toBe('RESULT');
    expect(room.players[0]!.status).toBe('unsold');
    expect(room.teams[0]!.budget).toBe(room.settings.budget);
  });
  it('sale settles squad and budget atomically and repeated settlement is a no-op', () => {
    const f = fixture();
    f.store.action(f.code, host, act('start'));
    const room = f.store.action(f.code, guest, bid(f.get()));
    settle(room, room.deadline!);
    const state = JSON.stringify(room);
    settle(room, f.now() + 90000);
    expect(JSON.stringify(room)).toBe(state);
    expect(room.teams[1]!.squad).toEqual([{ playerId: 'p1', price: 100 }]);
    expect(room.teams[1]!.budget).toBe(room.settings.budget - 100);
  });
  it('idempotent repeated clicks never add a second bid', () => {
    const f = fixture();
    f.store.action(f.code, host, act('start'));
    const intent = bid(f.get());
    f.store.action(f.code, guest, intent);
    f.store.action(f.code, guest, intent);
    expect(f.get().history.filter((e) => e.type === 'bid')).toHaveLength(1);
    expect(codeOf(() => f.store.action(f.code, guest, { ...intent, amount: 200 } as Action))).toBe(
      'ID_REUSED',
    );
  });
  it('separate rooms never share state', () => {
    const f = fixture();
    const other = f.store.create(host, settingsSchema.parse({}));
    f.store.action(f.code, host, act('start'));
    f.store.action(f.code, guest, bid(f.get()));
    expect(f.store.get(other.room.code, host).currentBid).toBe(0);
    expect(f.store.get(other.room.code, host).status).toBe('WAITING');
  });
  it('20 participants submitting 200 competing bid intents preserve one accepted opening position', async () => {
    const f = fixture({ teamCount: 8 });
    const users = [
      host,
      guest,
      ...Array.from({ length: 18 }, (_, i) => ({ id: `user${i}`, name: `Fan ${i}` })),
    ];
    for (const user of users.slice(2)) f.store.join(f.code, user, f.inviteToken);
    for (let i = 2; i < 8; i++) f.store.action(f.code, users[i]!, act('claim', { teamId: `t${i + 1}` }));
    f.store.action(f.code, host, act('start'));
    const results = await Promise.allSettled(
      Array.from({ length: 200 }, (_, i) =>
        Promise.resolve().then(() => f.store.action(f.code, users[i % 20]!, bid(f.get()))),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(f.get().members).toHaveLength(20);
    expect(f.get().currentBid).toBe(100);
  });
  // Injected fixed clock: the 10s host heartbeat must not pause rooms during this CPU-heavy isolation run.
  it('ten active rooms with 200 simulated users isolate 2000 competing requests', async () => {
    const store = new LocalRoomStore(null, () => 100000);
    const rooms = Array.from({ length: 10 }, (_, r) => {
      const users = Array.from({ length: 20 }, (_, i) => ({ id: `room${r}user${i}`, name: `Fan ${i}` }));
      const created = store.create(users[0]!, settingsSchema.parse({ teamCount: 8 }));
      for (const user of users.slice(1)) store.join(created.room.code, user, created.inviteToken);
      for (let i = 0; i < 8; i++)
        store.action(created.room.code, users[i]!, act('claim', { teamId: `t${i + 1}` }));
      store.action(created.room.code, users[0]!, act('start'));
      return { code: created.room.code, users };
    });
    const results = await Promise.allSettled(
      rooms.flatMap((room) =>
        Array.from({ length: 200 }, (_, i) =>
          Promise.resolve().then(() =>
            store.action(room.code, room.users[i % 20]!, act('bid', { playerId: 'p1', amount: 100 })),
          ),
        ),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    for (const room of rooms) {
      const state = store.get(room.code, room.users[0]!);
      expect(state.currentBid).toBe(100);
      expect(state.history.filter((e) => e.type === 'bid')).toHaveLength(1);
      expect(state.members).toHaveLength(20);
    }
  }, 60000);
  it('late bids extend a shared deadline and leading teams cannot bid against themselves', () => {
    const f = fixture();
    let room = f.store.action(f.code, host, act('start'));
    room = applyAction(room, host.id, bid(room), room.deadline! - 1000);
    expect(room.extensions).toBe(1);
    expect(room.deadline).toBe(f.now() + 39000);
    expect(codeOf(() => applyAction(room, host.id, bid(room, 110), f.now() + 29500))).toBe('ALREADY_LEADING');
  });
  it('late bids do not extend the timer when lateExtension is disabled', () => {
    const f = fixture({ lateExtension: false });
    const started = f.store.action(f.code, host, act('start'));
    const deadline = started.deadline!;
    const room = applyAction(started, host.id, bid(started), deadline - 1000);
    expect(room.currentBid).toBe(100);
    expect(room.extensions).toBe(0);
    expect(room.deadline).toBe(deadline);
  });
  it('bids before the deadline are still accepted when lateExtension is disabled', () => {
    const f = fixture({ lateExtension: false });
    const started = f.store.action(f.code, host, act('start'));
    const deadline = started.deadline!;
    const room = applyAction(started, host.id, bid(started), deadline - 15000);
    expect(room.currentBid).toBe(100);
    expect(room.extensions).toBe(0);
    expect(room.deadline).toBe(deadline);
  });
  it('late bids still extend the timer under the default lateExtension setting', () => {
    const f = fixture();
    const started = f.store.action(f.code, host, act('start'));
    const deadline = started.deadline!;
    const room = applyAction(started, host.id, bid(started), deadline - 1000);
    expect(room.currentBid).toBe(100);
    expect(room.extensions).toBe(1);
    expect(room.deadline).toBe(deadline - 1000 + 10000);
  });
  it('full squads and overseas limits are enforced', () => {
    const f = fixture({ maxOverseas: 0 });
    let room = f.store.action(f.code, host, act('start'));
    room.players[0]!.overseas = true;
    expect(codeOf(() => applyAction(room, host.id, bid(room), f.now()))).toBe('OVERSEAS_LIMIT');
    room.players[0]!.overseas = false;
    room.teams[0]!.squad = Array.from({ length: room.settings.maxSquad }, (_, i) => ({
      playerId: `existing${i}`,
      price: 5,
    }));
    expect(codeOf(() => applyAction(room, host.id, bid(room), f.now()))).toBe('SQUAD_FULL');
  });
  it('restart recovers accepted bids and completed private results from durable storage', () => {
    const dir = mkdtempSync(join(tmpdir(), 'auctionarena-test-'));
    try {
      const path = join(dir, 'db.json');
      let now = 100000;
      let store = new LocalRoomStore(path, () => now);
      const created = store.create(host, settingsSchema.parse({}));
      store.join(created.room.code, guest, created.inviteToken);
      store.action(created.room.code, host, act('claim', { teamId: 't1' }));
      store.action(created.room.code, guest, act('claim', { teamId: 't2' }));
      store.action(created.room.code, host, act('start'));
      store.action(created.room.code, guest, bid(store.get(created.room.code, host)));
      store = new LocalRoomStore(path, () => now);
      expect(store.get(created.room.code, host).status).toBe('PAUSED');
      expect(store.get(created.room.code, host).currentBid).toBe(100);
      store.action(created.room.code, host, act('end'));
      store = new LocalRoomStore(path, () => now);
      const result = store.get(created.room.code, guest);
      expect(result.status).toBe('COMPLETED');
      expect(result.teams[1]!.squad).toHaveLength(1);
      expect(result.teams[1]!.budget).toBe(7900);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('HTTP authorization and contract', () => {
  it('fails closed if recovered budgets do not reconcile', () => {
    const dir = mkdtempSync(join(tmpdir(), 'auctionarena-corrupt-'));
    try {
      const path = join(dir, 'db.json');
      const store = new LocalRoomStore(path);
      const { room } = store.create(host, settingsSchema.parse({}));
      const db = JSON.parse(readFileSync(path, 'utf8'));
      db.rooms[room.code].room.teams[0].budget = -1;
      writeFileSync(path, JSON.stringify(db));
      expect(() => new LocalRoomStore(path)).toThrow('Budget invariant failed');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('local dev accounts are disabled unless explicitly enabled', async () => {
    const { app } = createApp(new LocalRoomStore(null), { localDevAuth: false });
    const response = await app.request('/api/dev/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Tester' }),
    });
    expect(response.status).toBe(403);
  });
  it('requires authentication, rejects foreign team payload and private read', async () => {
    const store = new LocalRoomStore(null);
    const { app } = createApp(store, { localDevAuth: true });
    expect((await app.request('/api/me')).status).toBe(401);
    const session = store.session('Tester');
    const headers = { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' };
    const created = await app.request('/api/rooms', {
      method: 'POST',
      headers,
      body: JSON.stringify(settingsForMode('quick')),
    });
    expect(created.status).toBe(201);
    const payload = (await created.json()) as { room: Room };
    const invalid = await app.request(`/api/rooms/${payload.room.code}/actions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: 'bad', type: 'bid', amount: 100, playerId: 'p1', teamId: 't2' }),
    });
    expect(invalid.status).toBe(400);
    const outsider = store.session('Outsider');
    const denied = await app.request(`/api/rooms/${payload.room.code}`, {
      headers: { Authorization: `Bearer ${outsider.token}` },
    });
    expect(denied.status).toBe(404);
  });
});
