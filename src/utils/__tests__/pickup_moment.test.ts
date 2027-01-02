import { expect, it } from 'vitest';
import { PowerupKind } from '../constants';
import { boostCount, pickupMoment, SHIELD_SAVED_TEXT } from '../pickupMoment';

it('NEONDRIFT-T28 a shield that saves the car is its own moment, not a pickup', () => {
  expect(pickupMoment(false, true, 0)).toBe('shieldSave');
  expect(pickupMoment(true, true, 1)).toBe('shieldSave');
});

it('NEONDRIFT-T28 the shield-save toast reads SHIELD SAVED!', () => {
  expect(SHIELD_SAVED_TEXT).toBe('SHIELD SAVED!');
  expect(SHIELD_SAVED_TEXT.length).toBeLessThanOrEqual(20);
});

it('NEONDRIFT-T136 a collected powerup still plays the pickup chime', () => {
  expect(pickupMoment(true, false, 0)).toBe('pickup');
});

it('NEONDRIFT-T28 a frame with no pickup and no shield save plays nothing', () => {
  expect(pickupMoment(false, false, 0)).toBeNull();
});

it('NEONDRIFT-T136 a ramp, and an arrow in a race, count as a boost', () => {
  const ramp = boostCount(1, null, false);
  const raceArrow = boostCount(0, PowerupKind.ScoreBoost, true);
  const soloArrow = boostCount(0, PowerupKind.ScoreBoost, false);
  expect(ramp).toBe(1);
  expect(raceArrow).toBe(1);
  expect(soloArrow).toBe(0);
  expect(boostCount(2, PowerupKind.ScoreBoost, true)).toBe(3);
  expect(boostCount(0, PowerupKind.Shield, true)).toBe(0);
  expect(boostCount(0, null, true)).toBe(0);

  expect(pickupMoment(false, false, ramp)).toBe('boost');
  expect(pickupMoment(true, false, raceArrow)).toBe('boost');
  expect(pickupMoment(true, false, soloArrow)).toBe('pickup');
  expect(pickupMoment(false, true, ramp)).toBe('shieldSave');
});
