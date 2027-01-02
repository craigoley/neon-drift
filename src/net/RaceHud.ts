/**
 * Shared in-race HUD: position + gap readout, a finish-progress bar with a YOU + a
 * RIVAL marker, race cues and world names, and the win/lose/draw result card. Pure
 * DOM that renders a `RaceView` snapshot.
 *
 * Extracted from the 2-player overlay so BOTH the live MP race and the local
 * vs-COMPUTER race use the same layout. Each mode supplies the text for its status row.
 */

import { finishMargin, finishProgress, type RaceResult } from './raceLogic';
import { createBiomeState, updateBiome } from '../game/Biome';
import { biomeToastLabel } from '../utils/biomeName';
import { BIOME_CYCLE, CSS_PALETTE, MP_RACE, UI } from '../utils/constants';
import { usDistance } from '../utils/units';

/** The per-tick snapshot the HUD renders (mode-agnostic: MP and bot both produce it). */
export interface RaceView {
  /** This player's car distance. */
  localDistance: number;
  /** The rival (remote / bot) car distance. */
  rivalDistance: number;
  /** Finish line distance. */
  finishDistance: number;
  /** localDistance − rivalDistance (positive = local ahead). */
  gap: number;
  /** True if the local car currently leads (with deadband). */
  localLeads: boolean;
  /** Race over. */
  finished: boolean;
  /** This player's result, or null while racing or after a void. */
  result: RaceResult | null;
  /** True if the race ended because the opponent disconnected (MP only). */
  disconnected: boolean;
  /** True if the two players' races diverged (MP only). */
  voided?: boolean;
}

const AHEAD = CSS_PALETTE.ahead;
const BEHIND = CSS_PALETTE.behind;
const YOU = CSS_PALETTE.cyan;
const RIVAL = CSS_PALETTE.magenta;
const m = (d: number) => usDistance(d); // US display (miles/feet); internal distance is unchanged

const markerStyle = (color: string) =>
  `position:absolute;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;` +
  `background:${color};box-shadow:0 0 10px ${color};transition:left 0.08s linear,transform 0.15s;`;

const PANEL =
  'position:fixed;inset:0;z-index:9998;background:rgba(26,0,51,0.96);color:#e9d5ff;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:safe center;overflow-y:auto;gap:14px;padding:24px;text-align:center;';
const BTN = 'font:inherit;font-weight:700;padding:12px 20px;border:2px solid #00ffff;background:transparent;color:#00ffff;border-radius:8px;cursor:pointer;';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.style.cssText = style;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function raceStrip(className: string): HTMLElement {
  const strip = el('div', 'display:none;background:rgba(26,0,51,0.85);color:#e9d5ff;font:600 12px system-ui,sans-serif;padding:2px 10px;border-radius:8px;max-width:92vw;');
  strip.className = className;
  return strip;
}

export interface RaceHudOptions {
  /** Dismiss the result card (MENU / Esc) → leave the race. */
  onLeave: () => void;
  /** Start another race immediately. */
  onRematch?: () => void;
  /** The race to offer after a win, or null when there is none. */
  nextLevel?: () => { label: string; start: () => void } | null;
  /** Ask the connected friend to race again. */
  onAskRematch?: () => void;
  /** The player drove into the next world, for its sound. */
  onNewWorld?: () => void;
  /** WIN subtitle before the margin is appended (e.g. "you beat the HARD bot"). */
  winSubtitle?: (v: RaceView) => string;
  /** Mode status shown after the remaining distance. */
  strip?: HTMLElement;
  /** Count the wins of both players over the rematches with one friend. */
  countWins?: boolean;
}

export class RaceHud {
  private readonly hud: HTMLElement;
  private readonly count: HTMLElement;
  private readonly place: HTMLElement;
  private readonly posEl: HTMLElement;
  private readonly gapEl: HTMLElement;
  private readonly finishEl: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly youMark: HTMLElement;
  private readonly rivalMark: HTMLElement;
  private readonly toast: HTMLElement;
  private readonly card: HTMLElement;
  private readonly cardTitle: HTMLElement;
  private readonly cardSub: HTMLElement;
  private readonly cardCredits: HTMLElement;
  private readonly cardKeys: HTMLElement;
  private readonly rematchButton?: HTMLButtonElement;
  private readonly nextLevelButton?: HTMLButtonElement;
  private readonly rematchStatus?: HTMLElement;
  private readonly biome = createBiomeState();
  private readonly pendingWorldNames: string[] = [];
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private raceOver = false;
  private racesShown = 0;
  private myWins = 0;
  private friendWins = 0;
  private readonly opts: RaceHudOptions;
  private readonly onKey: (e: KeyboardEvent) => void;

  constructor(parent: HTMLElement, opts: RaceHudOptions) {
    this.opts = opts;

    // Stack the race readings below the held powerups.
    this.hud = el(
      'div',
      'position:fixed;left:0;right:0;z-index:9998;display:none;flex-direction:column;align-items:center;gap:2px;font-family:system-ui,sans-serif;text-shadow:0 0 8px currentColor;pointer-events:none;',
    );
    this.hud.className = 'race-hud';
    this.count = el('div', `font-size:clamp(48px,14vh,96px);font-weight:900;line-height:1;color:${YOU};`);
    this.count.className = 'race-count';
    this.posEl = el('div', 'font:800 22px system-ui,sans-serif;letter-spacing:0.05em;');
    this.gapEl = el('div', 'font:700 16px ui-monospace,monospace;');
    this.finishEl = el('div', 'font:600 11px system-ui,sans-serif;opacity:0.6;color:#e9d5ff;');
    this.place = el('div', 'display:flex;align-items:baseline;gap:8px;');
    this.place.append(this.posEl, this.gapEl);
    this.hud.append(this.place, this.finishEl);
    if (opts.strip) this.hud.append(opts.strip);

    // The alert sits below the rows without moving them.
    this.toast = el(
      'div',
      'position:absolute;top:100%;left:0;right:0;text-align:center;white-space:nowrap;margin-top:6px;font:900 clamp(20px,6vw,40px) system-ui,sans-serif;letter-spacing:0.08em;opacity:0;transition:opacity 0.25s;text-shadow:0 0 16px currentColor;',
    );
    this.toast.className = 'race-toast';
    this.hud.append(this.toast);
    parent.append(this.hud);

    // Finish-progress bar (NOT a minimap): two markers advancing toward the finish post.
    this.bar = el(
      'div',
      'position:fixed;bottom:22px;z-index:9998;display:none;pointer-events:none;font-family:system-ui,sans-serif;',
    );
    this.bar.className = 'race-progress';
    const track = el('div', 'position:relative;height:8px;border-radius:5px;background:rgba(233,213,255,0.16);box-shadow:inset 0 0 8px rgba(0,255,255,0.18);');
    const finishMark = el('div', 'position:absolute;right:-2px;top:-7px;width:4px;height:22px;border-radius:2px;background:#fff;box-shadow:0 0 10px #fff;');
    this.rivalMark = el('div', markerStyle(RIVAL));
    this.youMark = el('div', markerStyle(YOU)); // appended last → drawn on top
    track.append(finishMark, this.rivalMark, this.youMark);
    const legend = el('div', 'display:flex;justify-content:space-between;margin-top:5px;font:600 10px system-ui,sans-serif;opacity:0.75;');
    legend.append(
      el('span', `color:${YOU};text-shadow:0 0 6px ${YOU};`, '● YOU'),
      el('span', 'color:#e9d5ff;opacity:0.6;', `${m(MP_RACE.finishDistance)} FINISH`),
      el('span', `color:${RIVAL};text-shadow:0 0 6px ${RIVAL};`, 'RIVAL ●'),
    );
    this.bar.append(track, legend);
    parent.append(this.bar);

    // Win / lose / draw card.
    this.card = el('div', `${PANEL};display:none;background:rgba(26,0,51,0.92);`);
    this.card.className = 'race-result';
    this.cardTitle = el('h1', 'margin:0;font:900 clamp(34px,11vw,76px) system-ui,sans-serif;letter-spacing:0.06em;text-shadow:0 0 24px currentColor;', '');
    this.cardSub = el('p', 'margin:0;opacity:0.85;font-size:17px;', '');
    this.cardCredits = el('p', 'margin:0;');
    this.cardCredits.className = 'race-credits shell-crash-credits';
    this.cardCredits.hidden = true;
    const menuBtn = el('button', BTN, 'MENU');
    this.card.append(this.cardTitle, this.cardSub, this.cardCredits);
    const raceButtons = opts.nextLevel
      ? el('div', 'display:flex;flex-wrap:wrap;justify-content:center;gap:14px;')
      : this.card;
    if (opts.nextLevel) {
      this.nextLevelButton = el('button', BTN);
      this.nextLevelButton.hidden = true;
      raceButtons.append(this.nextLevelButton);
    }
    const { onRematch, onAskRematch } = opts;
    if (onRematch) {
      const rematchBtn = el('button', BTN, 'REMATCH');
      this.rematchButton = rematchBtn;
      rematchBtn.addEventListener('click', () => this.startAnotherRace(onRematch));
      raceButtons.append(rematchBtn);
    } else if (onAskRematch) {
      const status = el('p', 'margin:0;');
      status.setAttribute('role', 'status');
      const button = el('button', BTN, 'REMATCH');
      button.addEventListener('click', () => {
        if (!this.raceOver || button.hidden || button.hasAttribute('aria-disabled')) return;
        button.setAttribute('aria-disabled', 'true');
        button.style.opacity = '0.5';
        status.textContent = 'Waiting for your friend to tap REMATCH.';
        this.updateCardKeys();
        onAskRematch();
      });
      this.rematchButton = button;
      this.rematchStatus = status;
      this.card.append(status);
      raceButtons.append(button);
    }
    if (raceButtons !== this.card) this.card.append(raceButtons);
    this.cardKeys = el('p', 'margin:0;');
    this.cardKeys.className = 'shell-hint race-keys';
    this.card.append(menuBtn, this.cardKeys);
    parent.append(this.card);
    menuBtn.addEventListener('click', () => this.opts.onLeave());

    this.onKey = (e: KeyboardEvent) => {
      if (!this.raceOver) return;
      if (e.key === 'Escape') {
        this.opts.onLeave();
        return;
      }
      if (e.key !== 'Enter' || e.repeat) return;
      if (e.target instanceof Element && this.card.contains(e.target.closest('button'))) return;

      e.preventDefault();
      if (this.rematchButton && !this.rematchButton.hidden) this.rematchButton.click();
      else this.opts.onLeave();
    };
    window.addEventListener('keydown', this.onKey);
  }

  /** Render one tick: the result card once finished, else the live HUD + bar. */
  render(v: RaceView): void {
    if (v.finished) this.showResult(v);
    else this.renderLive(v);
  }

  showCredits(earned: number, total: number): void {
    this.cardCredits.textContent = `+${earned} credits · ${total} total`;
    this.cardCredits.hidden = false;
  }

  friendWants(): void {
    if (this.rematchStatus) this.rematchStatus.textContent = 'Your friend wants a rematch.';
  }

  friendLeft(): void {
    if (this.rematchButton) this.rematchButton.hidden = true;
    if (this.nextLevelButton) this.nextLevelButton.hidden = true;
    if (this.rematchStatus) this.rematchStatus.textContent = 'Your friend left.';
    this.updateCardKeys();
  }

  private startAnotherRace(start: () => void): void {
    this.card.style.display = 'none';
    this.raceOver = false;
    start();
  }

  raceAgain(): void {
    this.card.style.display = 'none';
    this.raceOver = false;
    this.clearToast();
    updateBiome(this.biome, 0);
    if (this.rematchButton) {
      this.rematchButton.hidden = false;
      this.rematchButton.removeAttribute('aria-disabled');
      this.rematchButton.style.opacity = '';
    }
    if (this.rematchStatus) this.rematchStatus.textContent = '';
    this.updateCardKeys();
  }

  private renderLive(v: RaceView): void {
    this.hud.style.display = 'flex';
    const lead = v.localLeads;
    this.posEl.textContent = lead ? '1st' : '2nd';
    this.posEl.style.color = lead ? AHEAD : BEHIND;
    const ahead = v.gap >= 0;
    this.gapEl.textContent = `${ahead ? '+' : '−'}${m(Math.abs(v.gap))} ${ahead ? 'ahead' : 'behind'}`;
    this.gapEl.style.color = ahead ? AHEAD : BEHIND;
    this.finishEl.textContent = `finish in ${m(Math.max(0, v.finishDistance - v.localDistance))}`;

    this.bar.style.display = 'block';
    const youPct = finishProgress(v.localDistance, v.finishDistance) * 100;
    const rivalPct = finishProgress(v.rivalDistance, v.finishDistance) * 100;
    this.youMark.style.left = `${youPct}%`;
    this.rivalMark.style.left = `${rivalPct}%`;
    const near = MP_RACE.progressNearFinishFraction * 100;
    this.youMark.style.transform = youPct >= rivalPct && youPct >= near ? 'scale(1.45)' : 'scale(1)';
    this.rivalMark.style.transform = rivalPct > youPct && rivalPct >= near ? 'scale(1.45)' : 'scale(1)';

    const previous = this.biome.from;
    const { from } = updateBiome(this.biome, v.localDistance);
    if (from !== previous && v.localDistance >= BIOME_CYCLE.span) {
      const name = biomeToastLabel(from);
      if (this.toastTimer === null) this.flashToast(name, YOU);
      else this.pendingWorldNames.push(name);
      this.opts.onNewWorld?.();
    }
  }

  private showResult(v: RaceView): void {
    if (this.raceOver) return;
    this.raceOver = true;
    this.clearToast();
    const nextButton = this.nextLevelButton;
    if (nextButton) {
      nextButton.hidden = true;
      nextButton.onclick = null;
    }
    this.cardCredits.hidden = true;
    this.cardCredits.textContent = '';
    this.hud.style.display = 'none';
    this.bar.style.display = 'none';
    this.card.style.setProperty('--crash-reveal', v.disconnected || v.voided ? '0ms' : `${UI.crashRevealMs}ms`);
    this.card.style.display = 'flex';
    if (v.disconnected) {
      if (this.rematchButton) this.rematchButton.hidden = true;
      if (this.rematchStatus) this.rematchStatus.hidden = true;
      this.cardTitle.textContent = 'YOU WIN';
      this.cardTitle.style.color = AHEAD;
      this.cardSub.textContent = 'opponent disconnected — win by default';
    } else if (v.voided) {
      this.cardTitle.textContent = 'RACE STOPPED';
      this.cardTitle.style.color = YOU;
      this.cardSub.textContent = 'Your two phones no longer showed the same race. Try REMATCH. If it stops again, reload the game on both.';
    } else if (v.result === 'win') {
      this.cardTitle.textContent = 'YOU WIN';
      this.cardTitle.style.color = AHEAD;
      this.cardSub.textContent = `${this.opts.winSubtitle?.(v) ?? 'you won'} by ${finishMargin(v.gap)}`;
      const next = this.opts.nextLevel?.();
      if (nextButton && next) {
        nextButton.textContent = next.label;
        nextButton.hidden = false;
        nextButton.onclick = () => {
          if (this.raceOver && !nextButton.hidden) this.startAnotherRace(next.start);
        };
      }
    } else if (v.result === 'lose') {
      this.cardTitle.textContent = 'YOU LOSE';
      this.cardTitle.style.color = BEHIND;
      this.cardSub.textContent = `the rival won by ${finishMargin(v.gap)}`;
    } else {
      this.cardTitle.textContent = 'DRAW';
      this.cardTitle.style.color = YOU;
      this.cardSub.textContent = 'a dead heat';
    }
    this.appendTally(v);
    this.updateCardKeys();
  }

  /** Counts this card, and with countWins adds "You 2 : 1 Friend" to the line of the margin. */
  private appendTally(v: RaceView): void {
    this.racesShown += 1;
    if (v.disconnected || v.voided) return;
    if (v.result === 'win') this.myWins += 1;
    else if (v.result === 'lose') this.friendWins += 1;
    if (!this.opts.countWins) return;
    if (this.racesShown < 2 || this.myWins + this.friendWins === 0) return;
    const tally = el('span', `color:${YOU};font-weight:800;white-space:nowrap;`, `You ${this.myWins} : ${this.friendWins} Friend`);
    tally.className = 'race-tally';
    this.cardSub.append(' · ', tally);
  }

  private updateCardKeys(): void {
    const button = this.rematchButton;
    this.cardKeys.textContent = button && !button.hidden && !button.hasAttribute('aria-disabled')
      ? 'Enter to race again · Esc for menu'
      : 'Esc for menu';
  }

  showStartCount(left: number): void {
    if (left > 0) {
      this.count.textContent = String(left);
      if (!this.count.parentElement) this.hud.prepend(this.count);
      this.place.style.display = 'none';
      this.finishEl.hidden = true;
      this.clearToast();
    } else {
      this.count.remove();
      this.place.style.display = 'flex';
      this.finishEl.hidden = false;
      this.flashToast('GO!', AHEAD);
    }
  }

  /** Flash the overtake (lead gained) / passed (lead lost) alert. */
  flashLead(localLeads: boolean): void {
    this.flashToast(localLeads ? 'OVERTAKE!' : 'PASSED', localLeads ? AHEAD : BEHIND);
  }

  private flashToast(text: string, color: string): void {
    this.toast.textContent = text;
    this.toast.style.color = color;
    this.toast.style.opacity = '1';
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastTimer = null;
      const name = this.pendingWorldNames.shift();
      if (name !== undefined) this.flashToast(name, YOU);
      else this.toast.style.opacity = '0';
    }, MP_RACE.toastDurationMs);
  }

  private clearToast(): void {
    this.pendingWorldNames.length = 0;
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = null;
    this.toast.style.opacity = '0';
  }

  /** Tear down all HUD DOM + listeners/timers. */
  remove(): void {
    this.clearToast();
    window.removeEventListener('keydown', this.onKey);
    this.hud.remove();
    this.bar.remove();
    this.card.remove();
  }
}
