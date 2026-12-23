import assert from 'node:assert/strict';
import test from 'node:test';
import { GameEngine } from '../src/game/GameEngine.js';
import { enact, newEngine, nominate, open, vote } from './helpers.js';

test('Policy Peek shows the top three cards and only its President can close it, once', () => {
  const e = newEngine(5);
  open(e).fascistPolicies = 2;
  assert.equal(enact(e, 'fascist').executiveAction, 'policy-peek');
  const president = e.getPresidentId();
  const peek = e.getPeekFor(president)!;
  assert.equal(peek.length, 3);
  assert.deepEqual(peek, open(e).drawPile.slice(-3).reverse());
  assert.equal(e.getPeekFor('P1' === president ? 'P2' : 'P1'), null);
  assert.equal(e.acknowledgePolicyPeek('P1' === president ? 'P2' : 'P1'), false);
  assert.equal(e.acknowledgePolicyPeek(president), true);
  e.advanceToNextRound();
  assert.equal(e.acknowledgePolicyPeek(e.getPresidentId()), false, 'not outside the power');
});

test('a President can only use the power the board gives them', () => {
  const e = newEngine(5);
  open(e).fascistPolicies = 2;
  enact(e, 'fascist'); // policy peek
  const president = e.getPresidentId();
  const target = e.getAlivePlayers().find((p) => p.id !== president)!.id;
  assert.equal(e.executePlayer(president, target), null);
  assert.equal(e.investigatePlayer(president, target), null);
  assert.equal(e.callSpecialElection(president, target), false);
});

test('three failed elections enact the top policy, ignore its power and forget term limits', () => {
  const e = newEngine(5);
  open(e).fascistPolicies = 2;
  for (let i = 0; i < 3; i++) {
    nominate(e);
    assert.equal(vote(e, 'nein').passed, false);
    if (i < 2) {
      assert.equal(e.checkChaos().chaos, false);
      e.advanceToNextRound();
    }
  }
  open(e).drawPile.push('fascist');
  assert.deepEqual(e.checkChaos(), { chaos: true, policy: 'fascist', slot: 3 });
  e.advanceToNextRound();
  assert.equal(e.getPhase(), 'chancellor-nomination');
  assert.equal(e.getPublicState().electionTracker, 0);
  assert.equal(e.getEligibleChancellorCandidates().length, 4);
});

test('the election tracker is reset by an enacted policy, not by a passed election', () => {
  const e = newEngine(7);
  open(e).electionTracker = 2;
  nominate(e);
  assert.equal(vote(e, 'ja').passed, true);
  assert.equal(e.getPublicState().electionTracker, 2);
  e.presidentDrawPolicies();
  e.presidentDiscard(0);
  e.chancellorEnact(0);
  assert.equal(e.getPublicState().electionTracker, 0);
});

test('an accepted veto advances the tracker and can cause chaos, which clears term limits', () => {
  const e = newEngine(7);
  open(e).fascistPolicies = 5;
  open(e).electionTracker = 2;
  nominate(e);
  vote(e, 'ja');
  e.presidentDrawPolicies();
  e.presidentDiscard(0);
  assert.equal(e.chancellorRequestVeto(), true);
  open(e).drawPile.push('liberal');
  const result = e.presidentRespondToVeto('accept');
  assert.equal(result?.chaos, true);
  assert.equal(result?.chaosPolicy, 'liberal');
  e.advanceToNextRound();
  assert.equal(e.getPublicState().players.some((p) => p.isTermLimited), false);
});

test('a refused veto cannot be asked again for the same agenda, but is available to the next one', () => {
  const e = newEngine(7);
  open(e).fascistPolicies = 5;
  nominate(e);
  vote(e, 'ja');
  assert.equal(e.presidentRespondToVeto('accept'), null, 'nothing to answer yet');
  open(e).drawPile.push('liberal', 'liberal', 'liberal');
  e.presidentDrawPolicies();
  e.presidentDiscard(0);
  assert.equal(e.chancellorRequestVeto(), true);
  assert.equal(e.presidentRespondToVeto('reject')?.accepted, false);
  assert.equal(e.canVeto, false);
  assert.equal(e.chancellorRequestVeto(), false);
  e.chancellorEnact(0);
  e.advanceToNextRound();
  nominate(e);
  vote(e, 'ja');
  e.presidentDrawPolicies();
  e.presidentDiscard(0);
  assert.equal(e.canVeto, true);
});

test('Hitler elected Chancellor wins only after three fascist policies', () => {
  for (const [policies, over] of [[2, false], [3, true]] as const) {
    let e: GameEngine;
    do e = newEngine(5);
    while (e.getPresidentId() === 'P0');
    open(e).fascistPolicies = policies;
    nominate(e, 'P0');
    vote(e, 'ja');
    assert.equal(e.isGameOver(), over);
  }
});

test('after a special election the presidency returns to the normal order', () => {
  const e = newEngine(7);
  open(e).fascistPolicies = 2;
  assert.equal(enact(e, 'fascist').executiveAction, 'special-election');
  const order = e.getPublicState().players.map((p) => p.id);
  const caller = order.indexOf(e.getPresidentId());
  const chosen = order[(caller + 3) % 7];
  assert.equal(e.callSpecialElection(order[caller], chosen), true);
  assert.equal(e.getPresidentId(), chosen);
  nominate(e);
  vote(e, 'nein');
  e.advanceToNextRound();
  assert.equal(e.getPresidentId(), order[(caller + 1) % 7]);
});

test('hands are private to whoever must act on them', () => {
  const e = newEngine(5);
  const chancellor = nominate(e);
  vote(e, 'ja');
  e.presidentDrawPolicies();
  const president = e.getPresidentId();
  for (const p of e.getAlivePlayers()) assert.equal(e.getHandFor(p.id)?.length, p.id === president ? 3 : undefined);
  for (const bad of [-1, 3, 0.5, NaN, undefined]) assert.equal(e.presidentDiscard(bad as number), null);
  e.presidentDiscard(1);
  for (const p of e.getAlivePlayers()) assert.equal(e.getHandFor(p.id)?.length, p.id === chancellor ? 2 : undefined);
});

test('random games of every size always finish, never lose a card and never get stuck', () => {
  const pick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)];
  for (let game = 0; game < 300; game++) {
    const e = newEngine(5 + (game % 6));
    let steps = 0;
    while (!e.isGameOver()) {
      assert.ok(++steps < 2000, `stuck in ${e.getPhase()}`);
      const s = e.getPublicState();
      const president = e.getPresidentId();
      const inPlay = (e.getHandFor(president)?.length ?? 0) + (e.getHandFor(e.getChancellorId() ?? '')?.length ?? 0);
      if (s.phase !== 'veto-requested') {
        assert.equal(s.drawPileCount + s.discardPileCount + s.liberalPolicies + s.fascistPolicies + inPlay, 17);
      }
      assert.ok(e.isPlayerAlive(president));
      const others = s.players.filter((p) => p.isAlive && p.id !== president).map((p) => p.id);
      switch (s.phase) {
        case 'chancellor-nomination': {
          const eligible = e.getEligibleChancellorCandidates();
          const shown = s.players.filter((p) => p.isAlive && !p.isPresident && !p.isTermLimited).map((p) => p.id);
          assert.deepEqual(eligible, shown, 'the board shows exactly who may be nominated');
          assert.ok(eligible.length > 0, 'somebody can always be nominated');
          e.nominateChancellor(president, pick(eligible));
          break;
        }
        case 'election': {
          for (const p of e.getAlivePlayers()) e.castVote(p.id, Math.random() < 0.55 ? 'ja' : 'nein');
          if (e.resolveElection().passed) {
            if (!e.isGameOver()) e.presidentDrawPolicies();
          } else {
            e.checkChaos();
            if (!e.isGameOver()) e.advanceToNextRound();
          }
          break;
        }
        case 'legislative-president':
          assert.ok(e.presidentDiscard(pick([0, 1, 2])));
          break;
        case 'legislative-chancellor': {
          if (e.canVeto && Math.random() < 0.5) {
            e.chancellorRequestVeto();
            break;
          }
          const result = e.chancellorEnact(pick([0, 1]))!;
          if (!e.isGameOver() && result.executiveAction === 'none') e.advanceToNextRound();
          break;
        }
        case 'veto-requested': {
          const result = e.presidentRespondToVeto(pick(['accept', 'reject'] as const))!;
          if (result.accepted && !e.isGameOver()) e.advanceToNextRound();
          break;
        }
        case 'executive-action':
          if (s.executiveAction === 'special-election') {
            assert.ok(e.callSpecialElection(president, pick(others)));
            break;
          }
          if (s.executiveAction === 'execution') assert.ok(e.executePlayer(president, pick(others)));
          else if (s.executiveAction === 'policy-peek') assert.ok(e.acknowledgePolicyPeek(president));
          else {
            const targets = s.players.filter((p) => p.isAlive && !p.isPresident && !p.hasBeenInvestigated);
            assert.ok(e.investigatePlayer(president, pick(targets).id));
          }
          if (!e.isGameOver()) e.advanceToNextRound();
          break;
        default:
          assert.fail(`unexpected phase ${s.phase}`);
      }
    }
    assert.ok(e.getGameOverPayload());
  }
});
