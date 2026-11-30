import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Never open the developer's .data/auctionarena.json during browser tests.
const directory = mkdtempSync(join(tmpdir(), 'auctionarena-e2e-'));
process.env.DATA_FILE = join(directory, 'rooms.json');
process.env.LOCAL_DEV_AUTH = 'true';
process.env.CLERK_SECRET_KEY = '';
process.env.CLERK_JWT_KEY = '';
process.env.CLERK_WEBHOOK_SIGNING_SECRET = '';
process.env.CLERK_INSTANCE_ID = '';
process.env.API_PORT = '3101';
process.env.ALLOWED_ORIGINS = 'http://127.0.0.1:5273';
process.on('exit', () => rmSync(directory, { recursive: true, force: true }));
process.on('SIGTERM', () => process.exit(0));
process.on('message', (message) => {
  if (message === 'shutdown') process.exit(0);
});
process.on('disconnect', () => process.exit(0));
// Exercise upgrades of pre-mode rooms using only this run's isolated database.
const { LocalRoomStore } = await import('../apps/realtime/src/store.ts');
const { settingsSchema } = await import('../packages/shared/src/index.ts');
const fixtureStore = new LocalRoomStore(process.env.DATA_FILE);
const fixtures = {};
for (const project of ['desktop', 'mobile']) {
  const session = fixtureStore.session('E2E Host');
  const { room, inviteToken } = fixtureStore.create(
    session.user,
    settingsSchema.parse({
      name: 'Browser auction',
      teamCount: 2,
      budget: 200,
      minSquad: 1,
      maxSquad: 8,
      maxOverseas: 2,
      timerSeconds: 15,
      autoAdvance: false,
      resultSeconds: 5,
    }),
  );
  fixtures[project] = { ...session, code: room.code, invite: inviteToken };
}
process.send?.({ type: 'retained-rooms', fixtures });
await import('../apps/api/src/index.ts');
