import { expect, type Page } from '@playwright/test';

export async function login(page: Page, name: string) {
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', { name: 'Continue locally' }).click();
}

export async function retainedRoom(page: Page, project: string) {
  const fixture = JSON.parse(process.env.AA_E2E_RETAINED_ROOMS!)[project];
  await page.goto('/');
  await page.evaluate(({ user, token }) => {
    localStorage.setItem('aa-user', JSON.stringify(user));
    localStorage.setItem('aa-token', token);
  }, fixture);
  await page.goto(`/?room=${fixture.code}`);
  await expect(page.getByRole('heading', { name: 'Browser auction' })).toBeVisible();
  return { code: String(fixture.code), invite: String(fixture.invite) };
}

export async function create(
  page: Page,
  options: {
    mode?: 'quick' | 'standard' | 'mega';
    teams?: number;
    timer?: number;
    spectators?: boolean;
  } = {},
) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an auction', exact: true }).click();
  await login(page, 'E2E Host');
  await expect(page.getByLabel('Room name', { exact: true })).toBeFocused();

  await page.getByLabel('Room name', { exact: true }).fill('Browser auction');
  if (options.mode) {
    const label = options.mode[0].toUpperCase() + options.mode.slice(1);
    await page
      .locator('.mode-picker')
      .getByRole('button', { name: new RegExp(label) })
      .click();
  }
  await page.getByLabel('Number of teams').fill(String(options.teams ?? 2));
  await page.getByLabel('Allow invited spectators after start').setChecked(options.spectators ?? true);
  await page.getByLabel('Automatically open the next player').uncheck();
  await page.getByRole('button', { name: 'Review settings' }).click();
  await expect(page.getByRole('heading', { name: 'Your arena, at a glance.' })).toBeFocused();
  await page.getByRole('button', { name: 'Create private auction' }).click();
  await expect(page.getByRole('heading', { name: 'Browser auction' })).toBeVisible();
  const code = new URL(page.url()).searchParams.get('room')!;
  const invite = await page.evaluate((code) => sessionStorage.getItem('invite-' + code), code);
  expect(invite).toBeTruthy();
  return { code, invite: invite! };
}

export async function join(page: Page, code: string, invite: string, name = 'E2E Guest', admitted = true) {
  await page.goto(`/?room=${code}&invite=${invite}`);
  // The header and the Overview plan panel may both offer "Sign in"; use the header.
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click();
  await login(page, name);
  const heading = page.getByRole('heading', { name: 'Browser auction' });
  const joinButton = page.getByRole('button', { name: 'Join private auction' });
  await joinButton.or(heading).first().waitFor({ state: 'visible', timeout: 20_000 });
  if (await joinButton.isVisible().catch(() => false)) {
    // The join form takes one field: a room code or a full invitation link.
    const link = `${new URL(page.url()).origin}/?room=${code}&invite=${invite}`;
    await page.getByLabel('Room code or invitation link').fill(link);
    await joinButton.click();
  }
  if (admitted) await expect(heading).toBeVisible();
}

export async function readRoom(page: Page, code: string) {
  return page.evaluate(async (code) => {
    const response = await fetch('/api/rooms/' + code, {
      headers: { Authorization: 'Bearer ' + localStorage.getItem('aa-token') },
    });
    return { status: response.status, body: await response.json() };
  }, code);
}

export function money(lakhs: number) {
  return lakhs >= 100 ? `₹${(lakhs / 100).toFixed(2)} Cr` : `₹${lakhs} L`;
}

/** New rooms start a seeded catalog plan, so the first lot varies. */
export async function currentLot(page: Page, code: string) {
  const room = (await readRoom(page, code)).body.room;
  return {
    room,
    lot: room.players[room.currentPlayerIndex] as { id: string; name: string; basePrice: number },
  };
}
