// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { mountBotRaceUI } from '../BotRaceUI';
import { mountMpRaceUI } from '../MpRaceUI';
import { RaceHud } from '../RaceHud';
import { createGameState } from '../../game/GameState';
import { MP_RACE } from '../../utils/constants';

it('NEONDRIFT-T41 the mode line is a row of the race readout in both race modes', () => {
  const bot = document.createElement('div');
  const mp = document.createElement('div');
  const leaveBot = mountBotRaceUI(bot, {
    game: createGameState(1),
    localCarId: 'pulse',
    botCarId: 'vapor',
    makeSeed: () => 1,
    onRacing: vi.fn(),
    onExit: vi.fn(),
  });
  const leaveMp = mountMpRaceUI(mp, {
    game: createGameState(1),
    localCarId: 'pulse',
    onRacing: vi.fn(),
    onExit: vi.fn(),
  });
  try {
    for (const [root, selector] of [[bot, '.bot-race-strip'], [mp, '.mp-race-strip']] as const) {
      const strips = root.querySelectorAll<HTMLElement>(selector);
      expect(strips).toHaveLength(1);
      expect(strips[0].parentElement).toBe(root.querySelector('.race-hud'));
      expect(strips[0].style.top).toBe('');
    }
  } finally {
    leaveBot();
    leaveMp();
  }
});

it('NEONDRIFT-T41 OVERTAKE! sits under the race readout and leaves again', () => {
  vi.useFakeTimers();
  const parent = document.createElement('div');
  const hud = new RaceHud(parent, { onLeave: vi.fn() });
  try {
    const toast = parent.querySelector<HTMLElement>('.race-hud > .race-toast')!;
    expect(toast.style.top).toBe('100%');

    for (const [leads, text] of [[true, 'OVERTAKE!'], [false, 'PASSED']] as const) {
      hud.flashLead(leads);
      expect(toast.textContent).toBe(text);
      expect(toast.style.opacity).toBe('1');
      vi.advanceTimersByTime(MP_RACE.toastDurationMs - 1);
      expect(toast.style.opacity).toBe('1');
      vi.advanceTimersByTime(1);
      expect(toast.style.opacity).toBe('0');
    }
  } finally {
    hud.remove();
    vi.useRealTimers();
  }
});
