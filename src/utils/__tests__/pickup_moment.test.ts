import { expect, it } from 'vitest';
import { pickupMoment, SHIELD_SAVED_TEXT } from '../pickupMoment';

it('NEONDRIFT-T28 a shield that saves the car is its own moment, not a pickup', () => {
  expect(pickupMoment(false, true, 0)).toBe('shieldSave');
  expect(pickupMoment(true, true, 1)).toBe('shieldSave');
});

it('NEONDRIFT-T28 the shield-save toast reads SHIELD SAVED!', () => {
  expect(SHIELD_SAVED_TEXT).toBe('SHIELD SAVED!');
  expect(SHIELD_SAVED_TEXT.length).toBeLessThanOrEqual(20);
});

it('NEONDRIFT-T28 a powerup or a ramp with no shield save still plays the pickup chime', () => {
  expect(pickupMoment(true, false, 0)).toBe('pickup');
  expect(pickupMoment(false, false, 2)).toBe('pickup');
});

it('NEONDRIFT-T28 a frame with no pickup and no shield save plays nothing', () => {
  expect(pickupMoment(false, false, 0)).toBeNull();
});
