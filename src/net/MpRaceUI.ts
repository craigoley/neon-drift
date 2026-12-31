/**
 * Minimal in-game 2-PLAYER entry (MP-1 PR2). A small overlay: Host (shows a code) /
 * Join (enter a code); on connect + handshake it starts the live lockstep race and
 * hands the running MpRace back to the composition root. The shared RaceHud
 * displays connection status in a row beneath the race readings.
 *
 * Handshake (over the DataChannel, before racing):
 *   host → 'mp-hello' { seed, carId }     (host picks the shared seed)
 *   join → 'mp-ready' { carId }
 */

import { MpRace, type MpPhase, type MpRaceView } from './MpRace';
import { ConnectError, reportConnectError } from './connectionStatus';
import { inviteUrl } from './invite';
import { keepAwake } from './keepAwake';
import { RaceHud, raceStrip } from './RaceHud';
import type { GameState } from '../game/GameState';
import { share } from '../ui/share';
import { RACE_START } from '../utils/constants';

export interface MpRaceUIOptions {
  /** The app's local GameState — bound + raced by MpRace (renderers read it). */
  game: GameState;
  /** The local player's selected car id. */
  localCarId: string;
  gameUrl?: string;
  invitedCode?: string;
  /** Called at the start of each round, so the composition root enters play. */
  onRacing: (race: MpRace) => void;
  onStartCount?: (left: number) => void;
  /** The local car took an MP crash-slowdown — for a crash cue (flash/thump). */
  onLocalCrash?: () => void;
  /** Fired once per finish. The caller can display the credits it awarded. */
  onResult?: (view: MpRaceView, showCredits: RaceHud['showCredits']) => void;
  /** Leave the race, reset the game and show the menu. */
  onLeaveRace?: () => void;
  /** Called when the user backs out before racing. */
  onExit: () => void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.style.cssText = style;
  if (text !== undefined) e.textContent = text;
  return e;
}

const PANEL = 'position:fixed;inset:0;z-index:9998;background:rgba(26,0,51,0.96);color:#e9d5ff;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;';
// Mirrors the shell's `.shell-btn--ghost` design tokens (audit #191, F13) — cyan outline,
// 10px radius, uppercase, cyan glow, 46px tap target — so the lobby matches the rest of the
// shell. Kept inline (not the CSS class) to preserve this panel's deliberate self-contained
// styling (see the file header) and a COMPACT width so the HOST / CODE / JOIN row doesn't wrap.
const BTN = "font:800 clamp(13px,3.4vw,15px) 'Segoe UI',system-ui,sans-serif;letter-spacing:0.08em;text-transform:uppercase;padding:11px 16px;min-height:46px;border:2px solid #00ffff;background:transparent;color:#00ffff;border-radius:10px;box-shadow:0 0 12px rgba(0,255,255,0.35);cursor:pointer;";
const INPUT = 'font:inherit;text-transform:uppercase;letter-spacing:0.2em;padding:10px;width:7em;text-align:center;border:2px solid #ff00ff;background:#0a001a;color:#fff;border-radius:8px;';

export function mountMpRaceUI(parent: HTMLElement, opts: MpRaceUIOptions): () => void {
  const root = el('div', PANEL);
  root.className = 'mp-race-ui';
  const { gameUrl, invitedCode } = opts;
  const title = el('h1', 'color:#ff00ff;text-shadow:0 0 12px #ff00ff;margin:0;font-size:clamp(20px,5vw,30px);', '2-PLAYER RACE');
  const sub = el('p', 'opacity:0.7;margin:0;max-width:30em;', 'Race a friend live on the same course. Host and share the code, or join with theirs.');
  const hostBtn = el('button', BTN, 'HOST');
  const codeInput = el('input', INPUT) as HTMLInputElement;
  codeInput.placeholder = 'CODE';
  codeInput.maxLength = 8;
  codeInput.value = invitedCode ?? '';
  const joinBtn = el('button', BTN, 'JOIN');
  // BACK now uses the same cyan ghost token as the rest (was grey #888 — a different system, F13).
  const backBtn = el('button', BTN, 'BACK');
  const row = el('div', 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center;');
  row.append(hostBtn, el('span', 'opacity:0.5;', 'or'), codeInput, joinBtn);
  const codeLine = el('p', 'font-size:clamp(28px,9vw,52px);font-weight:800;letter-spacing:0.3em;color:#00ffff;text-shadow:0 0 16px #00ffff;margin:6px 0;min-height:1em;');
  const status = el('p', 'margin:0;font-size:16px;min-height:1.2em;',
    invitedCode ? 'Your friend is waiting. Press JOIN to race.' : '');
  status.setAttribute('role', 'status');
  root.append(title, sub, row, codeLine, status);

  const sendLinkBtn = gameUrl ? el('button', BTN, 'SEND LINK') : null;
  if (sendLinkBtn && gameUrl) {
    sendLinkBtn.hidden = true;
    sendLinkBtn.addEventListener('click', () => {
      const code = codeLine.textContent;
      if (code) share({ title: 'Race me in Neon Drift', url: inviteUrl(gameUrl, code) }, root);
    });
    root.append(sendLinkBtn);
  }
  root.append(backBtn);
  parent.append(root);

  const strip = raceStrip('mp-race-strip');
  const stripStyle = strip.style.cssText;
  const resetStrip = () => {
    strip.style.cssText = stripStyle;
    strip.style.display = 'block';
    strip.textContent = 'RACING · 2P';
  };

  let race: MpRace | null = null;
  let racingHandedOff = false;
  let resultFired = false; // one-shot guard so the win credit awards exactly once
  let releaseWakeLock: (() => void) | undefined;

  const holdScreenAwake = () => {
    releaseWakeLock ??= keepAwake();
  };

  const letScreenSleep = () => {
    releaseWakeLock?.();
    releaseWakeLock = undefined;
  };

  const closeAttempt = () => {
    const previous = race;
    // Closing the peer can emit another phase synchronously.
    race = null;
    letScreenSleep();
    previous?.close();
  };

  const showCode = (code: string) => {
    codeLine.textContent = code;
    if (sendLinkBtn) sendLinkBtn.hidden = !code;
  };

  const fail = (message: string) => {
    closeAttempt();
    showCode('');
    status.textContent = message;
    hostBtn.disabled = joinBtn.disabled = false;
  };

  const leaveRace = () => {
    root.remove();
    raceHud.remove();
    closeAttempt();
    strip.remove();
    opts.onLeaveRace?.();
  };

  // The shared in-race HUD (hidden until the first race tick renders it).
  const raceHud = new RaceHud(parent, {
    onLeave: leaveRace,
    onAskRematch: () => {
      if (!race) return;
      holdScreenAwake();
      race.askRematch();
    },
    strip,
  });

  const phase = (p: MpPhase, info?: string, code?: string) => {
    if (p === 'racing' && !racingHandedOff && race) {
      racingHandedOff = true;
      root.remove(); // hide the lobby; the race is on
      resetStrip();
      opts.onRacing(race);
    } else if (p === 'racing' && racingHandedOff) {
      strip.textContent = 'RACING · 2P';
    } else if (p === 'stalled') {
      strip.textContent = 'waiting for opponent…';
    } else if (p === 'desynced') {
      // Diagnostic: make the readout big + red + sticky so Craig can read the field +
      // magnitude + frame mid-race without catching the console live.
      strip.textContent = `⚠ DESYNC ${info ?? ''}`.trim();
      strip.style.background = 'rgba(120,0,0,0.92)';
      strip.style.color = '#ffd0d0';
      strip.style.font = '700 15px ui-monospace,monospace';
      strip.style.padding = '8px 14px';
    } else if (p === 'failed') {
      fail(info ?? 'The connection closed. Host a new code to try again.');
    } else if (p === 'connecting') {
      status.textContent = code === undefined
        ? 'Send this code to your friend. The race starts when they join.'
        : `Looking for ${code}…`;
    } else if (p === 'handshaking') {
      status.textContent = 'Friend found. Starting the race…';
    }
  };

  const begin = (code?: string) => {
    closeAttempt();
    showCode('');
    hostBtn.disabled = joinBtn.disabled = true;
    let attempt: MpRace;
    try {
      attempt = new MpRace(code === undefined, opts.localCarId, {
        onPhase: (p, info) => {
          if (race === attempt) phase(p, info, code);
        },
        onCode: (c) => {
          if (race === attempt) showCode(c);
        },
        onRtt: (ms) => {
          if (race === attempt && racingHandedOff) strip.textContent = `2P · ${ms} ms`;
        },
        onStartCount: (left) => {
          if (race !== attempt) return;
          raceHud.showStartCount(left);
          opts.onStartCount?.(left);
        },
        onLocalCrash: () => {
          if (race === attempt) opts.onLocalCrash?.();
        },
        onRaceState: (v) => {
          if (race !== attempt) return;
          raceHud.render(v);
          if (v.finished && !resultFired) {
            resultFired = true;
            letScreenSleep();
            opts.onResult?.(v, raceHud.showCredits.bind(raceHud));
          }
        },
        onLeadChange: (localLeads) => {
          if (race === attempt) raceHud.flashLead(localLeads);
        },
        onRematch: (state) => {
          if (race !== attempt) return;
          if (state === 'wanted') {
            raceHud.friendWants();
          } else if (state === 'gone') {
            letScreenSleep();
            raceHud.friendLeft();
          } else {
            resultFired = false;
            holdScreenAwake();
            resetStrip();
            raceHud.raceAgain();
            opts.onRacing(attempt);
          }
        },
      }, RACE_START.countFrom);
    } catch (err) {
      fail(reportConnectError(new ConnectError('unsupported', String(err))));
      return;
    }
    race = attempt;
    holdScreenAwake();
    attempt.bindLocalGame(opts.game);
    const p = code === undefined ? attempt.host() : attempt.join(code);
    p.catch((err) => {
      if (race === attempt) fail(reportConnectError(err));
    });
  };

  const join = () => {
    if (joinBtn.disabled) return;
    const code = codeInput.value.trim().toUpperCase();
    if (code) {
      begin(code);
    } else {
      status.textContent = "Type your friend's code first.";
      codeInput.focus();
    }
  };

  hostBtn.addEventListener('click', () => begin());
  joinBtn.addEventListener('click', join);
  codeInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    join();
  });
  codeInput.addEventListener('input', () => {
    if (!race) status.textContent = '';
  });
  backBtn.addEventListener('click', () => {
    if (!root.parentNode) return;
    closeAttempt();
    raceHud.remove();
    root.remove();
    opts.onExit();
  });
  return leaveRace;
}
