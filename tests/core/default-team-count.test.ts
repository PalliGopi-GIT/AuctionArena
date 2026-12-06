import { describe, expect, it } from 'vitest';
import { auctionModeRules, auctionModes, settingsForMode } from '../../packages/shared/src/domain';
import { settingsSchema } from '../../packages/shared/src/index';

/**
 * New auctions default to 10 teams. The frontend create form seeds itself from
 * settingsForMode and the API fills omitted fields through settingsSchema, so
 * both defaults must agree or the form and the stored room would disagree.
 */
describe('default team count', () => {
  it('is 10 for every mode in both the frontend preset and the backend schema', () => {
    for (const mode of auctionModes) {
      expect(settingsForMode(mode).teamCount, `settingsForMode(${mode})`).toBe(10);
      const parsed = settingsSchema.parse({ ...settingsForMode(mode), teamCount: undefined });
      expect(parsed.teamCount, `settingsSchema(${mode})`).toBe(10);
    }
  });

  it('is 10 when the backend receives no team count at all', () => {
    expect(settingsSchema.parse({ name: 'No team count supplied' }).teamCount).toBe(10);
  });

  it('accepts the default for every mode, including the tightest pool', () => {
    for (const mode of auctionModes) {
      const rules = auctionModeRules[mode];
      expect(10 * rules.squad, `${mode} pool must cover 10 squads`).toBeLessThanOrEqual(rules.players);
      const result = settingsSchema.safeParse(settingsForMode(mode));
      expect(result.success, `${mode}: ${result.success ? '' : result.error.issues[0]?.message}`).toBe(true);
    }
  });

  it('keeps every team option from 2 to 10 selectable in every mode', () => {
    for (const mode of auctionModes) {
      for (let teamCount = 2; teamCount <= 10; teamCount++) {
        const result = settingsSchema.safeParse(settingsForMode(mode, { teamCount }));
        expect(result.success, `${mode} with ${teamCount} teams`).toBe(true);
      }
    }
  });

  it('still rejects team counts outside the supported range', () => {
    expect(settingsSchema.safeParse(settingsForMode('standard', { teamCount: 1 })).success).toBe(false);
    expect(settingsSchema.safeParse(settingsForMode('standard', { teamCount: 11 })).success).toBe(false);
  });

  it('lets an explicit override win over the default', () => {
    expect(settingsForMode('standard', { teamCount: 4 }).teamCount).toBe(4);
  });

  it('does not rewrite a stored room that was created with fewer teams', () => {
    // A room keeps whatever it saved; only new defaults change.
    const stored = settingsSchema.parse({ ...settingsForMode('standard'), teamCount: 2 });
    expect(stored.teamCount).toBe(2);
  });
});
