import { describe, expect, it } from 'vitest';
import { endAuctionConfirmation } from '../../apps/web/src/end-auction-confirmation';
import { createRoom } from '../../packages/engine/src/index';
import { settingsSchema } from '../../packages/shared/src/index';
import { money, type Room } from '../../packages/shared/src/domain';

function roomAt(status: Room['status']) {
  const room = createRoom(
    'ENDTEST',
    { id: 'host', name: 'Host' },
    settingsSchema.parse({ teamCount: 2, minSquad: 1, maxSquad: 2 }),
    100000,
  );
  room.status = status;
  room.currentPlayerIndex = 0;
  room.players[0]!.status = 'open';
  return room;
}

describe('end auction confirmation', () => {
  it('closes a waiting room without naming a lot', () => {
    expect(endAuctionConfirmation(roomAt('WAITING'))).toContain(
      'closes the room before any player is auctioned',
    );
  });

  it('names the player, leading team and price for a live lot', () => {
    const room = roomAt('LIVE');
    const player = room.players[0]!;
    const lead = room.teams[0]!;
    room.leadingTeamId = lead.id;
    room.currentBid = 120;
    expect(endAuctionConfirmation(room)).toContain(
      `${player.name} will be sold to ${lead.name} for ${money(120)}`,
    );
  });

  it('keeps naming the settled lot while paused', () => {
    const room = roomAt('PAUSED');
    const player = room.players[0]!;
    const lead = room.teams[1]!;
    room.leadingTeamId = lead.id;
    room.currentBid = 80;
    expect(endAuctionConfirmation(room)).toContain(
      `${player.name} will be sold to ${lead.name} for ${money(80)}`,
    );
  });

  it('says an unbid live lot will go unsold', () => {
    const room = roomAt('LIVE');
    const player = room.players[0]!;
    room.leadingTeamId = null;
    room.currentBid = 0;
    const copy = endAuctionConfirmation(room);
    expect(copy).toContain(player.name);
    expect(copy).toContain('go unsold');
  });

  it('finishes without naming a lot after results exist', () => {
    const room = roomAt('RESULT');
    const copy = endAuctionConfirmation(room);
    expect(copy).toContain('finishes the auction');
    expect(copy).not.toContain(room.players[0]!.name);
  });
});
