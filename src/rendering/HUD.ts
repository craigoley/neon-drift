/**
 * In-play HUD stats bar. Pure DOM — no three. Shows live speed / distance /
 * score / combo / best while playing. The start, settings, car-picker and crash
 * screens live in the front-end shell (src/ui/Shell.ts), not here.
 *
 * Reads game state + the persisted best; owns no game state.
 */

import type { GameState } from '../game/GameState';
import { isSlalom, Phase } from '../game/GameState';
import type { PowerupEffects } from '../game/Powerups';
import { rampAhead } from '../game/RoadAhead';
import { clamp } from '../utils/math';
import { mph, usDistance } from '../utils/units';
import { pickupHint } from './pickupHint';
import {
  cssHex,
  CSS_PALETTE,
  JUICE,
  OBSTACLE_DEFS,
  OBJECTIVES,
  ObstacleKind,
  type ObjectiveId,
  POWERUP_DEFS,
  POWERUP_ORDER,
  PowerupKind,
  ROAD_CUE,
  SCORING,
  SLALOM,
} from '../utils/constants';

/**
 * Minimal shape the HUD needs for the best run (kept local to avoid coupling).
 * A Daily run gets today's Daily best here; any other run gets the best Classic run.
 */
export interface BestDisplay {
  distance: number;
  score: number;
}

type Hint = PowerupKind | 'ramp' | 'closePass' | 'gateCenter';

export class HUD {
  private readonly parent: HTMLElement;
  private readonly stats: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly distEl: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly comboEl: HTMLElement;
  private readonly bestEl: HTMLElement;
  /** Active-powerup chip strip + a reused chip per kind (built once). */
  private readonly powerups: HTMLElement;
  private readonly chips: Record<PowerupKind, { root: HTMLElement; timer: HTMLElement }>;
  /** Subtle per-run objectives panel: one reused row per objective. */
  private readonly objectives: HTMLElement;
  private readonly objectiveRows: Record<ObjectiveId, { root: HTMLElement; label: HTMLElement }>;
  /** Transient milestone/biome toast. */
  private readonly toast: HTMLElement;
  private readonly roadCue: HTMLElement;
  private roadCueAnimation?: Animation;
  private readonly toldHints = new Set<Hint>();
  private activeHint?: Hint;
  /** Transient near-miss and Daily Slalom callout. */
  private readonly nearMiss: HTMLElement;
  private nearMissAnimation?: Animation;
  /** Daily Slalom lives row + one reused pip per life (built once; slalom-only). */
  private readonly lives: HTMLElement;
  private readonly lifePips: HTMLElement[];
  /** Last combo shown, to detect tier-ups for the celebration pulse. */
  private lastCombo = 1;

  constructor(parent: HTMLElement) {
    this.parent = parent;
    const root = document.createElement('div');
    root.className = 'hud';

    this.stats = el('div', 'hud-stats');
    this.speedEl = el('span', 'hud-stat');
    this.distEl = el('span', 'hud-stat');
    this.scoreEl = el('span', 'hud-stat');
    this.comboEl = el('span', 'hud-combo');
    this.bestEl = el('span', 'hud-best');
    this.stats.append(this.speedEl, this.distEl, this.scoreEl, this.comboEl, this.bestEl);

    // Active-powerup chips — one reused chip per kind, shown only while active.
    this.powerups = el('div', 'hud-powerups');
    this.chips = {} as Record<PowerupKind, { root: HTMLElement; timer: HTMLElement }>;
    for (const kind of POWERUP_ORDER) {
      const def = POWERUP_DEFS[kind];
      const color = cssHex(def.color);
      const chip = el('div', 'hud-pup');
      chip.style.setProperty('--pup-color', color);
      chip.style.borderColor = color;
      chip.style.color = color;
      chip.style.textShadow = `0 0 5px ${color}, 0 1px 2px rgba(0,0,0,0.85)`;
      const glyph = el('span', 'hud-pup-glyph');
      glyph.textContent = def.glyph;
      const timer = el('span', 'hud-pup-timer');
      chip.append(glyph, timer);
      chip.style.display = 'none';
      this.powerups.appendChild(chip);
      this.chips[kind] = { root: chip, timer };
    }

    // Subtle objectives panel — one reused row per objective (built once).
    this.objectives = el('div', 'hud-objectives');
    this.objectiveRows = {} as Record<ObjectiveId, { root: HTMLElement; label: HTMLElement }>;
    for (const o of OBJECTIVES) {
      const row = el('div', 'hud-objective');
      const label = el('span', 'hud-objective-label');
      row.appendChild(label);
      this.objectives.appendChild(row);
      this.objectiveRows[o.id] = { root: row, label };
    }

    // Transient milestone toast (centred, upper area — clear of the road).
    this.toast = el('div', 'hud-toast');
    this.toast.style.opacity = '0';

    this.roadCue = el('div', 'hud-roadcue');
    this.roadCue.style.opacity = '0';

    this.nearMiss = el('div', 'hud-nearmiss');
    this.nearMiss.style.opacity = '0';

    // Daily Slalom lives row — one reused pip per life (build once, like the
    // powerup chips), shown only in slalom. Dimmed (`.lost`) as lives are spent.
    this.lives = el('div', 'hud-lives');
    this.lifePips = [];
    for (let i = 0; i < SLALOM.lives; i++) {
      const pip = el('span', 'hud-life');
      this.lives.appendChild(pip);
      this.lifePips.push(pip);
    }
    this.lives.style.display = 'none';

    const messages = el('div', 'hud-messages');
    messages.append(this.powerups, this.nearMiss, this.toast, this.roadCue);
    root.append(this.stats, messages, this.objectives, this.lives);
    parent.appendChild(root);
  }

  /** Flash the latest close pass, Daily streak or Daily miss beneath the chips. */
  showNearMiss(text: string): void {
    this.nearMiss.textContent = text;
    if (typeof this.nearMiss.animate !== 'function') return;
    this.nearMissAnimation?.cancel();
    this.nearMissAnimation = this.nearMiss.animate(
      [
        { opacity: 0, transform: 'translate(0, 0) scale(0.85)' },
        { opacity: 1, transform: 'translate(0, -4px) scale(1.08)', offset: 0.25 },
        { opacity: 0, transform: 'translate(0, -10px) scale(1.0)' },
      ],
      { duration: JUICE.nearMissCalloutMs, easing: 'ease-out' },
    );
  }

  /** Flash a milestone / biome toast: a brief, non-intrusive centred banner in
   *  the given palette colour. Uses the Web Animations API (guarded — absent in
   *  jsdom/tests, where it's a no-op besides setting the text). */
  showToast(text: string, color: string): void {
    this.toast.textContent = text;
    this.toast.style.setProperty('--toast-color', color);
    if (typeof this.toast.animate !== 'function') return;
    this.toast.animate(
      [
        { opacity: 0, transform: 'translate(0, -6px) scale(0.96)' },
        { opacity: 1, transform: 'translate(0, 0) scale(1)', offset: 0.15 },
        { opacity: 1, transform: 'translate(0, 0) scale(1)', offset: 0.7 },
        { opacity: 0, transform: 'translate(0, -6px) scale(1)' },
      ],
      { duration: JUICE.milestoneToastMs, easing: 'ease-out' },
    );
  }

  showRoadCue(cue: 'heavy' | 'clear' | 'gate'): void {
    this.rememberFinishedHint();
    this.activeHint = undefined;
    const text = {
      heavy: 'HEAVY TRAFFIC AHEAD',
      clear: 'CLEAR ROAD',
      gate: 'THREAD THE GAP',
    }[cue];
    this.showCue(text, cue === 'clear' ? '' : CSS_PALETTE.accent, cue);
  }

  private showCue(text: string, color: string, cue: 'heavy' | 'clear' | 'gate' | 'pickup' | 'ramp' | 'closePass' | 'gateCenter'): void {
    this.roadCue.textContent = text;
    this.roadCue.style.color = color;
    this.roadCue.dataset.cue = cue;
    if (typeof this.roadCue.animate !== 'function') return;
    this.roadCueAnimation?.cancel();
    this.roadCueAnimation = this.roadCue.animate(
      [
        { opacity: 0 },
        { opacity: 1, offset: 0.15 },
        { opacity: 1, offset: 0.7 },
        { opacity: 0 },
      ],
      { duration: ROAD_CUE.showMs, easing: 'ease-out' },
    );
  }

  private rememberFinishedHint(): void {
    if (this.activeHint !== undefined && this.roadCueAnimation?.playState === 'finished') {
      this.toldHints.add(this.activeHint);
      this.activeHint = undefined;
    }
  }

  private showPickupHint(effects: PowerupEffects, slalom: boolean): void {
    const active = {
      [PowerupKind.Shield]: effects.shield,
      [PowerupKind.SlowMo]: effects.slowMoCharges > 0,
      [PowerupKind.ScoreBoost]: effects.scoreBoostTimer > 0,
      [PowerupKind.Magnet]: effects.magnetTimer > 0,
    };
    for (const kind of POWERUP_ORDER) {
      if (!active[kind] || this.toldHints.has(kind)) continue;

      const text = pickupHint(kind, slalom, this.parent.querySelector('button.touch-slowmo') !== null);
      if (text === null) continue;

      this.showCue(text, cssHex(POWERUP_DEFS[kind].color), 'pickup');
      this.activeHint = kind;
      break;
    }
  }

  sync(game: GameState, best: BestDisplay): void {
    // Show the stats bar only while playing (the shell overlays cover the menu /
    // crash states). The text is updated EVERY frame regardless of visibility so
    // it always mirrors the internal combo — including the crash frame where the
    // combo resets (locked by hud_combo_funnel.test.ts).
    const playing = game.phase === Phase.Playing;
    const slalom = isSlalom(game);
    this.stats.style.display = playing ? 'flex' : 'none';
    this.powerups.style.display = playing ? 'flex' : 'none';
    this.objectives.style.display = playing && !game.mpRace ? 'flex' : 'none';
    this.roadCue.style.display = playing ? '' : 'none';
    this.rememberFinishedHint();
    if (!playing) {
      this.nearMissAnimation?.cancel();
      this.nearMissAnimation = undefined;
    }
    if (!playing || (game.mpRace && this.activeHint !== undefined)) {
      this.roadCueAnimation?.cancel();
      this.roadCueAnimation = undefined;
      this.activeHint = undefined;
    } else if (!game.mpRace && this.roadCueAnimation?.playState !== 'running' && typeof this.roadCue.animate === 'function') {
      if (!slalom && !this.toldHints.has('ramp') && rampAhead(game.traffic, game.distance)) {
        this.showCue('RAMP · DRIVE OVER IT', cssHex(OBSTACLE_DEFS[ObstacleKind.Ramp].color), 'ramp');
        this.activeHint = 'ramp';
      } else if (!slalom && !this.toldHints.has('closePass') && game.score.combo > SCORING.baseCombo) {
        this.showCue('CLOSE PASS · MORE POINTS', CSS_PALETTE.cyan, 'closePass');
        this.activeHint = 'closePass';
      } else if (slalom && game.slalomScore.gatesThreaded > 0 && !this.toldHints.has('gateCenter')) {
        this.showCue('AIM CENTER · MORE POINTS', CSS_PALETTE.cyan, 'gateCenter');
        this.activeHint = 'gateCenter';
      } else {
        this.showPickupHint(game.powerups.effects, slalom);
      }
    }
    // Lives row: slalom-only, shown while playing. Pips dim (`.lost`) as lives go.
    this.lives.style.display = playing && slalom ? 'flex' : 'none';
    if (playing && slalom) {
      for (let i = 0; i < this.lifePips.length; i++) {
        this.lifePips[i].classList.toggle('lost', i >= game.lives);
      }
    }

    this.speedEl.textContent = `${mph(game.vehicle.speed)} MPH`;
    const comboLeft = slalom ? 0 : clamp(game.score.comboTimer / (SCORING.comboTimeout * game.scoring.windowMul), 0, 1);
    this.comboEl.style.setProperty('--combo-left', String(comboLeft));
    if (slalom) {
      // DAILY SLALOM readouts: the event-driven score, the clean-streak multiplier
      // (the dominant term — pulses as it climbs), and gates threaded. The classic
      // combo/distance/best aren't meaningful here; the classic best is replaced by
      // today's Daily best (empty on the first run of a day). Lives show in the .hud-lives row.
      const s = game.slalomScore;
      this.distEl.textContent = `${s.gatesThreaded} gates`;
      // Label the score (audit #191, F8) — the only otherwise-unitless number in the bar.
      this.scoreEl.textContent = `${Math.round(s.score)} PTS`;
      this.comboEl.textContent = `CLEAN x${s.cleanMultiplier}`;
      this.comboEl.style.opacity = s.cleanMultiplier > 1 ? '1' : '0.6';
      if (s.cleanMultiplier > this.lastCombo + 1e-6) this.pulseCombo();
      this.lastCombo = s.cleanMultiplier;
      this.bestEl.textContent = best.score > 0 ? `today ${Math.round(best.score)}` : '';
    } else {
      this.distEl.textContent = usDistance(game.distance);
      // Label the score (audit #191, F8) — the only otherwise-unitless number in the bar.
      this.scoreEl.textContent = `${Math.round(game.score.score)} PTS`;
      this.comboEl.textContent = `x${game.score.combo.toFixed(1)}`;
      this.comboEl.style.opacity = game.score.combo > 1 ? '1' : '0.6';
      // Tier-up celebration: a brief scale/glow pulse when the multiplier climbs.
      if (game.score.combo > this.lastCombo + 1e-6) this.pulseCombo();
      this.lastCombo = game.score.combo;
      this.bestEl.textContent = `best ${Math.round(best.score)}`;
    }

    // A race is won at the finish, so points, multiplier, best score and the second
    // distance mean nothing in it. The text above keeps updating (?debug=1 reads it, and
    // the next solo run finds it ready). The elements are reused, so both values are set.
    const raceDisplay = game.mpRace ? 'none' : '';
    this.distEl.style.display = raceDisplay;
    this.scoreEl.style.display = raceDisplay;
    this.comboEl.style.display = raceDisplay;
    this.bestEl.style.display = raceDisplay;

    this.syncPowerups(game.powerups.effects);
    this.syncObjectives(game);
  }

  /** Update the subtle objectives panel: progress count + a done state, read
   *  straight from the pure milestone state. */
  private syncObjectives(game: GameState): void {
    const slalom = isSlalom(game);
    for (const o of OBJECTIVES) {
      const row = this.objectiveRows[o.id];
      // The rows are reused from run to run, so both values are set.
      row.root.style.display = slalom && !o.inDaily ? 'none' : '';
      const done = game.milestones.done[o.id];
      const have = Math.min(game.milestones.progress[o.id], o.target);
      row.label.textContent = done ? `✓ ${o.label}` : `${o.label} (${have}/${o.target})`;
      row.root.classList.toggle('done', done);
    }
  }

  /** Show a chip per active effect with its remaining time (SHIELD shows "1",
   *  the held charge count, since it has no duration). SLOW-MO is BANKED: its chip
   *  shows the stored charge count ("x2") while idle, and the live countdown
   *  ("3s") while a deployed charge is running. */
  private syncPowerups(effects: PowerupEffects): void {
    this.setChip(PowerupKind.Shield, effects.shield, effects.shield ? '1' : '');
    const slowActive = effects.slowMoTimer > 0;
    this.setChip(
      PowerupKind.SlowMo,
      slowActive || effects.slowMoCharges > 0,
      // Idle: banked count over the PER-CAR cap (e.g. "1/1" for a low-cap car,
      // "2/4" for a deep banker) so the car's bank depth is legible, not just felt.
      slowActive ? secs(effects.slowMoTimer) : `${effects.slowMoCharges}/${effects.slowMoCap}`,
    );
    this.setChip(PowerupKind.ScoreBoost, effects.scoreBoostTimer > 0, secs(effects.scoreBoostTimer));
    this.setChip(PowerupKind.Magnet, effects.magnetTimer > 0, secs(effects.magnetTimer));
  }

  private setChip(kind: PowerupKind, active: boolean, timerText: string): void {
    const chip = this.chips[kind];
    chip.root.style.display = active ? 'flex' : 'none';
    chip.timer.textContent = timerText;
  }

  /** Light scale + glow pulse on the SLOW-MO bank chip when a charge is collected,
   *  so banking a charge reads as "you got one" even though it fires nothing
   *  immediately (it banks for later deploy). Driven by the collect event in main
   *  (collectedKind === SlowMo). Guarded — Web Animations absent in jsdom/tests. */
  pulseSlowMoBank(): void {
    const chip = this.chips[PowerupKind.SlowMo].root;
    if (typeof chip.animate !== 'function') return;
    chip.animate(
      [
        { transform: 'scale(1)' },
        { transform: `scale(${JUICE.bankPulseScale})`, filter: `brightness(${JUICE.bankPulseBrightness})` },
        { transform: 'scale(1)' },
      ],
      { duration: JUICE.bankPulseMs, easing: 'ease-out' },
    );
  }

  /** Brief scale + glow pulse on the combo readout when it tiers up. Uses the
   *  Web Animations API (guarded — not present in jsdom/tests). */
  private pulseCombo(): void {
    if (typeof this.comboEl.animate !== 'function') return;
    this.comboEl.animate(
      [
        { transform: 'scale(1)' },
        { transform: `scale(${JUICE.comboPulseScale})`, filter: `brightness(${JUICE.comboPulseBrightness})` },
        { transform: 'scale(1)' },
      ],
      { duration: JUICE.comboPulseMs, easing: 'ease-out' },
    );
  }

  /** The exact text currently shown by the combo element — for the ?debug=1
   *  funnel panel (step 6: what the HUD multiplier is actually bound to). */
  comboText(): string {
    return this.comboEl.textContent ?? '';
  }
}

function el(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

/** Remaining seconds as a compact "Ns" label (ceil so it never shows 0s while
 *  still active). */
function secs(remaining: number): string {
  return `${Math.ceil(remaining)}s`;
}
