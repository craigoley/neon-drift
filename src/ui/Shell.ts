/**
 * Front-end shell: the HTML/CSS overlay screens around the game — start screen,
 * settings panel, car picker (cosmetic), and the crash ("WIPEOUT") screen. Pure
 * DOM, NO three; it sits above the canvas like the HUD and never touches the
 * Three scene.
 *
 * Start/restart is driven from HERE (the PLAY / PLAY AGAIN actions and an
 * "any key" affordance on the start & crash screens), not from raw input in
 * Controls — so tapping a menu button never starts a run by accident.
 *
 * Layering: routes between screens and uses `body.playing` to show the in-run
 * controls. The resume count leaves the road visible with those controls hidden.
 */

import type { SettingsStore } from '../state/Settings';
import type { BestRun, LeaderboardStore, RunPlacement } from '../state/Leaderboard';
import type { DailyEntry, DailyResult } from '../state/DailyStore';
import type { AudioEngine } from '../audio/AudioEngine';
import { carById, CARS, carStats, cssHex, handlingFor, SCORING, SLALOM, UI } from '../utils/constants';
import { dailyDateKey } from '../utils/daily';
import { usDistance } from '../utils/units';
import { crashLineClass } from './crashLines';
import { playerHands, startHint } from './controlHints';
import { share } from './share';
import { startsRun } from './startKey';
import { streakLine } from './streakLine';

type Screen =
  | 'start'
  | 'settings'
  | 'carpicker'
  | 'missions'
  | 'leaderboard'
  | 'daily'
  | 'store'
  | 'crash'
  | 'pause'
  | null;

export function crashKeyRetries(msSinceShown: number, repeat: boolean): boolean {
  return !repeat && msSinceShown >= UI.crashRetryDelayMs;
}

/** One purchasable car in the STORE (PROG-1 PR2). */
export interface StoreCarView {
  id: string;
  name: string;
  price: number;
  owned: boolean; // already unlocked (bought or stat-earned)
  affordable: boolean;
}
/** One cosmetic in the STORE (PROG-1 PR2). */
export interface StoreCosmeticView {
  id: string;
  name: string;
  slot: string;
  price: number;
  /** CSS colour for the swatch. */
  color: string;
  owned: boolean;
  equipped: boolean;
  affordable: boolean;
}
/** Live data + actions for the STORE screen (all read fresh when it opens / after an
 *  action). Buying/equipping mutates the persisted progression in the composition
 *  root; the panel just re-reads. */
export interface StorePanel {
  balance: () => number;
  cars: () => StoreCarView[];
  cosmetics: () => StoreCosmeticView[];
  buyCar: (id: string) => void;
  buyCosmetic: (id: string) => void;
  equip: (slot: string, id: string) => void;
  /** LIVE PREVIEW (PR3a): mount a 3D car preview into `container` showing the
   *  player's selected car with the currently-EQUIPPED cosmetics applied. */
  onPreviewEnter: (container: HTMLElement) => void;
  /** Tear the preview down (leaving the store). */
  onPreviewExit: () => void;
  /** Preview a cosmetic on the car WITHOUT committing it: `id` = show that cosmetic
   *  on its slot; `null` = revert that slot to the actually-equipped item. Purely
   *  visual; persists nothing (only buy+equip commits). */
  previewCosmetic: (slot: string, id: string | null) => void;
}

/** A start-screen menu entry (MODES / GARAGE groups). Data-driven so adding a future
 *  mode or garage item is ONE list entry, not another loose top-level button. The
 *  `cls` is the button's existing class (selectors/handlers preserved through the
 *  reorg); `present` gates it on the matching composition-root callback. */
interface MenuItem {
  cls: string;
  label: string;
  present: boolean;
  onTap: () => void;
}

/** Live data for the MISSIONS panel (all cosmetic; never gates the core run). */
export interface MissionView {
  label: string;
  have: number;
  need: number;
  done: boolean;
  distance?: boolean;
}

function missionRemaining(v: MissionView): string {
  const amount = v.distance
    ? usDistance(Math.max(1, v.need - v.have))
    : fmtNum(v.need - Math.floor(v.have));
  return `${amount} to go`;
}

export function missionCount(v: MissionView): string {
  if (v.distance) return v.done ? usDistance(v.need) : missionRemaining(v);
  return `${fmtNum(Math.floor(v.have))}/${fmtNum(v.need)}`;
}

export function nearestMission(views: readonly MissionView[]): MissionView | null {
  let nearest: MissionView | null = null;
  let largestShare = 0;
  for (const view of views) {
    if (view.done || view.have <= 0) continue;
    const share = view.have / view.need;
    if (nearest === null || share > largestShare) {
      nearest = view;
      largestShare = share;
    }
  }
  return nearest;
}

export interface RankView {
  name: string;
  completed: number;
  nextName: string | null;
  toNext: number;
  nextUnlock: string | null;
}
export interface StartBiomeView {
  index: number;
  name: string;
  unlocked: boolean;
  requirement: string | null;
  selected: boolean;
}
export interface MissionsPanel {
  active: () => MissionView[];
  rank: () => RankView;
  startBiomes: () => StartBiomeView[];
  selectStartBiome: (index: number) => void;
}

/** Live data for the DAILY CHALLENGE screen (OPP-09). */
export interface DailyPanel {
  /** Today's record on today's seed, or null if not played yet today. */
  today: () => DailyEntry | null;
  streak?: () => number;
  /** Rolling 7-day history, most-recent day first. */
  history: () => DailyEntry[];
}

export interface ShellOptions {
  isTouch: boolean;
  /** Canonical game URL to share (no query/hash). */
  shareUrl: string;
  /** Report whether the start screen is showing after a screen transition. */
  onScreen?: (atStart: boolean) => void;
  /** A race against another person is on and the pause screen cannot stop it. */
  raceGoesOn?: () => boolean;
  /** Start a fresh run. */
  onPlay: () => void;
  /** Silence audio and pause the simulation when the run can be paused. */
  onPause: () => void;
  /** Resume a paused run. */
  onResume: () => void;
  /** Abandon the run and reset to an idle menu state. */
  onMenu: () => void;
  /** Apply the selected car's cosmetic to the rendered vehicle. */
  applyCar: (carId: string) => void;
  /** Car-picker 3D preview lifecycle (rendering layer owns the actual mesh):
   *  enter mounts a preview into `container`; car updates it; exit disposes it. */
  onCarPickerEnter: (container: HTMLElement, carId: string) => void;
  onCarPickerCar: (carId: string) => void;
  onCarPickerExit: () => void;
  /** Lock state for a car: `null` when unlocked, else the requirement + live
   *  progress for the picker. Absent → everything unlocked (used by tests). */
  carLock?: (carId: string) => { label: string; have: number; need: number } | null;
  /** Across-run mission/rank panel data. Absent → no MISSIONS button (tests). */
  missions?: MissionsPanel;
  /** "Retro FX" toggle → enable/disable the bloom pipeline (HIGH/LOW quality). */
  onLowFxChange?: (lowFx: boolean) => void;
  /** "Cinematic FX" toggle → enable/disable the fullscreen grade pass (independent of
   *  bloom). OFF keeps the glow but drops the fullscreen shader (a mobile fill-rate win). */
  onCinematicFxChange?: (on: boolean) => void;
  /** Open the 2-player live race entry (MP-1). Absent → no 2P RACE button. */
  onMultiplayer?: () => void;
  /** Open the vs-Computer (AI race) entry. Absent → no "vs COMPUTER" button. */
  onVsComputer?: () => void;
  /** Enter ZEN free-roam (a parallel system). Absent → no "ZEN" button. */
  onZen?: () => void;
  /** Current credit balance provider (PROG-1). Absent → no credits readout (tests). */
  credits?: () => number;
  /** STORE panel data + actions (PROG-1 PR2). Absent → no STORE button (tests). */
  store?: StorePanel;
  /** "Rival Ghost" toggled — the next run reads the persisted setting; this lets
   *  the composition root react immediately if it wants (optional). */
  onGhostRaceChange?: (on: boolean) => void;
  /** Start TODAY'S daily challenge (OPP-09). Absent → no DAILY button (tests). */
  onPlayDaily?: () => void;
  /** Daily-challenge panel data. Absent → no DAILY button / screen (tests). */
  daily?: DailyPanel;
}

export class Shell {
  private readonly root: HTMLElement;
  private current: Screen = null;
  private crashShownAt = 0;
  /** True while a PARALLEL external system (Zen) owns the screen — suppresses the
   *  racing `body.playing` touch controls while all shell screens are hidden. */
  private externalMode = false;
  private carIndex = 0;

  // Screens.
  private readonly startScreen: HTMLElement;
  private readonly settingsScreen: HTMLElement;
  private readonly carScreen: HTMLElement;
  private readonly missionsScreen: HTMLElement;
  private readonly storeScreen: HTMLElement;
  private readonly leaderboardScreen: HTMLElement;
  private readonly dailyScreen: HTMLElement;
  private readonly crashScreen: HTMLElement;
  private readonly pauseScreen: HTMLElement;
  /** Which mode the last launched run used, so PLAY AGAIN / retry replays the
   *  same mode (a daily crash retries the daily, not a random run). */
  private lastWasDaily = false;
  /** In-run PAUSE affordance (visible only while playing). */
  private readonly pauseBtn: HTMLButtonElement;
  private readonly resumeCount: HTMLElement;
  private resumeCountTimer?: number;
  /** Browse cursor for the start-biome selector in the missions panel. */
  private sbIndex = 0;

  // Dynamic nodes.
  private readonly startBest: HTMLElement;
  private readonly startTagline: HTMLElement;
  private readonly startNotice: HTMLElement;
  private readonly crashScoreEl: HTMLElement;
  private readonly crashComboEl: HTMLElement;
  private readonly crashPlacementEl: HTMLElement;
  private readonly crashTargetEl: HTMLElement;
  private readonly crashNextEl: HTMLElement;
  private readonly crashBestEl: HTMLElement;
  private readonly crashUnlockEl: HTMLElement;
  private readonly crashMissionsEl: HTMLElement;
  private readonly crashCelebrateEl: HTMLElement;
  /** PROG-1 credit readouts (start balance + per-run earned). */
  private readonly startCreditsEl: HTMLElement;
  private readonly crashCreditsEl: HTMLElement;
  /** STORE screen nodes (PROG-1 PR2). */
  private readonly storeBalanceEl: HTMLElement;
  private readonly storeCarsEl: HTMLElement;
  private readonly storeCosmeticsEl: HTMLElement;
  /** STORE live cosmetic preview canvas mount (PR3a). */
  private readonly storePreviewEl: HTMLElement;
  private readonly leaderboardListEl: HTMLElement;
  private readonly leaderboardCarsEl: HTMLElement;
  private readonly dailyTodayEl: HTMLElement;
  private readonly dailyStreakEl: HTMLElement;
  private readonly dailyHistoryEl: HTMLElement;
  private readonly carNameEl: HTMLElement;
  private readonly carTaglineEl: HTMLElement;
  private readonly carPlaystyleEl: HTMLElement;
  private readonly carSlowMoEl: HTMLElement;
  private readonly carCanvasEl: HTMLElement;
  private readonly carStatsEl: HTMLElement;
  private readonly carDotsEl: HTMLElement;
  private readonly carLockEl: HTMLElement;
  private readonly rankEl: HTMLElement;
  private readonly missionsListEl: HTMLElement;
  private readonly sbNameEl: HTMLElement;
  private readonly sbReqEl: HTMLElement;
  private readonly soundValueEl: HTMLElement;
  private readonly musicValueEl: HTMLElement;
  private readonly fxValueEl: HTMLElement;
  private readonly cineValueEl: HTMLElement;
  private readonly ghostValueEl: HTMLElement;

  private readonly settings: SettingsStore;
  private readonly leaderboard: LeaderboardStore;
  private readonly audio: AudioEngine;
  private readonly opts: ShellOptions;

  constructor(
    parent: HTMLElement,
    settings: SettingsStore,
    leaderboard: LeaderboardStore,
    audio: AudioEngine,
    opts: ShellOptions,
  ) {
    this.settings = settings;
    this.leaderboard = leaderboard;
    this.audio = audio;
    this.opts = opts;
    this.carIndex = this.selectedCarIndex();

    this.root = document.createElement('div');
    this.root.className = 'shell';

    this.startScreen = this.buildStart();
    this.settingsScreen = this.buildSettings();
    this.carScreen = this.buildCarPicker();
    this.missionsScreen = this.buildMissions();
    this.storeScreen = this.buildStore();
    this.leaderboardScreen = this.buildLeaderboard();
    this.dailyScreen = this.buildDaily();
    this.crashScreen = this.buildCrash();
    this.pauseScreen = this.buildPause();

    // Cache nodes that update at runtime.
    this.startBest = this.startScreen.querySelector('.shell-best')!;
    this.startTagline = this.startScreen.querySelector('.shell-tagline')!;
    this.startNotice = this.startScreen.querySelector('.shell-start-notice')!;
    this.startCreditsEl = this.startScreen.querySelector('.shell-credits')!;
    this.crashCreditsEl = this.crashScreen.querySelector('.shell-crash-credits')!;
    this.storeBalanceEl = this.storeScreen.querySelector('.shell-store-balance')!;
    this.storeCarsEl = this.storeScreen.querySelector('.shell-store-cars')!;
    this.storeCosmeticsEl = this.storeScreen.querySelector('.shell-store-cosmetics')!;
    this.storePreviewEl = this.storeScreen.querySelector('.shell-store-preview')!;
    this.crashScoreEl = this.crashScreen.querySelector('.shell-crash-score')!;
    this.crashComboEl = this.crashScreen.querySelector('.shell-crash-combo')!;
    this.crashPlacementEl = this.crashScreen.querySelector('.shell-crash-placement')!;
    this.crashTargetEl = this.crashScreen.querySelector('.shell-crash-target')!;
    this.crashNextEl = this.crashScreen.querySelector('.shell-crash-next')!;
    this.crashBestEl = this.crashScreen.querySelector('.shell-crash-best')!;
    this.crashUnlockEl = this.crashScreen.querySelector('.shell-crash-unlock')!;
    this.crashMissionsEl = this.crashScreen.querySelector('.shell-crash-missions')!;
    this.crashCelebrateEl = this.crashScreen.querySelector('.shell-crash-celebrate')!;
    this.leaderboardListEl = this.leaderboardScreen.querySelector('.shell-lb-list')!;
    this.leaderboardCarsEl = this.leaderboardScreen.querySelector('.shell-lb-cars')!;
    this.dailyTodayEl = this.dailyScreen.querySelector('.shell-daily-today')!;
    this.dailyStreakEl = this.dailyScreen.querySelector('.shell-daily-streak')!;
    this.dailyHistoryEl = this.dailyScreen.querySelector('.shell-daily-history')!;
    this.carNameEl = this.carScreen.querySelector('.shell-car-name')!;
    this.carTaglineEl = this.carScreen.querySelector('.shell-car-tagline')!;
    this.carPlaystyleEl = this.carScreen.querySelector('.shell-car-playstyle')!;
    this.carSlowMoEl = this.carScreen.querySelector('.shell-car-slowmo')!;
    this.carCanvasEl = this.carScreen.querySelector('.shell-car-canvas')!;
    this.carStatsEl = this.carScreen.querySelector('.shell-car-stats')!;
    this.carDotsEl = this.carScreen.querySelector('.shell-car-dots')!;
    this.carLockEl = this.carScreen.querySelector('.shell-car-lock')!;
    this.rankEl = this.missionsScreen.querySelector('.shell-rank')!;
    this.missionsListEl = this.missionsScreen.querySelector('.shell-missions-list')!;
    this.sbNameEl = this.missionsScreen.querySelector('.shell-sb-name')!;
    this.sbReqEl = this.missionsScreen.querySelector('.shell-sb-req')!;
    this.soundValueEl = this.settingsScreen.querySelector('.shell-toggle-value')!;
    this.musicValueEl = this.settingsScreen.querySelector('.shell-music-value')!;
    this.fxValueEl = this.settingsScreen.querySelector('.shell-fx-value')!;
    this.cineValueEl = this.settingsScreen.querySelector('.shell-cine-value')!;
    this.ghostValueEl = this.settingsScreen.querySelector('.shell-ghost-value')!;

    // In-run PAUSE button (touch + mouse affordance; keyboard uses Esc/P). Shown
    // only while playing, gated by `body.playing` like the touch DRIFT button.
    this.pauseBtn = document.createElement('button');
    this.pauseBtn.className = 'shell-pause-btn';
    this.pauseBtn.type = 'button';
    this.pauseBtn.setAttribute('aria-label', 'pause');
    this.pauseBtn.textContent = '❚❚';
    this.pauseBtn.addEventListener('click', () => this.requestPause());

    this.resumeCount = document.createElement('div');
    this.resumeCount.className = 'shell-resume-count';
    this.resumeCount.setAttribute('role', 'status');
    this.resumeCount.hidden = true;

    this.root.append(
      this.startScreen,
      this.settingsScreen,
      this.carScreen,
      this.missionsScreen,
      this.storeScreen,
      this.leaderboardScreen,
      this.dailyScreen,
      this.crashScreen,
      this.pauseScreen,
      this.pauseBtn,
      this.resumeCount,
    );
    parent.appendChild(this.root);

    window.addEventListener('keydown', (e) => this.onKeyDown(e));

    // Apply the persisted car immediately and reflect it in the picker.
    this.opts.applyCar(CARS[this.carIndex].id);
    this.renderCar();
    this.renderSound();
    this.renderMusic();
    this.renderFx();
    this.renderCine();
    this.renderGhost();
  }

  // --- public screen transitions ----------------------------------------

  showStart(notice = ''): void {
    this.externalMode = false; // leaving any parallel system (Zen) → normal menu
    this.startBest.textContent = this.bestLine(this.leaderboard.bestRun());
    this.renderCredits(this.startCreditsEl, 0);
    this.go('start');
    this.renderStartNotice(notice);
  }

  private renderStartNotice(text: string): void {
    this.startNotice.textContent = text;
    this.startNotice.style.display = text ? '' : 'none';
    this.startTagline.style.display = text ? 'none' : '';
  }

  /** Render a credit readout: the balance, plus an optional "+N earned" prefix. */
  private renderCredits(eln: HTMLElement, earned: number): void {
    if (!this.opts.credits) {
      eln.style.display = 'none';
      return;
    }
    const balance = Math.round(this.opts.credits());
    // Pluralize correctly (audit #191, F16: "1 credits" was a plural bug at n=1).
    eln.textContent =
      earned > 0
        ? `+${Math.round(earned)} ${creditWord(Math.round(earned))} · ${balance} total`
        : `★ ${balance} ${creditWord(balance)}`;
    eln.style.display = '';
  }

  showCrash(
    score: number,
    distance: number,
    best: BestRun,
    peakCombo: number,
    unlockedNames: string[] = [],
    missionLines: string[] = [],
    placement: RunPlacement | null = null,
    daily: DailyResult | null = null,
    creditsEarned = 0,
  ): void {
    this.crashScoreEl.textContent = `score ${Math.round(score)} · ${usDistance(distance)}`;
    // PROG-1: the credits earned this run + the running balance (no spend yet).
    this.renderCredits(this.crashCreditsEl, creditsEarned);
    // The live combo resets on crash, so the WIPEOUT screen is where the player
    // sees how daring the run was. HIDDEN entirely when the run never built a combo
    // (audit #191, F16: "MAX COMBO x1.0" was the widest orange line for a non-event).
    const hasCombo = peakCombo > SCORING.baseCombo;
    this.crashComboEl.textContent = hasCombo ? `MAX COMBO x${peakCombo.toFixed(1)}` : '';
    this.crashComboEl.style.display = hasCombo ? '' : 'none';

    // Placement callout: for a DAILY run a daily badge (OPP-09); otherwise the
    // OPP-15 board placement + nearest target. Both hide when nothing's earned.
    this.renderPlacement(placement, daily);

    const next = nearestMission(this.opts.missions?.active() ?? []);
    this.crashNextEl.textContent = next ? `NEXT: ${next.label} · ${missionRemaining(next)}` : '';
    this.crashNextEl.style.display = next ? '' : 'none';

    // For a Daily run `best` belongs to the day whose road the player drove.
    const bestLabel = daily?.dayOver ? 'that day' : daily ? 'today' : 'best';
    this.crashBestEl.textContent = `${bestLabel} ${Math.round(best.score)} · ${usDistance(best.distance)}`;

    // Unlock moment: celebrate anything earned this run (else stay hidden).
    if (unlockedNames.length > 0) {
      const label = unlockedNames.length === 1 ? unlockedNames[0] : unlockedNames.join(' + ');
      this.crashUnlockEl.textContent = `UNLOCKED: ${label}!`;
      this.crashUnlockEl.style.display = '';
      if (typeof this.crashUnlockEl.animate === 'function') {
        this.crashUnlockEl.animate(
          [
            { opacity: 0, transform: 'scale(0.9)' },
            { opacity: 1, transform: 'scale(1.06)', offset: 0.6 },
            { opacity: 1, transform: 'scale(1)' },
          ],
          { duration: 700, easing: 'ease-out', delay: UI.crashRevealMs, fill: 'backwards' },
        );
      }
    } else {
      this.crashUnlockEl.textContent = '';
      this.crashUnlockEl.style.display = 'none';
    }

    // Mission / rank celebration lines (non-intrusive; never block the retry).
    // Drop any line that merely repeats a car unlock already shown in the headline
    // banner above (audit #191, F6: "UNLOCKED: Nova" appeared as both a cyan banner
    // AND an orange mission line). The banner owns the unlock; missions keep the rest.
    const shownUnlocks = new Set(unlockedNames.map((n) => `UNLOCKED: ${n}`));
    const lines = missionLines.filter((l) => !shownUnlocks.has(l));
    if (lines.length > 0) {
      this.crashMissionsEl.innerHTML = lines
        .map((l) => `<span class="${crashLineClass(l)}">${l}</span>`)
        .join('');
      this.crashMissionsEl.style.display = '';
    } else {
      this.crashMissionsEl.innerHTML = '';
      this.crashMissionsEl.style.display = 'none';
    }
    // The contained celebration block is visible only when it holds something.
    this.crashCelebrateEl.style.display = unlockedNames.length > 0 || lines.length > 0 ? '' : 'none';

    this.crashShownAt = performance.now();
    this.go('crash');
  }

  /** Enter in-play mode: hide all overlays and turn ON the in-run controls
   *  (`body.playing`). Clears any external-system flag first, so it also serves as the
   *  hand-off from an external menu (vs-CPU picker / 2P lobby) into a real race. */
  hide(): void {
    this.externalMode = false;
    this.go(null);
  }

  /** Hide every shell screen for a PARALLEL external system (e.g. Zen free-roam) that
   *  renders on the canvas and owns its own overlay/controls — WITHOUT entering in-play
   *  mode (no `body.playing`, so the racing touch controls stay hidden). Return via
   *  showStart(). */
  hideForExternal(): void {
    this.externalMode = true;
    this.go(null);
  }

  get isPaused(): boolean {
    return this.current === 'pause';
  }

  /** Open PAUSED from the pause button, Esc/P, or a page going into the
   *  background. This also cancels a resume count. */
  requestPause(): void {
    if (this.current !== null || this.externalMode) return;
    this.opts.onPause();
    this.go('pause');
  }

  stepBack(): void {
    if (this.externalMode || this.current === 'start') return;
    if (this.current === null) {
      this.requestPause();
    } else if (this.current === 'pause' || this.current === 'crash') {
      this.menu();
    } else {
      this.showStart();
    }
  }

  // --- routing ------------------------------------------------------------

  private go(screen: Screen): void {
    this.stopResumeCount();
    const prev = this.current;
    this.current = screen;
    this.startScreen.style.display = screen === 'start' ? 'flex' : 'none';
    if (screen !== 'start') this.renderStartNotice('');
    this.settingsScreen.style.display = screen === 'settings' ? 'flex' : 'none';
    this.carScreen.style.display = screen === 'carpicker' ? 'flex' : 'none';
    this.missionsScreen.style.display = screen === 'missions' ? 'flex' : 'none';
    this.storeScreen.style.display = screen === 'store' ? 'flex' : 'none';
    this.leaderboardScreen.style.display = screen === 'leaderboard' ? 'flex' : 'none';
    this.dailyScreen.style.display = screen === 'daily' ? 'flex' : 'none';
    this.crashScreen.style.display = screen === 'crash' ? 'flex' : 'none';
    if (screen === 'pause') this.renderPause();
    this.pauseScreen.style.display = screen === 'pause' ? 'flex' : 'none';
    if (screen !== null && screen !== prev) {
      const scrollableScreens: Partial<Record<Exclude<Screen, null>, HTMLElement>> = {
        start: this.startScreen,
        settings: this.settingsScreen,
        carpicker: this.carScreen,
        missions: this.missionsScreen,
        daily: this.dailyScreen,
        crash: this.crashScreen,
      };
      const opened = scrollableScreens[screen];
      if (opened) opened.scrollTop = 0;
    }
    // `body.playing` gates the in-run controls (DRIFT + PAUSE) — only while playing.
    // `body.playing` gates the racing touch controls — set only for an actual in-play
    // run, NOT for a parallel external system (Zen owns its own controls).
    document.body.classList.toggle('playing', screen === null && !this.externalMode);

    // Refresh the missions panel from live progression data when it opens.
    if (screen === 'missions' && prev !== 'missions') this.renderMissions();
    // Refresh the store from live progression (balance / owned / equipped) on open,
    // and spin up / tear down the live cosmetic preview (PR3a) with the screen.
    if (screen === 'store' && prev !== 'store') {
      this.renderStore();
      this.opts.store?.onPreviewEnter(this.storePreviewEl);
    } else if (prev === 'store' && screen !== 'store') {
      this.opts.store?.onPreviewExit();
    }
    // Refresh the leaderboard from the store each time it opens (live data).
    if (screen === 'leaderboard' && prev !== 'leaderboard') this.renderLeaderboard();
    // Refresh the daily challenge view from the store each time it opens.
    if (screen === 'daily' && prev !== 'daily') this.renderDaily();

    // Spin up / tear down the 3D car preview with the picker (the rendering
    // layer owns the mesh; it must never run behind the game).
    if (screen === 'carpicker' && prev !== 'carpicker') {
      this.carIndex = this.selectedCarIndex();
      this.renderCar();
      this.opts.onCarPickerEnter(this.carCanvasEl, CARS[this.carIndex].id);
    } else if (prev === 'carpicker' && screen !== 'carpicker') {
      this.opts.onCarPickerExit();
    }
    this.opts.onScreen?.(screen === 'start');
  }

  /** Wire the "more below" scroll cue on a screen that has an inner `.shell-scroll` container: update
   *  the fade on every scroll. (It must ALSO be refreshed after the list (re)renders — the render
   *  methods call refreshScrollCue once the screen is shown + measurable.) */
  private wireScrollCue(s: HTMLElement): void {
    const scroll = s.querySelector('.shell-scroll');
    scroll?.addEventListener('scroll', () => this.refreshScrollCue(s), { passive: true });
  }

  /** Toggle `shows-more` while the inner `.shell-scroll` has content BELOW the fold → the bottom
   *  fade-gradient cue appears. The reliable signal on iOS Safari (its overlay scrollbar auto-hides, so
   *  a player otherwise can't tell the list continues). No-op when nothing overflows (jsdom: sizes 0). */
  private refreshScrollCue(s: HTMLElement): void {
    const scroll = s.querySelector('.shell-scroll') as HTMLElement | null;
    if (!scroll) return;
    const more = scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 4;
    s.classList.toggle('shows-more', more);
  }

  private play(): void {
    this.lastWasDaily = false;
    this.go(null);
    this.opts.onPlay();
  }

  /** Launch TODAY'S daily challenge (OPP-09). Falls back to a normal run if the
   *  daily callback isn't wired (e.g. in tests). */
  private playDaily(): void {
    if (!this.opts.onPlayDaily) return this.play();
    this.lastWasDaily = true;
    this.go(null);
    this.opts.onPlayDaily();
  }

  /** Retry from the crash screen, REPLAYING the same mode the last run used — so
   *  a daily wipeout retries the daily (chasing your best), not a random run. */
  private replay(): void {
    if (this.lastWasDaily) this.playDaily();
    else this.play();
  }

  /** Resume from the pause overlay back into the run. */
  private resumeRun(): void {
    if (this.opts.raceGoesOn?.()) {
      this.opts.onResume();
      this.go(null);
      return;
    }

    this.go(null);
    document.body.classList.remove('playing');
    let remaining: number = UI.resumeCountFrom;
    this.resumeCount.textContent = String(remaining);
    this.resumeCount.hidden = false;
    this.resumeCountTimer = window.setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        this.resumeCount.textContent = String(remaining);
      } else {
        this.stopResumeCount();
        this.opts.onResume();
        this.go(null);
      }
    }, UI.resumeCountStepMs);
  }

  private stopResumeCount(): void {
    window.clearInterval(this.resumeCountTimer);
    this.resumeCountTimer = undefined;
    this.resumeCount.hidden = true;
  }

  /** Abandon the current run and return to the (reset) start screen. */
  private menu(): void {
    this.opts.onMenu();
    this.showStart();
  }

  // --- start screen -------------------------------------------------------

  private buildStart(): HTMLElement {
    const s = screen('shell-start');
    const hint = startHint(playerHands(this.opts.isTouch));
    s.innerHTML =
      // Low-frequency UTILITY nested as small corner icons (out of the primary flow).
      `<div class="shell-utility">` +
      `<button class="shell-utility-btn shell-settings-open" type="button" aria-label="Settings" title="Settings">⚙</button>` +
      `<button class="shell-utility-btn shell-share" type="button" aria-label="Share" title="Share">↗</button>` +
      `</div>` +
      // HEADER: identity + a one-line "what is this" (FTUE) + the two live readouts.
      `<h1 class="shell-title">NEON DRIFT</h1>` +
      `<p class="shell-tagline">A synthwave endless racer — weave through traffic and chase the neon horizon.</p>` +
      `<p class="shell-start-notice" role="alert" style="display:none"></p>` +
      `<p class="shell-best"></p>` +
      `<p class="shell-credits"></p>` +
      // PRIMARY: the one dominant action.
      `<button class="shell-btn shell-play" type="button">PLAY</button>` +
      `<p class="shell-hint">${hint}</p>` +
      // SECONDARY: two grouped tiers (MODES / GARAGE), built from the data lists below.
      this.menuGroup('MODES', this.modeItems()) +
      this.menuGroup('GARAGE', this.garageItems());

    s.querySelector('.shell-play')!.addEventListener('click', () => this.play());
    s.querySelector('.shell-settings-open')!.addEventListener('click', () => this.go('settings'));
    s.querySelector('.shell-share')!.addEventListener('click', () => this.doShare());
    // Wire the two groups from the SAME data that rendered them (every action preserved).
    for (const item of [...this.modeItems(), ...this.garageItems()]) {
      if (!item.present) continue;
      s.querySelector(`.${item.cls}`)!.addEventListener('click', item.onTap);
    }
    return s;
  }

  /**
   * MODES group — the alternate ways to play. DATA-DRIVEN: a future mode is ONE entry
   * here, not another loose top-level button (the reorg's whole point). Each item keeps
   * its existing class so selectors/handlers are unchanged; only the presentation moves.
   */
  private modeItems(): MenuItem[] {
    return [
      { cls: 'shell-daily-open', label: 'DAILY', present: !!this.opts.daily, onTap: () => this.go('daily') },
      {
        cls: 'shell-vscpu-open',
        label: 'VS COMPUTER',
        present: !!this.opts.onVsComputer,
        onTap: () => {
          // The picker is a MENU, not a run — hide as an EXTERNAL system (like Zen) so
          // `body.playing` stays OFF and no ghost pause/slow-mo control sits under the
          // modal (audit #191). Real play mode is entered when the race starts (onRacing).
          this.hideForExternal();
          this.opts.onVsComputer?.();
        },
      },
      {
        cls: 'shell-mp-open',
        label: '2P RACE',
        present: !!this.opts.onMultiplayer,
        onTap: () => {
          // The Host/Join lobby is a MENU, not a run — hide as an EXTERNAL system so
          // `body.playing` stays OFF (no ghost pause/slow-mo under the modal, audit #191).
          // Real play mode is entered when the lockstep race starts (onRacing).
          this.hideForExternal();
          this.opts.onMultiplayer?.();
        },
      },
      {
        cls: 'shell-zen-open',
        label: 'ZEN',
        present: !!this.opts.onZen,
        onTap: () => {
          this.hideForExternal();
          this.opts.onZen?.();
        },
      },
    ];
  }

  /** GARAGE group — browse / manage / progression. DATA-DRIVEN (see modeItems). */
  private garageItems(): MenuItem[] {
    return [
      { cls: 'shell-cars', label: 'CARS', present: true, onTap: () => this.go('carpicker') },
      { cls: 'shell-store-open', label: 'STORE', present: !!this.opts.store, onTap: () => this.go('store') },
      { cls: 'shell-missions-open', label: 'MISSIONS', present: !!this.opts.missions, onTap: () => this.go('missions') },
      { cls: 'shell-leaderboard-open', label: 'SCORES', present: true, onTap: () => this.go('leaderboard') },
    ];
  }

  /** A titled SECONDARY group of tiles (a quiet section label + a tap grid). Renders
   *  nothing if the group is empty (so an all-unwired group never shows a bare label). */
  private menuGroup(label: string, items: MenuItem[]): string {
    const tiles = items
      .filter((i) => i.present)
      .map((i) => `<button class="shell-tile ${i.cls}" type="button">${i.label}</button>`)
      .join('');
    if (!tiles) return '';
    return (
      `<section class="shell-menu-group">` +
      `<span class="shell-menu-group-label">${label}</span>` +
      `<div class="shell-menu-tiles">${tiles}</div>` +
      `</section>`
    );
  }

  private bestLine(best: BestRun): string {
    if (best.score <= 0 && best.distance <= 0) return 'NO RUNS YET';
    return `BEST  ${Math.round(best.score)} · ${usDistance(best.distance)}`;
  }

  // --- settings panel -----------------------------------------------------

  private buildSettings(): HTMLElement {
    const s = screen('shell-settings');
    s.innerHTML =
      `<h2 class="shell-subtitle">SETTINGS</h2>` +
      `<div class="shell-setting">` +
      `<span class="shell-setting-label">Sound</span>` +
      `<button class="shell-btn shell-toggle shell-toggle-sound" type="button" role="switch">` +
      `<span class="shell-toggle-value">ON</span></button>` +
      `</div>` +
      `<div class="shell-setting">` +
      `<span class="shell-setting-label">Music</span>` +
      `<button class="shell-btn shell-toggle shell-toggle-music" type="button" role="switch">` +
      `<span class="shell-music-value">ON</span></button>` +
      `</div>` +
      // Retro FX: the graphics-quality HIGH/LOW lever. ON = full neon glow (bloom +
      // cinematic grade). OFF = LOW — skips the WHOLE post pipeline incl. the expensive
      // bloom + renders direct, a real perf fallback for weaker GPUs.
      `<div class="shell-setting">` +
      `<span class="shell-setting-label">Retro FX</span>` +
      `<button class="shell-btn shell-toggle shell-toggle-fx" type="button" role="switch">` +
      `<span class="shell-fx-value">ON</span></button>` +
      `</div>` +
      // Cinematic FX: the fullscreen grade pass (aberration / scanlines / grain /
      // vignette), independent of bloom. OFF keeps the glow but drops the fullscreen
      // shader — a fill-rate win on mobile GPUs. No effect while Retro FX is off.
      `<div class="shell-setting">` +
      `<span class="shell-setting-label">Cinematic FX</span>` +
      `<button class="shell-btn shell-toggle shell-toggle-cine" type="button" role="switch">` +
      `<span class="shell-cine-value">ON</span></button>` +
      `</div>` +
      // Rival Ghost: race a translucent replay of your best run for the mode.
      `<div class="shell-setting">` +
      `<span class="shell-setting-label">Rival Ghost</span>` +
      `<button class="shell-btn shell-toggle shell-toggle-ghost" type="button" role="switch">` +
      `<span class="shell-ghost-value">OFF</span></button>` +
      `</div>` +
      `<button class="shell-btn shell-btn--ghost shell-close" type="button">CLOSE</button>`;

    s.querySelector('.shell-toggle-sound')!.addEventListener('click', () => this.toggleSound());
    s.querySelector('.shell-toggle-music')!.addEventListener('click', () => this.toggleMusic());
    s.querySelector('.shell-toggle-fx')!.addEventListener('click', () => this.toggleFx());
    s.querySelector('.shell-toggle-cine')!.addEventListener('click', () => this.toggleCine());
    s.querySelector('.shell-toggle-ghost')!.addEventListener('click', () => this.toggleGhost());
    s.querySelector('.shell-close')!.addEventListener('click', () => this.go('start'));
    return s;
  }

  private toggleGhost(): void {
    const next = !this.settings.get('ghostRace');
    this.settings.set('ghostRace', next);
    this.opts.onGhostRaceChange?.(next);
    this.renderGhost();
  }

  private renderGhost(): void {
    const on = this.settings.get('ghostRace');
    this.ghostValueEl.textContent = on ? 'ON' : 'OFF';
    const toggle = this.settingsScreen.querySelector('.shell-toggle-ghost')!;
    toggle.classList.toggle('shell-toggle--on', on);
    toggle.setAttribute('aria-checked', String(on));
  }

  private toggleFx(): void {
    const nextLowFx = !this.settings.get('lowFx');
    this.settings.set('lowFx', nextLowFx);
    this.opts.onLowFxChange?.(nextLowFx); // enable/disable the cinematic pass
    this.renderFx();
  }

  private renderFx(): void {
    const on = !this.settings.get('lowFx'); // FX ON = bloom + composer
    this.fxValueEl.textContent = on ? 'ON' : 'OFF';
    const toggle = this.settingsScreen.querySelector('.shell-toggle-fx')!;
    toggle.classList.toggle('shell-toggle--on', on);
    toggle.setAttribute('aria-checked', String(on));
  }

  private toggleCine(): void {
    const next = !this.settings.get('cinematicFx');
    this.settings.set('cinematicFx', next);
    this.opts.onCinematicFxChange?.(next);
    this.renderCine();
  }

  private renderCine(): void {
    const on = this.settings.get('cinematicFx');
    this.cineValueEl.textContent = on ? 'ON' : 'OFF';
    const toggle = this.settingsScreen.querySelector('.shell-toggle-cine')!;
    toggle.classList.toggle('shell-toggle--on', on);
    toggle.setAttribute('aria-checked', String(on));
  }

  /** Toggle the shared sound setting used by Settings, pause and Zen. */
  toggleSound(): boolean {
    const next = !this.settings.get('soundEnabled');
    this.settings.set('soundEnabled', next);
    this.audio.setEnabled(next); // immediate, no restart
    this.renderSound();
    return next;
  }

  private renderSound(): void {
    const on = this.settings.get('soundEnabled');
    this.soundValueEl.textContent = on ? 'ON' : 'OFF';
    const toggle = this.settingsScreen.querySelector('.shell-toggle-sound')!;
    toggle.classList.toggle('shell-toggle--on', on);
    toggle.setAttribute('aria-checked', String(on));
    this.renderPauseSwitch('shell-pause-sound', 'SOUND', on);
  }

  private toggleMusic(): void {
    const next = !this.settings.get('musicEnabled');
    this.settings.set('musicEnabled', next);
    this.audio.setMusicEnabled(next);
    this.renderMusic();
  }

  private renderMusic(): void {
    const on = this.settings.get('musicEnabled');
    this.musicValueEl.textContent = on ? 'ON' : 'OFF';
    const toggle = this.settingsScreen.querySelector('.shell-toggle-music')!;
    toggle.classList.toggle('shell-toggle--on', on);
    toggle.setAttribute('aria-checked', String(on));
    this.renderPauseSwitch('shell-pause-music', 'MUSIC', on);
  }

  // --- car picker (cosmetic) ---------------------------------------------

  private buildCarPicker(): HTMLElement {
    const s = screen('shell-carpicker');
    s.innerHTML =
      `<h2 class="shell-subtitle">SELECT CAR</h2>` +
      `<div class="shell-car-stage">` +
      `<button class="shell-btn shell-arrow shell-prev" type="button" aria-label="previous car">‹</button>` +
      `<div class="shell-car-canvas"></div>` +
      `<button class="shell-btn shell-arrow shell-next" type="button" aria-label="next car">›</button>` +
      `</div>` +
      `<p class="shell-car-name"></p>` +
      `<p class="shell-car-tagline"></p>` +
      `<p class="shell-car-playstyle"></p>` +
      `<p class="shell-car-slowmo"></p>` +
      `<p class="shell-car-lock"></p>` +
      `<div class="shell-car-stats">` +
      this.statRow('SPEED', 'speed') +
      this.statRow('GRIP', 'grip') +
      this.statRow('AGILITY', 'agility') +
      `</div>` +
      `<div class="shell-car-dots"></div>` +
      `<button class="shell-btn shell-btn--ghost shell-close" type="button">DONE</button>`;

    s.querySelector('.shell-prev')!.addEventListener('click', () => this.cycleCar(-1));
    s.querySelector('.shell-next')!.addEventListener('click', () => this.cycleCar(1));
    s.querySelector('.shell-close')!.addEventListener('click', () => this.go('start'));

    // Swipe to cycle (touch parity with the arrows).
    const stage = s.querySelector('.shell-car-stage') as HTMLElement;
    let startX = 0;
    stage.addEventListener(
      'touchstart',
      (e) => {
        startX = e.changedTouches[0].clientX;
      },
      { passive: true },
    );
    stage.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) >= UI.carSwipeThresholdPx) this.cycleCar(dx < 0 ? 1 : -1);
    });
    return s;
  }

  /** One stat row markup; the fill width is set per car in renderCar(). */
  private statRow(label: string, key: string): string {
    return (
      `<div class="shell-stat">` +
      `<span class="shell-stat-label">${label}</span>` +
      `<div class="shell-stat-track"><div class="shell-stat-fill" data-stat="${key}"></div></div>` +
      `</div>`
    );
  }

  private selectedCarIndex(): number {
    const selectedCarId = this.settings.get('selectedCarId');
    return Math.max(0, CARS.findIndex((car) => car.id === selectedCarId));
  }

  private selectCar(carId: string): void {
    if (this.opts.carLock?.(carId)) return;
    this.settings.set('selectedCarId', carId);
    this.opts.applyCar(carId);
  }

  private cycleCar(dir: number): void {
    this.carIndex = (this.carIndex + dir + CARS.length) % CARS.length;
    const carId = CARS[this.carIndex].id;
    this.selectCar(carId);
    this.opts.onCarPickerCar(carId); // preview locked cars too
    this.renderCar();
  }

  private renderCar(): void {
    const car = CARS[this.carIndex];
    const lock = this.opts.carLock?.(car.id) ?? null;
    this.carNameEl.textContent = car.displayName;
    this.carTaglineEl.textContent = car.tagline ?? '';
    // Scoring-playstyle line (OPP-07b) — beneath the handling tagline so the
    // combo build/window tradeoff is readable, not just felt.
    this.carPlaystyleEl.textContent = car.scoringTagline ?? '';
    // Slow-mo line (PR2) — beneath the scoring line so the slow-mo↔agility
    // tradeoff is readable too.
    this.carSlowMoEl.textContent = car.slowMoTagline ?? '';

    // Locked cars show their requirement + live progress; unlocked ones clear it.
    this.carScreen.classList.toggle('locked', !!lock);
    this.carLockEl.textContent = lock ? `🔒 ${lock.label} · ${Math.floor(lock.have)}/${lock.need}` : '';

    // Stat bars — DERIVED from the same handling multipliers the sim uses
    // (carStats), tinted with the car's glow so they read with the preview. A
    // locked car dims its bars (greyed) so it reads as not-yet-available.
    const stats = carStats(handlingFor(car.id));
    const glow = lock ? '#6a6a7a' : cssHex(car.cosmetic.glow);
    const setBar = (key: keyof typeof stats) => {
      const fill = this.carStatsEl.querySelector(`[data-stat="${key}"]`) as HTMLElement | null;
      if (!fill) return;
      fill.style.width = `${Math.round(stats[key] * 100)}%`;
      fill.style.background = glow;
      fill.style.boxShadow = lock ? 'none' : `0 0 8px ${glow}`;
    };
    setBar('speed');
    setBar('grip');
    setBar('agility');

    // Page dots.
    this.carDotsEl.innerHTML = CARS.map(
      (_, i) => `<span class="shell-dot${i === this.carIndex ? ' shell-dot--on' : ''}"></span>`,
    ).join('');
  }

  // --- missions panel -----------------------------------------------------

  private buildMissions(): HTMLElement {
    const s = screen('shell-missions');
    s.innerHTML =
      `<h2 class="shell-subtitle">MISSIONS</h2>` +
      `<p class="shell-rank"></p>` +
      `<div class="shell-missions-list"></div>` +
      `<div class="shell-startbiome">` +
      `<span class="shell-startbiome-label">STARTING BIOME</span>` +
      `<div class="shell-startbiome-row">` +
      `<button class="shell-btn shell-arrow shell-sb-prev" type="button" aria-label="previous biome">‹</button>` +
      `<span class="shell-sb-name"></span>` +
      `<button class="shell-btn shell-arrow shell-sb-next" type="button" aria-label="next biome">›</button>` +
      `</div>` +
      `<p class="shell-sb-req"></p>` +
      `</div>` +
      `<button class="shell-btn shell-btn--ghost shell-close-missions" type="button">DONE</button>`;

    s.querySelector('.shell-sb-prev')!.addEventListener('click', () => this.cycleStartBiome(-1));
    s.querySelector('.shell-sb-next')!.addEventListener('click', () => this.cycleStartBiome(1));
    s.querySelector('.shell-close-missions')!.addEventListener('click', () => this.showStart());
    return s;
  }

  /** The STORE screen (PROG-1 PR2): browse + buy cars / cosmetics, equip cosmetics.
   *  Lists are (re)rendered from live data; clicks are delegated so dynamic rows need
   *  no per-row listeners. */
  private buildStore(): HTMLElement {
    const s = screen('shell-store');
    s.innerHTML =
      // FIXED top-left BACK — always visible (kid-safety, audit #190): the store's only other exit is
      // the DONE button BELOW the long cosmetics list, off-screen on a phone → a trap (a player got
      // stuck, browser-back the only way out). This stays put at the safe-area top, never scrolls away.
      `<button class="shell-back shell-back-store" type="button" aria-label="Back to menu">‹ BACK</button>` +
      // The content SCROLLS in an inner container (same pattern as the leaderboard) so the long cosmetics
      // list is reachable AND the .shell-scroll-cue fade below makes it clear there's more (iOS Safari).
      `<div class="shell-scroll">` +
      `<h2 class="shell-subtitle">STORE</h2>` +
      `<p class="shell-store-balance"></p>` +
      // How-to-earn hint (audit #191, F5): a fresh profile has 0 ★ and every price reads
      // as a dead button — say where credits come from. Accurate to runCredits() (every
      // run earns from score+distance) + the race/daily bonuses.
      `<p class="shell-store-earn">earn ★ by racing</p>` +
      `<div class="shell-store-preview"></div>` +
      `<h3 class="shell-store-heading">CARS</h3>` +
      `<div class="shell-store-cars shell-store-list"></div>` +
      `<h3 class="shell-store-heading">COSMETICS</h3>` +
      `<p class="shell-store-try">${this.opts.isTouch ? 'tap' : 'point at'} one to see it on your car</p>` +
      `<div class="shell-store-cosmetics shell-store-list"></div>` +
      `<button class="shell-btn shell-btn--ghost shell-close-store" type="button">DONE</button>` +
      `</div>` +
      `<div class="shell-scroll-cue" aria-hidden="true"></div>`;

    s.querySelector('.shell-back-store')!.addEventListener('click', () => this.showStart());
    s.querySelector('.shell-close-store')!.addEventListener('click', () => this.showStart());
    this.wireScrollCue(s);
    // Store row buttons share a delegated click listener.
    const onClick = (e: Event) => {
      const btn = (e.target as HTMLElement).closest('button[data-action]') as HTMLButtonElement | null;
      if (!btn || btn.disabled || !this.opts.store) return;
      const id = btn.dataset.id ?? '';
      if (btn.dataset.action === 'buy-car') this.opts.store.buyCar(id);
      else if (btn.dataset.action === 'drive-car') this.selectCar(id);
      else if (btn.dataset.action === 'buy-cosmetic') this.opts.store.buyCosmetic(id);
      else if (btn.dataset.action === 'equip') this.opts.store.equip(btn.dataset.slot ?? '', id);
      this.renderStore(); // reflect the new balance / owned / equipped state
    };
    s.querySelector('.shell-store-cars')!.addEventListener('click', onClick);
    const cosmeticsEl = s.querySelector('.shell-store-cosmetics')!;
    cosmeticsEl.addEventListener('click', onClick);
    // Tapping, hovering, or focusing a cosmetic row previews it on the car.
    // Leaving reverts to the equipped item.
    const preview = (e: Event) => {
      const row = (e.target as HTMLElement).closest('.shell-store-row[data-cos-slot]') as HTMLElement | null;
      if (!row) return;
      this.opts.store?.previewCosmetic(row.dataset.cosSlot ?? '', row.dataset.cosId ?? '');
    };
    const unpreview = (e: Event) => {
      const row = (e.target as HTMLElement).closest('.shell-store-row[data-cos-slot]') as HTMLElement | null;
      if (!row) return;
      this.opts.store?.previewCosmetic(row.dataset.cosSlot ?? '', null); // back to equipped
    };
    cosmeticsEl.addEventListener('click', preview);
    cosmeticsEl.addEventListener('mouseover', preview);
    cosmeticsEl.addEventListener('mouseout', unpreview);
    cosmeticsEl.addEventListener('focusin', preview);
    cosmeticsEl.addEventListener('focusout', unpreview);
    return s;
  }

  /** Render the store lists + balance from live progression data. */
  private renderStore(): void {
    const store = this.opts.store;
    if (!store) return;
    const bal = Math.round(store.balance());
    this.storeBalanceEl.textContent = `★ ${bal} ${creditWord(bal)}`;

    const selectedCarId = this.settings.get('selectedCarId');
    this.storeCarsEl.innerHTML = store
      .cars()
      .map((c) => {
        let right: string;
        if (!c.owned) {
          right = `<button class="shell-btn shell-store-buy" type="button" data-action="buy-car" data-id="${c.id}"${c.affordable ? '' : ' disabled'}>${c.affordable ? '' : '🔒 '}${c.price} ★</button>`;
        } else if (c.id === selectedCarId) {
          right = `<span class="shell-store-owned">DRIVING</span>`;
        } else {
          right = `<button class="shell-btn shell-store-equip" type="button" data-action="drive-car" data-id="${c.id}">DRIVE</button>`;
        }
        return `<div class="shell-store-row"><span class="shell-store-name">${c.name}</span>${right}</div>`;
      })
      .join('');

    this.storeCosmeticsEl.innerHTML = store
      .cosmetics()
      .map((c) => {
        const swatch = `<span class="shell-store-swatch" style="background:${c.color};box-shadow:0 0 6px ${c.color};"></span>`;
        let right: string;
        if (!c.owned) {
          right = `<button class="shell-btn shell-store-buy" type="button" data-action="buy-cosmetic" data-id="${c.id}"${c.affordable ? '' : ' disabled'}>${c.affordable ? '' : '🔒 '}${c.price} ★</button>`;
        } else if (c.equipped) {
          right = `<span class="shell-store-owned">EQUIPPED</span>`;
        } else {
          right = `<button class="shell-btn shell-store-equip" type="button" data-action="equip" data-slot="${c.slot}" data-id="${c.id}">EQUIP</button>`;
        }
        return `<div class="shell-store-row" data-cos-slot="${c.slot}" data-cos-id="${c.id}" tabindex="0">${swatch}<span class="shell-store-name">${c.name}</span>${right}</div>`;
      })
      .join('');
    this.refreshScrollCue(this.storeScreen); // the list height just changed → re-check "more below"
  }

  /** Render the missions panel from the live progression data (on open). */
  private renderMissions(): void {
    const m = this.opts.missions;
    if (!m) return;

    const rank = m.rank();
    this.rankEl.innerHTML =
      `<span class="shell-rank-name">${rank.name}</span> · ${rank.completed} missions` +
      (rank.nextName
        ? ` · next: <b>${rank.nextName}</b> in ${rank.toNext} (${rank.nextUnlock})`
        : ' · MAX RANK');

    // Active missions with progress bars (rebuilt on open — at most 3 rows).
    this.missionsListEl.innerHTML = m
      .active()
      .map((v) => {
        const pct = Math.round((v.have / Math.max(1, v.need)) * 100);
        return (
          `<div class="shell-mission${v.done ? ' done' : ''}">` +
          `<span class="shell-mission-label">${v.done ? '✓ ' : ''}${v.label}</span>` +
          `<div class="shell-mission-track"><div class="shell-mission-fill" style="width:${pct}%"></div></div>` +
          `<span class="shell-mission-count">${missionCount(v)}</span>` +
          `</div>`
        );
      })
      .join('');

    // Start-biome selector starts on the currently-selected option.
    const biomes = m.startBiomes();
    const sel = biomes.findIndex((b) => b.selected);
    this.sbIndex = sel >= 0 ? sel : 0;
    this.renderStartBiome();
  }

  private cycleStartBiome(dir: number): void {
    const m = this.opts.missions;
    if (!m) return;
    const biomes = m.startBiomes();
    this.sbIndex = (this.sbIndex + dir + biomes.length) % biomes.length;
    const b = biomes[this.sbIndex];
    // Only an UNLOCKED biome can be chosen (cosmetic gating — never gameplay).
    if (b.unlocked) m.selectStartBiome(b.index);
    this.renderStartBiome();
  }

  private renderStartBiome(): void {
    const m = this.opts.missions;
    if (!m) return;
    const b = m.startBiomes()[this.sbIndex];
    if (!b) return;
    this.sbNameEl.textContent = b.name;
    this.missionsScreen.classList.toggle('sb-locked', !b.unlocked);
    this.sbReqEl.textContent = b.unlocked ? (b.selected ? '✓ selected' : 'tap an arrow to select') : `🔒 ${b.requirement ?? 'locked'}`;
  }

  // --- leaderboard view ---------------------------------------------------

  private buildLeaderboard(): HTMLElement {
    const s = screen('shell-leaderboard');
    s.innerHTML =
      // FIXED top-left BACK — always visible (same .shell-back as the store, #180): the scores list +
      // best-per-car list can run long, and the only other exit (DONE) is at the BOTTOM. This stays put.
      `<button class="shell-back shell-back-leaderboard" type="button" aria-label="Back to menu">‹ BACK</button>` +
      // The content SCROLLS in an inner container (the screen itself stays put so the BACK floats over
      // it). The .shell-scroll-cue fade below signals "more below" — reliable on iOS Safari, where the
      // overlay scrollbar auto-hides so a player can't otherwise tell the list continues.
      `<div class="shell-scroll">` +
      `<h2 class="shell-subtitle">SCORES</h2>` +
      `<div class="shell-lb-list"></div>` +
      `<h3 class="shell-lb-heading">BEST PER CAR</h3>` +
      `<div class="shell-lb-cars"></div>` +
      `<button class="shell-btn shell-btn--ghost shell-close-leaderboard" type="button">DONE</button>` +
      `</div>` +
      `<div class="shell-scroll-cue" aria-hidden="true"></div>`;
    s.querySelector('.shell-back-leaderboard')!.addEventListener('click', () => this.showStart());
    s.querySelector('.shell-close-leaderboard')!.addEventListener('click', () => this.showStart());
    this.wireScrollCue(s);
    return s;
  }

  /** Display name for a recorded run's car ('—' for a migrated legacy entry). */
  private carLabel(carId: string): string {
    return carId ? carById(carId).displayName : '—';
  }

  /** Render the leaderboard view from the store (on open). Top runs + per-car. */
  private renderLeaderboard(): void {
    const top = this.leaderboard.top();
    if (top.length === 0) {
      this.leaderboardListEl.innerHTML = `<p class="shell-lb-empty">NO RUNS YET</p>`;
    } else {
      this.leaderboardListEl.innerHTML = top
        .map(
          (e, i) =>
            `<div class="shell-lb-row${i === 0 ? ' shell-lb-row--top' : ''}">` +
            `<span class="shell-lb-rank">#${i + 1}</span>` +
            `<span class="shell-lb-score">${fmtNum(e.score)}</span>` +
            `<span class="shell-lb-dist">${usDistance(e.distance)}</span>` +
            `<span class="shell-lb-car">${this.carLabel(e.carId)}</span>` +
            `<span class="shell-lb-date">${fmtDate(e.date)}</span>` +
            `</div>`,
        )
        .join('');
    }

    const cars = this.leaderboard.perCarBests();
    this.leaderboardCarsEl.innerHTML =
      cars.length === 0
        ? `<p class="shell-lb-empty">—</p>`
        : cars
            .map(
              (c) =>
                `<div class="shell-lb-row">` +
                `<span class="shell-lb-car">${this.carLabel(c.carId)}</span>` +
                `<span class="shell-lb-score">${fmtNum(c.score)}</span>` +
                `<span class="shell-lb-dist">${usDistance(c.distance)}</span>` +
                `<span class="shell-lb-date">${fmtDate(c.date)}</span>` +
                `</div>`,
            )
            .join('');
    this.refreshScrollCue(this.leaderboardScreen); // lists just populated → re-check "more below"
  }

  // --- daily challenge view (OPP-09) --------------------------------------

  private buildDaily(): HTMLElement {
    const s = screen('shell-daily');
    s.innerHTML =
      `<h2 class="shell-subtitle">DAILY CHALLENGE</h2>` +
      `<p class="shell-daily-rule"><span class="nowrap">Steer through the gap in every gate</span> ` +
      `<span class="nowrap">· ${SLALOM.lives} misses end the run</span></p>` +
      `<p class="shell-daily-sub">The same road all day · chase your own best</p>` +
      `<button class="shell-btn shell-play-daily" type="button">PLAY TODAY'S CHALLENGE</button>` +
      `<p class="shell-daily-today"></p>` +
      `<p class="shell-daily-streak"></p>` +
      `<h3 class="shell-lb-heading">LAST 7 DAYS</h3>` +
      `<div class="shell-daily-history"></div>` +
      `<button class="shell-btn shell-btn--ghost shell-close-daily" type="button">DONE</button>`;
    s.querySelector('.shell-play-daily')!.addEventListener('click', () => this.playDaily());
    s.querySelector('.shell-close-daily')!.addEventListener('click', () => this.showStart());
    return s;
  }

  /** Render the daily view from the store (on open): today's best + run count,
   *  and the rolling 7-day history. */
  private renderDaily(): void {
    const d = this.opts.daily;
    if (!d) return;

    const today = d.today();
    this.dailyTodayEl.textContent =
      today && today.runs > 0
        ? `TODAY: ${fmtNum(today.bestScore)} · ${usDistance(today.bestDistance)} · ${today.runs} run${today.runs === 1 ? '' : 's'}`
        : 'TODAY: not played yet';

    const streak = streakLine(d.streak?.() ?? 0, (today?.runs ?? 0) > 0);
    this.dailyStreakEl.textContent = streak;
    this.dailyStreakEl.style.display = streak ? '' : 'none';

    const history = d.history();
    this.dailyHistoryEl.innerHTML =
      history.length === 0
        ? `<p class="shell-lb-empty">NO DAILIES YET</p>`
        : history
            .map(
              (e) =>
                `<div class="shell-lb-row shell-daily-row">` +
                `<span class="shell-lb-date">${fmtDateKey(e.dateKey)}</span>` +
                `<span class="shell-lb-score">${fmtNum(e.bestScore)}</span>` +
                `<span class="shell-lb-dist">${usDistance(e.bestDistance)}</span>` +
                `<span class="shell-lb-car">${this.carLabel(e.bestCarId)}</span>` +
                `</div>`,
            )
            .join('');
  }

  // --- crash screen -------------------------------------------------------

  /** Game-over placement callout. For a DAILY run (OPP-09): the daily badge and
   *  streak goal. Otherwise the OPP-15 board placement +
   *  nearest higher score to chase. Lines hide when nothing's earned. The two
   *  paths are mutually exclusive — daily + main board never mix. */
  private renderPlacement(placement: RunPlacement | null, daily: DailyResult | null = null): void {
    let badge = '';
    let target = '';
    if (daily) {
      badge = daily.isBest ? 'DAILY BEST!' : `DAILY · RUN #${daily.runs}`;
      target = daily.dayOver ? streakLine(this.opts.daily?.streak?.() ?? 0, false) : streakLine(daily.streak, true);
    } else if (placement) {
      if (placement.rank === 1) {
        badge = 'NEW BEST!'; // #1 implies the car best too — keep it to one punch
      } else {
        const parts: string[] = [];
        if (placement.rank !== null) parts.push(`NEW #${placement.rank}!`);
        if (placement.isCarBest) parts.push(`BEST IN ${this.carLabel(placement.carId).toUpperCase()}`);
        badge = parts.join('  ·  ');
      }
      if (placement.target) target = `just ${fmtNum(placement.target.gap)} from #${placement.target.rank}`;
    }
    if (badge) {
      this.crashPlacementEl.textContent = badge;
      this.crashPlacementEl.style.display = '';
      if (typeof this.crashPlacementEl.animate === 'function') {
        this.crashPlacementEl.animate(
          [
            { opacity: 0, transform: 'scale(0.9)' },
            { opacity: 1, transform: 'scale(1.06)', offset: 0.6 },
            { opacity: 1, transform: 'scale(1)' },
          ],
          { duration: 600, easing: 'ease-out', delay: UI.crashRevealMs, fill: 'backwards' },
        );
      }
    } else {
      this.crashPlacementEl.textContent = '';
      this.crashPlacementEl.style.display = 'none';
    }

    if (target) {
      this.crashTargetEl.textContent = target;
      this.crashTargetEl.style.display = '';
    } else {
      this.crashTargetEl.textContent = '';
      this.crashTargetEl.style.display = 'none';
    }
  }

  private buildCrash(): HTMLElement {
    const s = screen('shell-crash');
    s.style.setProperty('--crash-reveal', `${UI.crashRevealMs}ms`);
    s.innerHTML =
      `<h1 class="shell-title shell-wipeout">WIPEOUT</h1>` +
      `<p class="shell-crash-line shell-crash-score"></p>` +
      `<p class="shell-crash-placement"></p>` +
      `<p class="shell-crash-combo"></p>` +
      // Unlock banner + mission/rank lines grouped into ONE contained block (audit
      // #191, F6) so the celebration reads as a single unit, not loose alternating
      // strata. Toggled as a whole in showCrash when there's anything to celebrate.
      `<div class="shell-crash-celebrate">` +
      `<p class="shell-crash-unlock"></p>` +
      `<div class="shell-crash-missions"></div>` +
      `</div>` +
      `<p class="shell-crash-line shell-crash-best"></p>` +
      `<p class="shell-crash-credits"></p>` +
      `<p class="shell-crash-target"></p>` +
      `<p class="shell-crash-next"></p>` +
      `<button class="shell-btn shell-play-again" type="button">PLAY AGAIN</button>` +
      `<div class="shell-row">` +
      `<button class="shell-btn shell-btn--ghost shell-menu" type="button">MENU</button>` +
      `<button class="shell-btn shell-btn--ghost shell-share" type="button">SHARE</button>` +
      `</div>` +
      // A phone has no Esc key, so the hint names the control the player has (as buildPause does).
      `<p class="shell-hint">${this.opts.isTouch ? 'tap to retry · MENU to leave' : 'tap / any key to retry · Esc for menu'}</p>`;

    s.querySelector('.shell-play-again')!.addEventListener('click', () => this.replay());
    s.querySelector('.shell-menu')!.addEventListener('click', () => this.menu());
    s.querySelector('.shell-share')!.addEventListener('click', () => this.doShare());
    // A backdrop tap can retry once the delay has passed.
    s.addEventListener('click', (e) => {
      if (e.target === s && crashKeyRetries(performance.now() - this.crashShownAt, false)) this.replay();
    });
    return s;
  }

  // --- pause overlay ------------------------------------------------------

  private buildPause(): HTMLElement {
    const s = screen('shell-pause');
    s.innerHTML =
      `<h2 class="shell-subtitle"></h2>` +
      `<button class="shell-btn shell-resume" type="button">RESUME</button>` +
      `<button class="shell-btn shell-btn--ghost shell-quit" type="button">QUIT TO MENU</button>` +
      `<div class="shell-row">` +
      `<button class="shell-btn shell-toggle shell-pause-switch shell-pause-sound" type="button" role="switch" aria-label="Sound"></button>` +
      `<button class="shell-btn shell-toggle shell-pause-switch shell-pause-music" type="button" role="switch" aria-label="Music"></button>` +
      `</div>` +
      `<p class="shell-hint"></p>`;
    s.querySelector('.shell-resume')!.addEventListener('click', () => this.resumeRun());
    s.querySelector('.shell-quit')!.addEventListener('click', () => this.menu());
    s.querySelector('.shell-pause-sound')!.addEventListener('click', () => this.toggleSound());
    s.querySelector('.shell-pause-music')!.addEventListener('click', () => this.toggleMusic());
    return s;
  }

  private renderPauseSwitch(cls: string, name: string, on: boolean): void {
    const toggle = this.pauseScreen.querySelector(`.${cls}`)!;
    toggle.textContent = `${name} ${on ? 'ON' : 'OFF'}`;
    toggle.classList.toggle('shell-toggle--on', on);
    toggle.setAttribute('aria-checked', String(on));
  }

  private renderPause(): void {
    const { isTouch, raceGoesOn } = this.opts;
    const liveRace = raceGoesOn?.() ?? false;
    this.pauseScreen.querySelector('.shell-subtitle')!.textContent = liveRace ? 'RACE STILL ON' : 'PAUSED';
    const hint = this.pauseScreen.querySelector('.shell-hint')!;
    if (liveRace) {
      hint.textContent = isTouch ? 'Your rival is still driving · tap RESUME to drive' : 'Your rival is still driving · Esc / P to drive';
    } else {
      hint.textContent = isTouch ? 'tap RESUME to continue' : 'Esc / P to resume';
    }
  }

  // --- share --------------------------------------------------------------

  private doShare(): void {
    // Called synchronously from the click handler (iOS transient-activation).
    share({ title: 'Neon Drift', url: this.opts.shareUrl }, this.root);
  }

  // --- keyboard -----------------------------------------------------------

  private onKeyDown(e: KeyboardEvent): void {
    // Never hijack keys meant for a focused TEXT FIELD (the MP join-code input, and
    // any future field) — this global handler would otherwise preventDefault e.g. the
    // pause key 'P', swallowing it before the input receives it. Bail so the field
    // gets the keystroke; pause still works when nothing is focused / during a run.
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;

    // In play (no overlay): Esc / P pauses.
    if (this.current === null) {
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        this.requestPause();
      }
      return;
    }
    switch (this.current) {
      case 'pause':
        // Esc / P resume; buttons handle their own Enter/Space activation.
        if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
          e.preventDefault();
          this.resumeRun();
        }
        break;
      case 'start':
        if (!startsRun(e)) return;
        if ((e.key === 'Enter' || e.key === ' ') && this.focusedNonPlayButton()) return;
        e.preventDefault();
        this.play();
        break;
      case 'crash':
        if (e.key === 'Escape') {
          e.preventDefault();
          this.menu();
          return;
        }
        if (!startsRun(e)) return;
        if ((e.key === 'Enter' || e.key === ' ') && this.focusedNonPlayButton()) return;
        e.preventDefault();
        if (!crashKeyRetries(performance.now() - this.crashShownAt, e.repeat)) return;
        this.replay();
        break;
      case 'carpicker':
        if (e.key === 'Enter' && this.buttonFocusedIn(this.carScreen)) return;
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          this.cycleCar(-1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          this.cycleCar(1);
        } else if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          this.go('start');
        }
        break;
      case 'missions':
        if (e.key === 'Enter' && this.buttonFocusedIn(this.missionsScreen)) return;
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          this.cycleStartBiome(-1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          this.cycleStartBiome(1);
        } else if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          this.showStart();
        }
        break;
      case 'store':
        if (e.key === 'Escape') {
          e.preventDefault();
          this.showStart();
        }
        break;
      case 'settings':
        if (e.key === 'Escape') {
          e.preventDefault();
          this.go('start');
        }
        break;
      case 'leaderboard':
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          this.showStart();
        }
        break;
      case 'daily':
        if (e.key === 'Enter' && this.buttonFocusedIn(this.dailyScreen)) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          this.showStart();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          this.playDaily();
        }
        break;
      default:
        break; // in play — Controls handles keys
    }
  }

  /** True if a focused button on the active screen is NOT a play/again button. */
  private focusedNonPlayButton(): boolean {
    const el = document.activeElement;
    if (!(el instanceof HTMLButtonElement)) return false;
    return !el.classList.contains('shell-play') && !el.classList.contains('shell-play-again');
  }

  private buttonFocusedIn(screen: HTMLElement): boolean {
    // Focus can linger on the hidden menu tile that opened this screen.
    const el = document.activeElement;
    return el instanceof HTMLButtonElement && screen.contains(el);
  }
}

function screen(modifier: string): HTMLElement {
  const el = document.createElement('div');
  el.className = `shell-screen ${modifier}`;
  el.style.display = 'none';
  return el;
}

/** "credit" vs "credits" — pluralize the currency word correctly (audit #191, F16). */
function creditWord(n: number): string {
  return n === 1 ? 'credit' : 'credits';
}

/** Rounded integer with thousands separators (e.g. 56142 → "56,142"). Fixed
 *  'en-US' grouping so leaderboard scores read consistently across locales. */
function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** Show the player's own date so SCORES and DAILY agree on when a day begins.
 *  A migrated legacy entry (date 0) shows '—'. */
function fmtDate(ms: number): string {
  return ms > 0 ? fmtDateKey(dailyDateKey(new Date(ms))) : '—';
}

/** Format a YYYYMMDD daily date key (e.g. 20260531 → "2026-05-31"). */
function fmtDateKey(key: number): string {
  const s = String(key);
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s;
}
