import { expect, it } from 'vitest';
import { OBJECTIVES } from '../constants';
import { objectiveDoneText } from '../objectiveDone';

it('NEONDRIFT-T25 every goal has a done line that reads as good news', () => {
  for (const { label, doneLabel } of OBJECTIVES) {
    expect(doneLabel).toBe(doneLabel.toUpperCase());
    expect(doneLabel.endsWith('!')).toBe(true);
    expect(doneLabel.length).toBeLessThanOrEqual(20);
    expect(doneLabel).not.toBe(label);
    expect(doneLabel.startsWith(label.split(' ')[0].toUpperCase())).toBe(false);
  }
});

it('NEONDRIFT-T25 objectiveDoneText finds a goal by its id or its label', () => {
  const collect = OBJECTIVES.find((goal) => goal.id === 'collect')!;
  expect(objectiveDoneText('collect')).toBe('POWERUPS COLLECTED!');
  expect(objectiveDoneText(collect.label)).toBe('POWERUPS COLLECTED!');
});

it('NEONDRIFT-T25 objectiveDoneText reads GOAL MET! for an unknown goal', () => {
  expect(objectiveDoneText('unknown')).toBe('GOAL MET!');
});
