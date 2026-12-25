import { money, type Room } from '../../../packages/shared/src/domain';

/** Confirmation copy for the host's End auction dialog, naming what the action settles. */
export function endAuctionConfirmation(room: Room): string {
  if (room.status === 'WAITING') {
    return 'This closes the room before any player is auctioned. No team or player results will be created.';
  }
  if (room.status === 'LIVE' || room.status === 'PAUSED') {
    const player = room.players[room.currentPlayerIndex];
    const lead = room.teams.find((team) => team.id === room.leadingTeamId);
    if (player?.status === 'open' && lead && room.currentBid > 0) {
      return `This stops bidding and preserves completed sales. ${player.name} will be sold to ${lead.name} for ${money(room.currentBid)} at its current price. Everyone will see the auction has ended.`;
    }
    if (player?.status === 'open') {
      return `This stops bidding and preserves completed sales. ${player.name} has no accepted bid and will go unsold. Everyone will see the auction has ended.`;
    }
  }
  return 'This finishes the auction and preserves completed sales. Everyone will see the auction has ended.';
}
