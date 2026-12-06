import assert from 'node:assert/strict';

const sha256 = /^[a-f0-9]{64}$/;

export function reviewedPlayers(review, sourceHash, names, teams) {
  assert(review?.version === 1 && typeof review.policy === 'string' && review.policy.length > 0 &&
    sha256.test(review.policySha256) && sha256.test(review.blocklistSha256), 'Missing replay nickname review');
  assert(Object.hasOwn(review.matches ?? {},sourceHash), 'Roster has not been reviewed');
  const decisions = review.matches[sourceHash];
  const slots = Object.keys(teams);
  assert.equal(Object.keys(decisions).length,slots.length,'Nickname review does not cover the full roster');
  return Object.fromEntries(slots.map(slot => {
    const name = names[slot];
    const approved = decisions[slot];
    assert(typeof name === 'string' && typeof approved === 'boolean','Missing nickname review for a player');
    return [slot,{team:teams[slot],name:approved ? name : `玩家 #${Number(slot)+1}`,
      ...(approved ? {statsQueryable:true} : {})}];
  }));
}
