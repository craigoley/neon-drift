// @vitest-environment jsdom
/**
 * Shell screen behaviour: the WIPEOUT peak-combo readout, and the menu/pause
 * routing (return to menu, pause overlay) added in polish pass 3.
 */
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { Shell, type ShellOptions } from '../Shell';
import { DailyStore } from '../../state/DailyStore';
import { SettingsStore } from '../../state/Settings';
import { LeaderboardStore } from '../../state/Leaderboard';
import type { AudioEngine } from '../../audio/AudioEngine';
import { CARS, SLALOM, UI } from '../../utils/constants';

interface Spy {
  shell: Shell;
  parent: HTMLElement;
  calls: {
    play: number;
    pause: number;
    resume: number;
    menu: number;
    pickerEnter: number;
    pickerExit: number;
    pickerCar: string[];
  };
}

function makeShell(isTouch = false, dailyOptions?: Pick<ShellOptions, 'daily' | 'onPlayDaily'>): Spy {
  const parent = document.createElement('div');
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  const calls = {
    play: 0,
    pause: 0,
    resume: 0,
    menu: 0,
    pickerEnter: 0,
    pickerExit: 0,
    pickerCar: [] as string[],
  };
  const shell = new Shell(parent, new SettingsStore(), new LeaderboardStore(null), audio, {
    isTouch,
    shareUrl: 'https://neon.example/',
    onPlay: () => void calls.play++,
    onPause: () => void calls.pause++,
    onResume: () => void calls.resume++,
    onMenu: () => void calls.menu++,
    applyCar: () => {},
    onCarPickerEnter: () => void calls.pickerEnter++,
    onCarPickerCar: (id: string) => void calls.pickerCar.push(id),
    onCarPickerExit: () => void calls.pickerExit++,
    ...dailyOptions,
  });
  return { shell, parent, calls };
}

const shown = (parent: HTMLElement, sel: string): boolean => {
  const el = parent.querySelector(sel) as HTMLElement | null;
  return !!el && el.style.display !== 'none';
};

describe('Shell — Daily Challenge', () => {
  const dateKey = 20261230;

  function openDaily(store = new DailyStore(null)) {
    const onPlayDaily = vi.fn();
    const addListener = vi.spyOn(window, 'addEventListener');
    const { shell, parent, calls } = makeShell(false, {
      daily: { today: () => store.today(dateKey), history: () => store.history() },
      onPlayDaily,
    });
    const keydownListener = addListener.mock.calls.find(([type]) => type === 'keydown')?.[1];
    addListener.mockRestore();
    onTestFinished(() => {
      if (keydownListener) window.removeEventListener('keydown', keydownListener);
      document.body.classList.remove('playing');
    });
    shell.showStart();
    parent.querySelector<HTMLButtonElement>('.shell-daily-open')!.click();
    expect(shown(parent, '.shell-daily')).toBe(true);
    return { panel: parent.querySelector<HTMLElement>('.shell-daily')!, onPlayDaily, calls };
  }

  it('NEONDRIFT-T64 the Daily screen says what to do and what ends the run', () => {
    const { panel } = openDaily();
    const parts = panel.querySelectorAll('.shell-daily-rule > span.nowrap');
    expect(Array.from(parts, (span) => span.textContent)).toEqual([
      'Steer through the gap in every gate',
      `· ${SLALOM.lives} misses end the run`,
    ]);
  });

  it('NEONDRIFT-T64 the Daily screen says the road is the same all day', () => {
    const { panel } = openDaily();
    expect(panel.querySelector('.shell-daily-sub')?.textContent).toBe('The same road all day · chase your own best');
    expect(panel.textContent).not.toMatch(/\bseed\b/i);
  });

  it("NEONDRIFT-T64 the Daily screen still shows today's best and starts today's run", () => {
    const store = new DailyStore(null);
    store.submitDaily(dateKey, 1500, 600, 'pulse');
    store.submitDaily(dateKey, 1000, 500, 'pulse');
    const { panel, onPlayDaily, calls } = openDaily(store);
    expect(panel.querySelector('.shell-daily-today')?.textContent).toBe('TODAY: 1,500 · 0.4 mi · 2 runs');
    panel.querySelector<HTMLButtonElement>('.shell-play-daily')!.click();
    expect(onPlayDaily).toHaveBeenCalledTimes(1);
    expect(calls.play).toBe(0);
    expect(panel.style.display).toBe('none');
  });
});

describe('Shell — WIPEOUT retry', () => {
  const crashAt = 1500;
  const retryAt = crashAt + UI.crashRetryDelayMs;

  function showWipeout(isTouch = false) {
    const now = vi.spyOn(performance, 'now').mockReturnValue(crashAt);
    const addListener = vi.spyOn(window, 'addEventListener');
    const fixture = makeShell(isTouch);
    const keydownListener = addListener.mock.calls.find(([type]) => type === 'keydown')?.[1];
    addListener.mockRestore();
    onTestFinished(() => {
      if (keydownListener) window.removeEventListener('keydown', keydownListener);
      now.mockRestore();
    });
    fixture.shell.showCrash(700, 700, { distance: 700, score: 700 }, 1);
    return { ...fixture, now };
  }

  it('NEONDRIFT-T12 a key pressed just after a crash does not retry', () => {
    const { parent, calls, now } = showWipeout();
    now.mockReturnValue(crashAt + 1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(calls.play).toBe(0);
    expect(shown(parent, '.shell-crash')).toBe(true);
  });

  it('NEONDRIFT-T12 a repeating held key does not retry', () => {
    const { parent, calls, now } = showWipeout();
    now.mockReturnValue(retryAt + 1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', repeat: true }));
    expect(calls.play).toBe(0);
    expect(shown(parent, '.shell-crash')).toBe(true);
  });

  it('NEONDRIFT-T12 a key pressed after the delay retries', () => {
    const { parent, calls, now } = showWipeout();
    now.mockReturnValue(retryAt);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(calls.play).toBe(1);
    expect(shown(parent, '.shell-crash')).toBe(false);
  });

  it('NEONDRIFT-T12 Esc goes to the menu at once after a crash', () => {
    const { parent, calls } = showWipeout();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(calls.menu).toBe(1);
    expect(calls.play).toBe(0);
    expect(shown(parent, '.shell-start')).toBe(true);
  });

  it('NEONDRIFT-T12 PLAY AGAIN retries at once after a crash', () => {
    const { parent, calls } = showWipeout();
    parent.querySelector<HTMLButtonElement>('.shell-play-again')!.click();
    expect(calls.play).toBe(1);
    expect(shown(parent, '.shell-crash')).toBe(false);
  });

  it('NEONDRIFT-T12 a backdrop tap retries only once the delay has passed', () => {
    const { parent, calls, now } = showWipeout(true);
    const backdrop = parent.querySelector<HTMLElement>('.shell-crash')!;
    now.mockReturnValue(retryAt - 1);
    backdrop.click();
    expect(calls.play).toBe(0);
    expect(shown(parent, '.shell-crash')).toBe(true);

    now.mockReturnValue(retryAt);
    backdrop.click();
    expect(calls.play).toBe(1);
    expect(shown(parent, '.shell-crash')).toBe(false);
  });
});

it('NEONDRIFT-T44 a screen that opens again starts at its top', () => {
  const { shell, parent } = makeShell(true);
  const start = parent.querySelector<HTMLElement>('.shell-start')!;
  const crash = parent.querySelector<HTMLElement>('.shell-crash')!;
  const showCrash = () => shell.showCrash(700, 700, { distance: 700, score: 700 }, 1);

  shell.showStart();
  start.scrollTop = 80;
  showCrash();
  crash.scrollTop = 80;

  shell.showStart();
  expect(start.scrollTop).toBe(0);
  showCrash();
  expect(crash.scrollTop).toBe(0);
});

describe('Shell — WIPEOUT peak combo', () => {
  it('headlines the run peak combo (the live combo reset on crash never hides it)', () => {
    const { shell, parent } = makeShell();
    shell.showCrash(30763, 6938, { distance: 6938, score: 30763 }, 4.5);
    expect(parent.querySelector('.shell-crash-combo')?.textContent).toBe('MAX COMBO x4.5');
  });

  it('hides the line when the run never built a combo (audit #191, F16 — no "MAX COMBO x1.0" for a non-event)', () => {
    const { shell, parent } = makeShell();
    shell.showCrash(700, 700, { distance: 700, score: 700 }, 1);
    const el = parent.querySelector('.shell-crash-combo') as HTMLElement;
    expect(el.textContent).toBe('');
    expect(el.style.display).toBe('none');
  });
});

describe('Shell — WIPEOUT hint', () => {
  const hint = (parent: HTMLElement) => parent.querySelector('.shell-crash .shell-hint')?.textContent;

  it('NEONDRIFT-T2 the crash hint on touch names taps and the MENU button', () => {
    expect(hint(makeShell(true).parent)).toBe('tap to retry · MENU to leave');
  });

  it('NEONDRIFT-T2 the crash hint on a keyboard is unchanged', () => {
    expect(hint(makeShell().parent)).toBe('tap / any key to retry · Esc for menu');
  });
});

describe('Shell — leaderboard always-escapable BACK + scroll structure (kid-safety, same class as #180)', () => {
  const openLeaderboard = (parent: HTMLElement) =>
    (parent.querySelector('.shell-leaderboard-open') as HTMLButtonElement).click();

  it('has a fixed BACK that leaves to the menu, and the content scrolls with a "more below" cue', () => {
    const { parent } = makeShell();
    openLeaderboard(parent);
    const lb = parent.querySelector('.shell-leaderboard') as HTMLElement;
    expect(lb.style.display).toBe('flex'); // the leaderboard is open

    // BACK exists, uses the SAME .shell-back class as the store fix, and sits before the scroll content.
    const back = lb.querySelector('.shell-back-leaderboard') as HTMLButtonElement;
    expect(back).toBeTruthy();
    expect(back.classList.contains('shell-back')).toBe(true);
    const scroll = lb.querySelector('.shell-scroll') as HTMLElement;
    expect(scroll).toBeTruthy(); // the content lives in an inner SCROLL container...
    expect(lb.querySelector('.shell-scroll-cue')).toBeTruthy(); // ...with a "more below" fade cue
    expect(scroll.querySelector('.shell-lb-list')).toBeTruthy(); // the scores list is inside the scroll
    expect(back.compareDocumentPosition(scroll) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // BACK is first

    // Tapping BACK returns to the menu (the leaderboard hides, start shows).
    back.click();
    expect(lb.style.display).toBe('none');
    expect((parent.querySelector('.shell-start') as HTMLElement).style.display).toBe('flex');
  });
});

describe('Shell — menu return + pause routing', () => {
  it('the WIPEOUT screen offers a MENU button that returns to the start screen', () => {
    const { shell, parent, calls } = makeShell();
    shell.showCrash(700, 700, { distance: 700, score: 700 }, 1);
    expect(shown(parent, '.shell-crash')).toBe(true);

    (parent.querySelector('.shell-crash .shell-menu') as HTMLButtonElement).click();
    expect(calls.menu).toBe(1); // reset requested
    expect(shown(parent, '.shell-start')).toBe(true);
    expect(shown(parent, '.shell-crash')).toBe(false);
  });

  it('pause -> resume routes through the pause overlay and back into play', () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { shell, parent, calls } = makeShell();
    shell.hide(); // enter "in play" (no overlay)
    expect(document.body.classList.contains('playing')).toBe(true);

    shell.requestPause();
    expect(calls.pause).toBe(1);
    expect(shown(parent, '.shell-pause')).toBe(true);
    expect(document.body.classList.contains('playing')).toBe(false); // controls hidden

    (parent.querySelector('.shell-resume') as HTMLButtonElement).click();
    vi.advanceTimersByTime(UI.resumeCountFrom * UI.resumeCountStepMs);
    expect(calls.resume).toBe(1);
    expect(shown(parent, '.shell-pause')).toBe(false);
    expect(document.body.classList.contains('playing')).toBe(true);
  });

  it('requestPause is a no-op unless actually playing (no double-fire from tab-blur on menus)', () => {
    const { shell, calls } = makeShell();
    shell.showStart(); // an overlay is up — not in play
    shell.requestPause();
    shell.requestPause();
    expect(calls.pause).toBe(0);
  });

  it('QUIT TO MENU from pause returns to the start screen', () => {
    const { shell, parent, calls } = makeShell();
    shell.hide();
    shell.requestPause();
    (parent.querySelector('.shell-quit') as HTMLButtonElement).click();
    expect(calls.menu).toBe(1);
    expect(shown(parent, '.shell-start')).toBe(true);
  });
});

describe('Shell — locked cars cannot be selected', () => {
  it('cycling to a locked car previews it but does NOT change the selection, and shows its requirement', () => {
    const parent = document.createElement('div');
    const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
    const settings = new SettingsStore(null); // in-memory; default selected = starter (pulse)
    const applied: string[] = [];
    // Lock everything except the starter (pulse).
    const shell = new Shell(parent, settings, new LeaderboardStore(null), audio, {
      isTouch: false,
      shareUrl: 'https://neon.example/',
      onPlay: () => {},
      onPause: () => {},
      onResume: () => {},
      onMenu: () => {},
      applyCar: (id: string) => void applied.push(id),
      onCarPickerEnter: () => {},
      onCarPickerCar: () => {},
      onCarPickerExit: () => {},
      carLock: (carId: string) =>
        carId === 'pulse' ? null : { label: 'Drive 2,500m total', have: 0, need: 2500 },
    });
    shell.showStart();
    (parent.querySelector('.shell-cars') as HTMLButtonElement).click(); // open picker at pulse
    expect(settings.get('selectedCarId')).toBe('pulse');

    (parent.querySelector('.shell-next') as HTMLButtonElement).click(); // → vapor (locked)
    // Selection unchanged; the locked car never became the chosen car.
    expect(settings.get('selectedCarId')).toBe('pulse');
    expect(applied).not.toContain('vapor');
    // The picker shows the requirement and marks itself locked.
    const lockText = parent.querySelector('.shell-car-lock')?.textContent ?? '';
    expect(lockText).toContain('Drive 2,500m total');
    expect(lockText).toContain('0/2500');
    expect((parent.querySelector('.shell-carpicker') as HTMLElement).classList.contains('locked')).toBe(true);
  });

  it('NEONDRIFT-T110 CARS opens on the chosen car and knows what was bought', () => {
    const parent = document.createElement('div');
    const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
    const settings = new SettingsStore(null);
    const onCarPickerEnter = vi.fn();
    const unlocked = new Set(['pulse']);
    const shell = new Shell(parent, settings, new LeaderboardStore(null), audio, {
      isTouch: false,
      shareUrl: 'https://neon.example/',
      onPlay: () => {},
      onPause: () => {},
      onResume: () => {},
      onMenu: () => {},
      applyCar: () => {},
      onCarPickerEnter,
      onCarPickerCar: () => {},
      onCarPickerExit: () => {},
      carLock: (id) => unlocked.has(id) ? null : { label: 'Hit an ×10 combo', have: 0, need: 10 },
    });
    shell.showStart();

    const open = parent.querySelector<HTMLButtonElement>('.shell-cars')!;
    const picker = parent.querySelector('.shell-carpicker')!;
    const name = picker.querySelector('.shell-car-name')!;
    const lock = picker.querySelector('.shell-car-lock')!;
    const next = picker.querySelector<HTMLButtonElement>('.shell-next')!;
    const browseToNova = () => {
      const novaIndex = CARS.findIndex((car) => car.id === 'nova');
      for (let i = 0; i < novaIndex; i++) next.click();
    };

    open.click();
    browseToNova();
    expect(name.textContent).toBe('Nova');
    expect(lock.textContent).toContain('Hit an ×10 combo');
    picker.querySelector<HTMLButtonElement>('.shell-close')!.click();
    unlocked.add('nova');

    open.click();
    expect(name.textContent).toBe('Pulse');
    expect(onCarPickerEnter).toHaveBeenLastCalledWith(picker.querySelector('.shell-car-canvas'), 'pulse');
    browseToNova();
    expect(name.textContent).toBe('Nova');
    expect(lock.textContent).toBe('');
    expect(settings.get('selectedCarId')).toBe('nova');
  });
});

describe('Shell — WIPEOUT unlock celebration', () => {
  it('shows an UNLOCKED line only when a car was unlocked this run', () => {
    const { shell, parent } = makeShell();
    shell.showCrash(1000, 1000, { distance: 1000, score: 1000 }, 2, ['Vapor']);
    const el = parent.querySelector('.shell-crash-unlock') as HTMLElement;
    expect(el.textContent).toBe('UNLOCKED: Vapor!');
    expect(el.style.display).not.toBe('none');

    shell.showCrash(500, 500, { distance: 500, score: 500 }, 1); // nothing unlocked
    expect((parent.querySelector('.shell-crash-unlock') as HTMLElement).style.display).toBe('none');
  });
});

describe('Shell — car picker preview lifecycle + stat bars', () => {
  it('entering the picker spins up the 3D preview; DONE tears it down', () => {
    const { shell, parent, calls } = makeShell();
    shell.showStart();
    (parent.querySelector('.shell-cars') as HTMLButtonElement).click(); // → carpicker
    expect(calls.pickerEnter).toBe(1);
    expect(shown(parent, '.shell-carpicker')).toBe(true);

    (parent.querySelector('.shell-carpicker .shell-close') as HTMLButtonElement).click(); // DONE
    expect(calls.pickerExit).toBe(1);
    expect(shown(parent, '.shell-start')).toBe(true);
  });

  it('cycling cars updates the preview and moves the stat bars (single source per car)', () => {
    const { shell, parent, calls } = makeShell();
    shell.showStart();
    (parent.querySelector('.shell-cars') as HTMLButtonElement).click();

    const widths = () =>
      Array.from(parent.querySelectorAll('.shell-car-stats .shell-stat-fill')).map(
        (el) => (el as HTMLElement).style.width,
      );
    const before = widths().join(',');
    (parent.querySelector('.shell-next') as HTMLButtonElement).click();

    expect(calls.pickerCar.length).toBeGreaterThan(0); // preview told about the new car
    expect(widths().join(',')).not.toBe(before); // bars moved -> derived from handling
    expect(widths()).toHaveLength(3);
    for (const w of widths()) expect(w).toMatch(/%$/);
  });
});
