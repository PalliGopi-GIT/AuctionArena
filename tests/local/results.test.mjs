import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveAuctionResults } from '../../packages/results/src/index.ts';
import { createRoom } from '../../packages/engine/src/index.ts';

const settings = {
  name: 'Finals',
  teamCount: 3,
  budget: 8000,
  minSquad: 2,
  maxSquad: 8,
  maxOverseas: 4,
  timerSeconds: 30,
  lateExtension: true,
  bidIncrement: 10,
  autoAdvance: false,
  resultSeconds: 5,
  spectators: true,
};
function fixture() {
  const room = createRoom('RESULT', { id: 'host', name: 'Host' }, settings, 100000);
  room.members.push({ id: 'guest', name: 'Guest', ready: false, connected: true, lastSeen: 100000 });
  room.teams[0].ownerId = 'host';
  room.teams[1].ownerId = 'guest';
  room.status = 'COMPLETED';
  return room;
}
function purchase(room, index, teamIndex, price) {
  const player = room.players[index],
    team = room.teams[teamIndex];
  Object.assign(player, { status: 'sold', soldTo: team.id, soldPrice: price });
  team.squad.push({ playerId: player.id, price });
  team.budget -= price;
}

test('results distinguish sold, unsold and never-auctioned players', () => {
  const room = fixture();
  purchase(room, 0, 0, 200);
  room.players[1].status = 'unsold';
  const result = deriveAuctionResults(room);
  assert.equal(result.sold.length, 1);
  assert.equal(result.unsold.length, 1);
  assert.equal(result.unauctioned.length, 22);
  assert.equal(result.totalSpent, 200);
  assert.equal(result.totalRemaining, 23800);
  assert.equal(result.participatingTeams, 2);
});
test('results show every tied highest sale and spending team', () => {
  const room = fixture();
  purchase(room, 0, 0, 200);
  purchase(room, 1, 1, 200);
  const result = deriveAuctionResults(room);
  assert.equal(result.highestPrice, 200);
  assert.deepEqual(
    result.highestSales.map((p) => p.id),
    ['p1', 'p2'],
  );
  assert.deepEqual(
    result.highestSpendingTeams.map((t) => t.team.id),
    ['t1', 't2'],
  );
  assert.equal(result.highestSpend, 200);
});
test('zero purchases do not name all teams highest spenders', () => {
  const result = deriveAuctionResults(fixture());
  assert.equal(result.highestPrice, 0);
  assert.equal(result.highestSpend, 0);
  assert.deepEqual(result.highestSales, []);
  assert.deepEqual(result.highestSpendingTeams, []);
  assert.equal(result.totalSpent, 0);
});
test('squad summary keeps purchase prices, roles, countries, owner and budget exact', () => {
  const room = fixture();
  purchase(room, 0, 0, 200);
  purchase(room, 2, 0, 75);
  const team = deriveAuctionResults(room).teams[0];
  assert.equal(team.ownerName, 'Host');
  assert.equal(team.startingBudget, 8000);
  assert.equal(team.spent, 275);
  assert.equal(team.remainingBudget, 7725);
  assert.equal(team.budgetReconciles, true);
  assert.deepEqual(team.roles, { Batter: 1, Bowler: 0, 'All-rounder': 1, Wicketkeeper: 0 });
  assert.deepEqual(team.nationalities, [
    { country: 'Australia', count: 1 },
    { country: 'India', count: 1 },
  ]);
  assert.equal(team.localCount, 1);
  assert.equal(team.overseasCount, 1);
  assert.equal(team.minimumMissing, 0);
  assert.equal(team.remainingSlots, 6);
  assert.deepEqual(
    team.lineup.map((p) => p.price),
    [200, 75],
  );
});
test('minimum requirements remain visible and unclaimed owners remain explicit', () => {
  const room = fixture();
  purchase(room, 0, 0, 100);
  const result = deriveAuctionResults(room);
  assert.equal(result.teams[0].minimumMissing, 1);
  assert.equal(result.teams[1].minimumMissing, 2);
  assert.equal(result.teams[2].ownerName, 'Unclaimed');
});
test('closed waiting room has no false unsold outcomes', () => {
  const room = fixture();
  room.status = 'CLOSED';
  const result = deriveAuctionResults(room);
  assert.equal(result.unsold.length, 0);
  assert.equal(result.unauctioned.length, 24);
  assert.equal(result.sold.length, 0);
});
test('results derivation leaves confirmed room state untouched', () => {
  const room = fixture();
  purchase(room, 1, 0, 50);
  purchase(room, 0, 1, 100);
  const before = JSON.stringify(room);
  deriveAuctionResults(room);
  assert.equal(JSON.stringify(room), before);
});
test('missing player details and inconsistent budgets are explicit', () => {
  const room = fixture();
  room.teams[0].squad.push({ playerId: 'missing', price: 100 });
  const team = deriveAuctionResults(room).teams[0];
  assert.equal(team.missingPlayerDetails, 1);
  assert.equal(team.lineup[0].player, undefined);
  assert.equal(team.budgetReconciles, false);
  assert.equal(team.localCount + team.overseasCount, 0);
  assert.deepEqual(team.nationalities, []);
});
