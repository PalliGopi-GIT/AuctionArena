import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { createWorkerApp } from '../../apps/api/src/worker/app';
import {
  RoomDurableObject,
  type DurableObjectStateLike,
  type DoStorage,
} from '../../apps/api/src/worker/room-do';
import { settingsForMode } from '../../packages/shared/src/index';
import type {
  DurableObjectIdLike,
  DurableObjectNamespaceLike,
  DurableObjectStubLike,
  IdentityVerifier,
  WorkerEnv,
} from '../../apps/api/src/worker/types';
import type { SqlDriver, SqlValue } from '../../packages/storage/src/port';

/**
 * The uniqueness rule only guards PATCH /api/me. Two Clerk users who already
 * carry the same verified name must still sign in, join one room and play.
 */
function fakeState(): DurableObjectStateLike {
  const db = new DatabaseSync(':memory:');
  const storage: DoStorage = {
    sql: {
      exec: (query: string, ...bindings: SqlValue[]) => {
        if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
          return { toArray: () => db.prepare(query).all(...bindings) as Record<string, SqlValue>[] };
        }
        db.prepare(query).run(...bindings);
        return { toArray: () => [] };
      },
    },
    transactionSync: (callback) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const value = callback();
        db.exec('COMMIT');
        return value;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    setAlarm: async () => {},
    deleteAlarm: async () => {},
    getAlarm: async () => null,
    deleteAll: async () => {
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        .all() as { name: string }[];
      for (const table of tables) db.exec(`DROP TABLE "${table.name}"`);
    },
  };
  return {
    storage,
    acceptWebSocket: () => {},
    getWebSockets: () => [],
    blockConcurrencyWhile: (callback) => callback(),
  };
}

class TestRoom extends RoomDurableObject {
  protected upgradeResponse(client: { readyState: number }): Response {
    return { status: 101, webSocket: client } as unknown as Response;
  }
}

const SHARED = 'Same Captain';
const verify: IdentityVerifier = async (token) => {
  if (token === 'first') return { id: 'user_first', name: SHARED };
  if (token === 'second') return { id: 'user_second', name: SHARED };
  throw new Error('invalid');
};
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('Worker shared display names', () => {
  it('lets two users with the same verified name sign in, join and play', async () => {
    const rooms = new Map<string, TestRoom>();
    let allocated = 0;
    const codes = ['AB12CD'];
    const ROOM: DurableObjectNamespaceLike = {
      idFromName: (name: string): DurableObjectIdLike => ({ toString: () => name }),
      get: (id: DurableObjectIdLike): DurableObjectStubLike => {
        const name = id.toString();
        let room = rooms.get(name);
        if (!room) {
          room = new TestRoom(fakeState() as never, {});
          rooms.set(name, room);
        }
        const current = room;
        return { fetch: (request: Request) => current.fetch(request) };
      },
    };
    const directoryCalls: string[] = [];
    const DIRECTORY: DurableObjectNamespaceLike = {
      idFromName: (name: string) => ({ toString: () => name }),
      get: () => ({
        fetch: async (request: Request) => {
          const path = new URL(request.url).pathname;
          directoryCalls.push(path);
          if (path.endsWith('/deleted')) return Response.json({ deleted: false });
          if (path.endsWith('/rooms')) return Response.json({ rooms: [] });
          return Response.json({ code: 'UNEXPECTED', message: path }, { status: 500 });
        },
      }),
    };
    const env: WorkerEnv = {
      ROOM,
      ASSETS: { fetch: async () => new Response('asset') },
      DIRECTORY,
      CLERK_JWT_KEY: 'test-key',
      WS_TICKET_SECRET: 'test-secret',
    };
    const app = createWorkerApp({ verify, generateCode: () => codes[allocated++] ?? 'ZZZZZZ' });

    const signedIn = await Promise.all(
      ['first', 'second'].map((token) => app.request('/api/me', { headers: auth(token) }, env)),
    );
    for (const response of signedIn) {
      expect(response.status).toBe(200);
      expect((await response.json()).user.name).toBe(SHARED);
    }
    expect(directoryCalls.some((path) => path.endsWith('/profile-name'))).toBe(false);

    const created = await app.request(
      '/api/rooms',
      {
        method: 'POST',
        headers: { ...auth('first'), 'Content-Type': 'application/json' },
        body: JSON.stringify(settingsForMode('quick', { teamCount: 2 })),
      },
      env,
    );
    expect(created.status).toBe(201);
    const { room: lobby, inviteToken } = (await created.json()) as {
      room: { code: string };
      inviteToken: string;
    };
    const code = lobby.code;

    const joined = await app.request(
      `/api/rooms/${code}/join`,
      {
        method: 'POST',
        headers: { ...auth('second'), 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteToken }),
      },
      env,
    );
    expect(joined.status).toBe(200);
    const members = (await joined.json()).room.members as { id: string; name: string }[];
    expect(members.map((member) => member.id)).toEqual(['user_first', 'user_second']);
    expect(members.map((member) => member.name)).toEqual([SHARED, SHARED]);

    const act = (token: string, body: Record<string, unknown>) =>
      app.request(
        `/api/rooms/${code}/actions`,
        {
          method: 'POST',
          headers: { ...auth(token), 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: crypto.randomUUID(), ...body }),
        },
        env,
      );
    for (const [token, teamId] of [
      ['first', 't1'],
      ['second', 't2'],
    ] as const) {
      expect((await act(token, { type: 'claim', teamId })).status).toBe(200);
    }
    const started = await act('first', { type: 'start' });
    expect(started.status).toBe(200);
    const live = (await started.json()).room;
    expect(live.status).toBe('LIVE');
    const lot = live.players[live.currentPlayerIndex] as { id: string; basePrice: number };
    const bid = await act('second', {
      type: 'bid',
      playerId: lot.id,
      amount: lot.basePrice,
      expectedVersion: live.version,
    });
    expect(bid.status).toBe(200);
    const afterBid = (await bid.json()).room;
    expect(afterBid.currentBid).toBe(lot.basePrice);
    expect(afterBid.leadingTeamId).toBe('t2');
    expect(directoryCalls.some((path) => path.endsWith('/profile-name'))).toBe(false);
  });
});
