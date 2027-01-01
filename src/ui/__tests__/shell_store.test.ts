// @vitest-environment jsdom
/**
 * PROG-1 PR3a — the STORE live cosmetic preview wiring. Asserts the preview-vs-commit
 * separation at the UI seam: hovering/focusing a cosmetic row PREVIEWS it (no commit),
 * leaving reverts to equipped, and only a BUY/EQUIP click mutates progression. The
 * 3D render itself is canvas-walled (→ playtest); this pins the event plumbing.
 */
import { describe, expect, it } from 'vitest';
import { Shell, type StoreCarView, type StorePanel } from '../Shell';
import { SettingsStore } from '../../state/Settings';
import { LeaderboardStore } from '../../state/Leaderboard';
import type { AudioEngine } from '../../audio/AudioEngine';

interface StoreCalls {
  applyCar: string[];
  buyCar: string[];
  previewCosmetic: Array<[string, string | null]>;
  buyCosmetic: string[];
  equip: Array<[string, string]>;
  previewEnter: number;
  previewExit: number;
}

function makeShell(isTouch = false, cars: StoreCarView[] = []) {
  const parent = document.createElement('div');
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  const settings = new SettingsStore(null);
  const calls: StoreCalls = {
    applyCar: [], buyCar: [], previewCosmetic: [], buyCosmetic: [], equip: [], previewEnter: 0, previewExit: 0,
  };
  const store: StorePanel = {
    balance: () => 1200,
    cars: () => cars.map((car) => ({ ...car, owned: car.owned || calls.buyCar.includes(car.id) })),
    cosmetics: () => [
      // one owned-not-equipped (→ EQUIP button) + one not-owned (→ BUY button)
      { id: 'trail-magenta', name: 'Magenta Trail', slot: 'trail', price: 150, color: '#ff00ff', owned: true, equipped: false, affordable: true },
      { id: 'glow-gold', name: 'Gold Glow', slot: 'glow', price: 250, color: '#ffc400', owned: false, equipped: false, affordable: true },
    ],
    buyCar: (id) => void calls.buyCar.push(id),
    buyCosmetic: (id) => void calls.buyCosmetic.push(id),
    equip: (slot, id) => void calls.equip.push([slot, id]),
    onPreviewEnter: () => void calls.previewEnter++,
    onPreviewExit: () => void calls.previewExit++,
    previewCosmetic: (slot, id) => void calls.previewCosmetic.push([slot, id]),
  };
  const shell = new Shell(parent, settings, new LeaderboardStore(null), audio, {
    isTouch,
    shareUrl: 'https://neon.example/',
    onPlay: () => {},
    onPause: () => {},
    onResume: () => {},
    onMenu: () => {},
    applyCar: (id) => void calls.applyCar.push(id),
    onCarPickerEnter: () => {},
    onCarPickerCar: () => {},
    onCarPickerExit: () => {},
    store,
  });
  shell.showStart();
  return { shell, parent, settings, calls };
}

const openStore = (parent: HTMLElement) =>
  (parent.querySelector('.shell-store-open') as HTMLButtonElement).click();
const row = (parent: HTMLElement, id: string) =>
  parent.querySelector(`.shell-store-cosmetics .shell-store-row[data-cos-id="${id}"]`) as HTMLElement;

describe('Store car selection', () => {
  const nova = { id: 'nova', name: 'Nova', price: 1200, owned: false, affordable: true };

  it('NEONDRIFT-T110 DRIVE picks the car that was just bought', () => {
    const { parent, settings, calls } = makeShell(false, [nova]);
    openStore(parent);

    const cars = parent.querySelector('.shell-store-cars')!;
    const buy = cars.querySelector<HTMLButtonElement>('button[data-action="buy-car"][data-id="nova"]')!;
    expect(buy.textContent).toBe('1200 ★');
    expect(cars.querySelector('button[data-action="drive-car"]')).toBeNull();
    buy.click();
    expect(calls.buyCar).toEqual(['nova']);

    const drive = cars.querySelector<HTMLButtonElement>('button[data-action="drive-car"][data-id="nova"]')!;
    expect(drive.textContent).toBe('DRIVE');
    drive.click();

    expect(settings.get('selectedCarId')).toBe('nova');
    expect(calls.applyCar).toEqual(['pulse', 'nova']);
    expect(cars.querySelector('.shell-store-owned')?.textContent).toBe('DRIVING');
    expect(cars.querySelector('button')).toBeNull();
  });

  it('NEONDRIFT-T110 buying a car alone keeps the chosen car', () => {
    const { parent, settings, calls } = makeShell(false, [nova]);
    openStore(parent);
    parent.querySelector<HTMLButtonElement>('button[data-action="buy-car"][data-id="nova"]')!.click();

    expect(calls.buyCar).toEqual(['nova']);
    expect(settings.get('selectedCarId')).toBe('pulse');
    expect(calls.applyCar).toEqual(['pulse']);
  });

  it('NEONDRIFT-T110 a trail is equipped and a glow is bought as before', () => {
    const { parent, settings, calls } = makeShell();
    openStore(parent);
    row(parent, 'trail-magenta').querySelector<HTMLButtonElement>('button[data-action="equip"]')!.click();
    row(parent, 'glow-gold').querySelector<HTMLButtonElement>('button[data-action="buy-cosmetic"]')!.click();

    expect(calls.equip).toEqual([['trail', 'trail-magenta']]);
    expect(calls.buyCosmetic).toEqual(['glow-gold']);
    expect(settings.get('selectedCarId')).toBe('pulse');
  });
});

describe('Store preview — mounts with the screen', () => {
  it('opening the store spins up the preview; leaving tears it down', () => {
    const { parent, calls } = makeShell();
    expect(calls.previewEnter).toBe(0);
    openStore(parent);
    expect(calls.previewEnter).toBe(1);
    (parent.querySelector('.shell-close-store') as HTMLButtonElement).click();
    expect(calls.previewExit).toBe(1);
  });
});

describe('Store BACK — an always-present in-game exit (kid-safety: no browser-back trap)', () => {
  it('the store has a BACK button (separate from the bottom DONE) that leaves to the menu', () => {
    const { parent, calls } = makeShell();
    const storeScreen = parent.querySelector('.shell-store') as HTMLElement;
    const back = storeScreen.querySelector('.shell-back-store') as HTMLButtonElement;
    expect(back).toBeTruthy(); // a dedicated BACK exists...
    // ...and it sits at the TOP of the screen (before the lists), so it's never below the long
    // cosmetics list (the trap was: DONE only at the bottom, off-screen on a phone).
    const cosmetics = storeScreen.querySelector('.shell-store-cosmetics')!;
    expect(back.compareDocumentPosition(cosmetics) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    openStore(parent);
    back.click();
    expect(calls.previewExit).toBe(1); // tapping BACK leaves the store (tears the preview down)
    expect(storeScreen.style.display).toBe('none'); // and the store screen is hidden (returned to menu)
  });
});

describe('Store preview — hover previews, leaving reverts (NO commit)', () => {
  it('hovering a cosmetic row previews it; mouseout reverts to equipped (null)', () => {
    const { parent, calls } = makeShell();
    openStore(parent);

    row(parent, 'trail-magenta').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(calls.previewCosmetic.at(-1)).toEqual(['trail', 'trail-magenta']);

    row(parent, 'trail-magenta').dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    expect(calls.previewCosmetic.at(-1)).toEqual(['trail', null]); // back to equipped

    // Hovering NEVER buys or equips — preview is not a commit.
    expect(calls.buyCosmetic).toEqual([]);
    expect(calls.equip).toEqual([]);
  });

  it('keyboard focus previews too (focusin/focusout)', () => {
    const { parent, calls } = makeShell();
    openStore(parent);
    row(parent, 'glow-gold').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(calls.previewCosmetic.at(-1)).toEqual(['glow', 'glow-gold']);
    expect(calls.buyCosmetic).toEqual([]); // still no commit
  });
});

describe('Store preview — only a click commits', () => {
  it('clicking EQUIP commits (reuses the PR2 transaction); clicking BUY commits', () => {
    const { parent, calls } = makeShell();
    openStore(parent);
    (parent.querySelector('.shell-store-cosmetics button[data-action="equip"]') as HTMLButtonElement).click();
    expect(calls.equip).toEqual([['trail', 'trail-magenta']]);
    (parent.querySelector('.shell-store-cosmetics button[data-action="buy-cosmetic"]') as HTMLButtonElement).click();
    expect(calls.buyCosmetic).toEqual(['glow-gold']);
  });
});

describe('Store cosmetic try-on', () => {
  it('NEONDRIFT-T91 a tap on a row shows its color on the car', () => {
    const { parent, calls } = makeShell(true);
    openStore(parent);

    row(parent, 'glow-gold').querySelector<HTMLElement>('.shell-store-name')!.click();
    row(parent, 'trail-magenta').querySelector<HTMLElement>('.shell-store-name')!.click();

    expect(calls.previewCosmetic).toEqual([['glow', 'glow-gold'], ['trail', 'trail-magenta']]);
  });

  it('NEONDRIFT-T91 the store says how to try a color, by touch and by mouse', () => {
    const touch = makeShell(true);
    const mouse = makeShell();
    openStore(touch.parent);
    openStore(mouse.parent);

    expect(touch.parent.querySelector('.shell-store-try')?.textContent).toBe('tap one to see it on your car');
    expect(mouse.parent.querySelector('.shell-store-try')?.textContent).toBe('point at one to see it on your car');
  });

  it('NEONDRIFT-T91 a tap beside the button buys and equips nothing', () => {
    const { parent, calls } = makeShell(true);
    openStore(parent);

    row(parent, 'glow-gold').querySelector<HTMLElement>('.shell-store-name')!.click();
    row(parent, 'trail-magenta').querySelector<HTMLElement>('.shell-store-name')!.click();

    expect(calls.buyCosmetic).toEqual([]);
    expect(calls.equip).toEqual([]);
  });

  it('NEONDRIFT-T91 a row that the pointer leaves gives the car its own color back', () => {
    const { parent, calls } = makeShell();
    openStore(parent);

    const goldGlow = row(parent, 'glow-gold');
    goldGlow.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(calls.previewCosmetic.at(-1)).toEqual(['glow', 'glow-gold']);
    goldGlow.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    expect(calls.previewCosmetic.at(-1)).toEqual(['glow', null]);
  });
});
