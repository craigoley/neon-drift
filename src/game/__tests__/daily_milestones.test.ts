import { expect, it } from 'vitest';
import { MILESTONES, SLALOM, TIMESTEP } from '../../utils/constants';
import { usDistance } from '../../utils/units';
import { createGameState, GameMode, startRun, update } from '../GameState';
import { createIntent } from '../Input';
import { createScoreState, integrateScore } from '../Scoring';

it('NEONDRIFT-T60 a Daily milestone names the distance and promises no points', () => {
  const game = createGameState();
  startRun(game, game.handling, game.startBiome, game.seed, game.scoring, GameMode.DailySlalom);

  for (const milestone of MILESTONES) {
    game.distance = milestone.distance - SLALOM.constantSpeed * TIMESTEP / 2;
    const before = game.slalomScore.score;

    update(game, createIntent(), TIMESTEP);

    const distance = usDistance(milestone.distance);
    expect(game.lastEvents.milestone).toBe(milestone.id === 'm5000' ? `${distance} — LEGEND` : `${distance}!`);
    expect(game.slalomScore.score).toBe(before);
  }
});

it('NEONDRIFT-T60 a Classic milestone still names its points and pays them', () => {
  const milestone = MILESTONES[0];
  const { reward } = milestone;
  if (reward.kind !== 'score') throw new Error('Expected the first milestone to award points');

  const game = createGameState();
  startRun(game);
  game.distance = milestone.distance - game.vehicle.speed * TIMESTEP / 2;

  update(game, createIntent(), TIMESTEP);

  const drivingScore = integrateScore(createScoreState(), game.vehicle.speed, TIMESTEP).score;
  expect(game.lastEvents.milestone).toBe(milestone.label);
  expect(game.score.score).toBe(drivingScore + reward.amount);
});
