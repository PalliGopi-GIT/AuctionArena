import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assetManifest, catalog } from '../../packages/catalog/src/index';

/**
 * The catalog and the asset manifest are generated separately. A stale catalog
 * used to mark 21 identical SVG silhouettes as bundled photos, so the UI
 * requested files that were never produced. Keep the two artifacts aligned.
 */
describe('catalog asset metadata', () => {
  it('matches the asset manifest and only links bundled files that exist', () => {
    expect(catalog.players).toHaveLength(250);
    expect(assetManifest.missing).toHaveLength(5);
    expect(assetManifest.unconverted).toHaveLength(21);
    expect(assetManifest.missing.sort()).toEqual(['P086', 'P161', 'P214', 'P216', 'P227']);
    for (const player of catalog.players) {
      const asset = assetManifest.players[player.id];
      expect(asset, player.id).toBeDefined();
      expect(player.imageStatus, player.id).toBe(asset.status);
      expect(player.image, player.id).toBe(asset.status === 'bundled' ? asset.path : null);
      if (asset.status === 'bundled') {
        expect(asset.path, player.id).toBe(`/assets/players/${player.id}.webp`);
        expect(existsSync(join(process.cwd(), 'public', asset.path!)), player.id).toBe(true);
      }
    }
    for (const id of assetManifest.unconverted)
      expect(catalog.players.find((player) => player.id === id)?.imageStatus, id).toBe('unconverted');
    for (const id of assetManifest.missing)
      expect(catalog.players.find((player) => player.id === id)?.imageStatus, id).toBe('missing');
  });
});
