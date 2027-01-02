/**
 * Entry point: builds the rendering layer, owns the pure GameState, and runs the
 * fixed-timestep loop  input -> game.update() -> render -> repeat.
 *
 * Layering: device input (src/input) writes a pure InputIntent; the game layer
 * (src/game) advances pure state; the rendering layer (src/rendering) reads that
 * state and draws it. Renderers never mutate the simulation.
 */

import './style.css';
import { createGameState, type GameState, GameMode, isSlalom, pause, Phase, resume, returnToMenu, startRun, update } from './game/GameState';
import { gateAhead, roadAheadCue } from './game/RoadAhead';
import { slalomCue } from './game/SlalomCourse';
import { nearMissTier } from './game/Scoring';
import { normalizedSpeed } from './game/Vehicle';
import { Controls } from './input/Controls';
import { AudioEngine } from './audio/AudioEngine';
import { runIntensity } from './audio/score';
import { DrawnGame } from './rendering/DrawnGame';
import { MenuDrive } from './rendering/MenuDrive';
import { SceneManager } from './rendering/SceneManager';
import { Environment } from './rendering/Environment';
import { BiomeView } from './rendering/BiomeView';
import { Starfield } from './rendering/Starfield';
import { ParallaxScenery } from './rendering/ParallaxScenery';
import { WorldArch } from './rendering/WorldArch';
import { RoadRenderer } from './rendering/RoadRenderer';
import { VehicleRenderer } from './rendering/VehicleRenderer';
import { FinishLine } from './rendering/FinishLine';
import { CarPreview } from './rendering/CarPreview';
import { TrafficRenderer } from './rendering/TrafficRenderer';
import { GateLight } from './rendering/GateLight';
import { PowerupRenderer } from './rendering/PowerupRenderer';
import { PostProcessing } from './rendering/PostProcessing';
import { SpeedLines } from './rendering/SpeedLines';
import { CarTrail } from './rendering/CarTrail';
import { CrashShards } from './rendering/CrashShards';
import { HitWrecks } from './rendering/HitWrecks';
import { EffectRings } from './rendering/EffectRings';
import { ScreenFx } from './rendering/ScreenFx';
import { HUD } from './rendering/HUD';
import { DebugOverlay } from './rendering/DebugOverlay';
import { Shell } from './ui/Shell';
import { watchBack, watchEsc } from './ui/backStep';
import { openMode, ZEN_LOAD_FAILED_TEXT } from './ui/modeLoad';
import { watchPicture } from './ui/pictureNotice';
import { orStartupNotice } from './ui/startupNotice';
import { registerOffline } from './offline/register';
import { LeaderboardStore, type RunPlacement } from './state/Leaderboard';
import { DailyStore, type DailyResult } from './state/DailyStore';
import { ModeSharpness } from './utils/sharpness';
import { dailyDateKey, dailySeed } from './utils/daily';
import { GhostStore } from './state/GhostStore';
import {
  buildRecording,
  createGhostState,
  createRecordingBuffer,
  deploySetOf,
  recordFrame,
  type GhostRecording,
  type RecordingBuffer,
} from './game/Replay';
import { createIntent } from './game/Input';
import { SettingsStore } from './state/Settings';
import { ProgressStore } from './state/Progress';
import { unlockProgress } from './state/Unlocks';
import { MissionStore } from './state/MissionStore';
import { missionProgress, startBiomeUnlockRank } from './state/Missions';
import { biomesSeenForDistance } from './game/Biome';
import { roadCenterAt } from './game/Road';
import { MpRace } from './net/MpRace';
import { mountMpRaceUI } from './net/MpRaceUI';
import { inviteCode } from './net/invite';
import { BotRace } from './net/BotRace';
import type { RaceMoments } from './net/raceMoments';
import type { RaceHud, RaceView } from './net/RaceHud';
import { mountBotRaceUI } from './net/BotRaceUI';
import { Telemetry } from './utils/Telemetry';
import { biomeToastLabel } from './utils/biomeName';
import { lerp } from './utils/math';
import { isBigMilestone } from './utils/milestoneMoment';
import { bestToBeat, crossedBest } from './utils/newBest';
import { objectiveDoneText } from './utils/objectiveDone';
import { boostCount, pickupMoment, SHIELD_SAVED_TEXT } from './utils/pickupMoment';
import { raceFanfare, type RaceFanfare } from './utils/raceFanfare';
import { rivalOpacity } from './utils/rivalFade';
import { slowMoStarted, slowMoState } from './utils/slowMoState';
import { startGridShift } from './utils/startGrid';
import { wipeoutFanfare } from './utils/wipeoutFanfare';
import {
  BIOMES,
  CARS,
  COSMETICS,
  cosmeticById,
  type CosmeticSlot,
  CREDITS,
  CSS_PALETTE,
  STORE_CARS,
  carById,
  cssHex,
  GHOST,
  handlingFor,
  JUICE,
  MP_RACE,
  POSTFX,
  MAX_FRAME_DT,
  OBSTACLE_DEFS,
  ObstacleKind,
  PALETTE,
  POWERUP_DEFS,
  PowerupKind,
  RANKS,
  scoringFor,
  slowMoFor,
  SCORING,
  SLALOM_FX,
  STARTER_CAR_ID,
  TIMESTEP,
  UI,
  ZEN_MUSIC,
} from './utils/constants';

// TEST HOOKS (render-layer only — these live in the composition root, NEVER in
// the pure src/game/ layer): `window.__READY__` is flipped true once the first
// frame has actually been drawn, so an automated browser smoke test can wait for
// a real rendered scene before asserting/screenshotting.
//
// `window.__neonDebug` is a READ-ONLY per-frame state mirror for the live-validation
// sweep (a Playwright soak reads it via page.evaluate). It is gated OFF in normal prod
// boots — only populated under a dev build or `?debug=1` (see NEON_DEBUG below) — and
// exposes NO setters / NO commands, so it can never alter behaviour.
interface NeonDebug {
  mode: 'menu' | 'playing' | 'paused' | 'crashed' | 'zen';
  frame: number; // strictly increases per rendered frame — the stall canary
  seed: number;
  distance: number;
  vehicle: { lateral: number; speed: number };
  sharpness: number; // share of full pixel ratio for the active mode
  zen?: import('./zen/ZenSession').ZenDebugSnapshot;
}
declare global {
  interface Window {
    __READY__?: boolean;
    __neonDebug?: NeonDebug;
  }
}

// Gate: present only in a dev build OR with ?debug=1 (the same flag DebugOverlay uses).
// In a normal prod boot this is false → window.__neonDebug is never assigned.
const NEON_DEBUG =
  import.meta.env.DEV || new URLSearchParams(window.location.search).get('debug') === '1';
let neonFrame = 0; // monotonic rendered-frame counter (the liveness/stall canary)

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Missing #app mount point');

const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// Optional ?seed= URL override (test hook): pins the seed so a browser smoke test
// boots a DETERMINISTIC scene. null when absent (the normal case). Coerced to a
// 32-bit unsigned int to match the pure layer's seed handling.
const urlSeed = ((): number | null => {
  const raw = new URLSearchParams(window.location.search).get('seed');
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n >>> 0 : null;
})();

// Pure game layer. A ?seed= override makes the initial (menu) scene deterministic;
// otherwise the default seed is used until the first PLAY.
const game = urlSeed !== null ? createGameState(urlSeed) : createGameState();

// A fresh 32-bit run seed per PLAY so every run generates a DIFFERENT course.
// (The generator is fully seeded/deterministic; without this the seed stayed at
// the fixed default and every run replayed the identical course — the root cause
// of "every run feels the same".) The pure layer stays deterministic — the
// impurity (Math.random) lives only here in the composition root; tests pass
// explicit seeds.
const randomSeed = (): number => (Math.random() * 0x1_0000_0000) >>> 0;
// With a ?seed= override every PLAY reuses it (deterministic runs for tests);
// otherwise a fresh random course each play.
const playSeed = (): number => (urlSeed !== null ? urlSeed : randomSeed());

// Device input. Keyboard always; touch additionally on touch devices (parity).
// Touch steering binds to the CANVAS (not `app`) so taps on the shell overlays
// reach their buttons instead of being captured as steering.
const controls = new Controls();
controls.attachKeyboard(window);

// Player settings (sound, selected car) — persisted to localStorage.
const settings = new SettingsStore();

// Cross-run progression: lifetime stats + unlocked cars (resilient store).
const progress = new ProgressStore();

// Across-run missions + rank (resilient store; layered meta, never gates play).
const missions = new MissionStore();

// Synthesized audio — resumed on the first user gesture (autoplay policy).
const audio = new AudioEngine();
audio.setEnabled(settings.get('soundEnabled')); // honour persisted sound setting
audio.setMusicEnabled(settings.get('musicEnabled'));
const resumeAudio = () => void audio.resume();
window.addEventListener('keydown', resumeAudio, { once: true });
window.addEventListener('pointerdown', resumeAudio, { once: true });
window.addEventListener('touchstart', resumeAudio, { once: true });

// Rendering layer.
const scene = orStartupNotice(app, () => new SceneManager(app, isTouch));
const post = new PostProcessing(scene.scene, scene.camera, scene.renderer, isTouch);
// Honour the persisted "Retro FX" setting (off = disable the cinematic pass).
post.setQuality(!settings.get('lowFx')); // Retro FX off = LOW quality (skips bloom — the perf lever)
post.setCinematicEnabled(settings.get('cinematicFx')); // independent fullscreen-grade toggle
const environment = new Environment(scene.scene, game.seed);
const stars = new Starfield(scene.scene, game.seed);
const scenery = new ParallaxScenery(scene.scene);
scenery.setNeon(!settings.get('lowFx')); // HIGH = detailed silhouettes; LOW = plain pillars
const worldArch = new WorldArch(scene.scene);
const road = new RoadRenderer(scene.scene);
// Resolve the persisted car against the unlock state: a returning player whose
// saved selection is now locked (re-gated since they last played) snaps back to
// the always-free starter — so the menu/picker never open on a locked car.
if (!progress.isUnlocked(settings.get('selectedCarId'))) {
  settings.set('selectedCarId', STARTER_CAR_ID);
}
// Seed the renderer with the persisted car so the initial silhouette + colours
// are correct from the first frame (no flash of the base shape).
const vehicle = new VehicleRenderer(scene.scene, carById(settings.get('selectedCarId')));
if (settings.get('lowFx')) vehicle.setDetail('simple'); // honour persisted LOW quality at boot
// RIVAL GHOST: a SECOND translucent car, drawn from a SECOND sim state replayed in
// lockstep with the live run (input-replay — see game/Replay.ts). Built once;
// restyled to the recorded car's silhouette + ghost look at each race start.
// Rival/ghost use the deliberately SIMPLER 'simple' silhouette (gfx PR2): distinct from
// the hero player car at a glance + cheaper to render.
const ghostRenderer = new VehicleRenderer(scene.scene, undefined, 'simple');
ghostRenderer.setVisible(false);
// Race rival: keep its own car cosmetics and prepare the fade before its first draw.
const rivalRenderer = new VehicleRenderer(scene.scene, undefined, 'simple');
rivalRenderer.setOpacity(1);
rivalRenderer.setVisible(false);
// LIVE 2P (PR3-pt2): the finish line, drawn at the shared finish distance.
const finishLine = new FinishLine(scene.scene);
let mpRace: MpRace | null = null; // non-null + isRacing ⇒ a live 2P race is running
let botRace: BotRace | null = null; // non-null + isRacing ⇒ a vs-Computer race is running
let leaveRace: (() => void) | null = null;
let raceResultOpen = false;
// ZEN free-roam (a PARALLEL system, lazy-loaded). Non-null ⇒ Zen owns the frame: the
// forward sim + its renderers are bypassed entirely (see the frame() branch below).
let zen: import('./zen/ZenSession').ZenSession | null = null;
const traffic = new TrafficRenderer(scene.scene);
const gateLight = new GateLight(scene.scene);
const powerups = new PowerupRenderer(scene.scene);
traffic.setDetail(!settings.get('lowFx')); // HIGH = detailed obstacle silhouettes; LOW = plain boxes
// Biome view drives the environment palette + star brightness + a faint traffic
// tint, so it's built after the things it recolours.
const biomeView = new BiomeView(scene.scene, environment, stars, traffic);
// Motion juice — speed lines + the car light-trail; both scale density DOWN on
// touch for mobile GPU headroom.
const speedLines = new SpeedLines(scene.scene, isTouch ? JUICE.speedLineCountTouch : JUICE.speedLineCount);
const trail = new CarTrail(scene.scene, isTouch);
const trailInfo = { active: 0, cap: 0 };

// PROG-1 PR2: apply the player's EQUIPPED cosmetics (purely visual) to the renderer.
// Trail colour → CarTrail; glow colour → the player car's neon edges/ground glow.
// The glow override is sticky across car changes (CarMesh), so this only re-runs at
// boot + after an equip. NEVER touches the sim / per-car handling.
function applyCosmetics(): void {
  const trailCos = cosmeticById(progress.getEquipped('trail'));
  trail.setColor(trailCos ? trailCos.color : null);
  const glowCos = cosmeticById(progress.getEquipped('glow'));
  vehicle.setGlow(glowCos ? glowCos.color : null);
}

// PROG-1 PR3a: apply the EQUIPPED cosmetics to the store's live preview car (the
// same renderer path as in-game → WYSIWYG). Called on preview open + after an equip.
function applyCosmeticsToPreview(): void {
  if (!storePreview) return;
  const trailCos = cosmeticById(progress.getEquipped('trail'));
  storePreview.setTrail(trailCos ? trailCos.color : null);
  const glowCos = cosmeticById(progress.getEquipped('glow'));
  storePreview.setGlow(glowCos ? glowCos.color : null);
}
const shards = new CrashShards(scene.scene);
const hitWrecks = new HitWrecks(scene.scene);
const rivalWrecks = new HitWrecks(scene.scene, true);
const effectRings = new EffectRings(scene.scene);
const screenFx = new ScreenFx(app);
const hud = new HUD(app);
const debug = new DebugOverlay(app);
const telemetry = new Telemetry();

// Touch steering on the canvas; DRIFT button in `app` (shown only while playing).
if (isTouch) controls.attachTouch(scene.renderer.domElement, app);

// Persisted leaderboard: top-10 runs + per-car bests (localStorage). Migrates
// the legacy single-best on first load; the "BEST" readout derives from #1.
const leaderboard = new LeaderboardStore();

// Daily challenge results (OPP-09): per-day best + run count, kept SEPARATE from
// the leaderboard (fixed per-date seed, not comparable to random runs).
const daily = new DailyStore();
const currentDailyDateKey = () => dailyDateKey(new Date());

// Rival-ghost recordings: the best input-replay per mode (classic / daily).
const ghosts = new GhostStore();

// Front-end shell (start / settings / car picker / crash overlays).
const canonicalUrl = window.location.origin + window.location.pathname;
// The car-picker 3D preview's renderer — created when the picker opens, disposed
// when it closes (held here so the shell callbacks can manage its lifecycle).
let carPreview: CarPreview | null = null;
// STORE live cosmetic preview (PR3a) — a CarPreview shown inside the store screen.
let storePreview: CarPreview | null = null;

// Resolve the car to start a run in, defensively falling back to the always-free
// starter if the persisted selection is somehow locked. Shared by the normal and
// daily launch paths so both apply the same guard.
const resolvePlayCarId = (): string => {
  let carId = settings.get('selectedCarId');
  if (!progress.isUnlocked(carId)) {
    carId = STARTER_CAR_ID;
    settings.set('selectedCarId', carId);
    vehicle.applyCar(carById(carId));
  }
  return carId;
};
// --- Rival ghost run-state (spans the frame loop) -------------------------------
let recBuf: RecordingBuffer = createRecordingBuffer(); // the live run's recorded intents
let ghostGame: GameState | null = null; // the replaying ghost sim (null = not racing one)
let ghostRec: GhostRecording | null = null;
let ghostDeploySet = new Set<number>();
let ghostFrame = 0;
let ghostActive = false; // still feeding recorded intents (false once the recording ends)
let ghostBeaten = false; // latched the moment the live run out-scores the ghost's final score
let newBestShown = false;
let dailyBest = 0; // today's Daily best when this run started
let dailyKey = 0; // the day whose Daily road this run drives
const dailyTarget = { distance: 0, score: 0 }; // what the Daily HUD shows
let gateCueShown = false;
const ghostScratchIntent = createIntent(); // reused each sub-step (no per-frame allocation)

/**
 * Set up recording + (optionally) the rival ghost for a starting run, returning the
 * SEED the live run should use. When racing a ghost we run on ITS seed so both race
 * the SAME course: classic adopts the ghost's recorded seed; daily already shares
 * today's fixed seed, so we only race a ghost recorded on today's seed (a stale
 * ghost from another day is skipped). Sets module run-state only.
 */
function setupRunGhost(mode: GameMode, defaultSeed: number): number {
  recBuf = createRecordingBuffer();
  ghostGame = null;
  ghostRec = null;
  ghostActive = false;
  ghostBeaten = false;
  newBestShown = false;
  gateCueShown = false;
  ghostRenderer.setVisible(false);

  const rec = settings.get('ghostRace') ? ghosts.get(mode) : null;
  if (!rec || (mode === GameMode.DailySlalom && rec.seed !== defaultSeed)) return defaultSeed;

  const liveSeed = mode === GameMode.Classic ? rec.seed : defaultSeed;
  ghostRec = rec;
  ghostDeploySet = deploySetOf(rec);
  ghostFrame = 0;
  ghostActive = true;
  ghostGame = createGhostState(rec, {
    handling: handlingFor(rec.carId),
    scoring: scoringFor(rec.carId),
    slowMo: slowMoFor(rec.carId),
  });
  ghostRenderer.applyCar(carById(rec.carId)); // the recorded car's silhouette...
  ghostRenderer.makeGhost(); // ...restyled as the translucent phantom
  return liveSeed;
}

const playRaceEnd = (view: { result: RaceFanfare | null; disconnected: boolean }): void => {
  if (!audio.started) return;
  const end = raceFanfare(view.result, view.disconnected);
  if (end === 'win') audio.playRaceWin();
  else if (end === 'lose') audio.playRaceLose();
  else if (end === 'draw') audio.playMilestone();
};

const endRace = (view: RaceView, showCredits: RaceHud['showCredits']): void => {
  raceResultOpen = true;
  const earned = view.result === 'win' ? CREDITS.raceWin : CREDITS.raceConsolation;
  showCredits(earned, progress.addCredits(earned));
  playRaceEnd(view);
  // Give the win glow precedence over any pickup glow from the final tick.
  queueMicrotask(() => {
    if (raceFanfare(view.result, view.disconnected) === 'win') screenFx.pulsePickup(CSS_PALETTE.ahead);
  });
};

const liveRaceOn = (): boolean => mpRace !== null && mpRace.isRacing;

const openMpLobby = (invitedCode?: string): void => {
  audio.setMuted(false);
  const carId = resolvePlayCarId();
  leaveRace = mountMpRaceUI(app, {
    game,
    localCarId: carId,
    gameUrl: canonicalUrl,
    invitedCode,
    onStartCount: (count) => audio.playRaceCount(count),
    onLeadChange: (localLeads) => audio.playLeadChange(localLeads), onNewWorld: () => audio.playMilestone(),
    onRacing: (race) => {
      raceResultOpen = false;
      audio.setMuted(document.hidden);
      shell.hide(); // the lobby was an external menu — NOW enter real play mode (body.playing on)
      mpRace = race;
      rivalRenderer.applyCar(carById(race.remoteCarId));
      rivalRenderer.setVisible(true);
    },
    // Crash-slowdown cue: the local car hit something and slowed (the run continues).
    onLocalCrash: () => {
      screenFx.flashCrash();
      scene.addShake(JUICE.nearMissShake[JUICE.nearMissShake.length - 1]);
      if (audio.started) audio.playCrash();
    },
    onResult: endRace,
    onLeaveRace: () => {
      mpRace = null; audio.setMuted(false);
      leaveRace = null;
        raceResultOpen = false;
      rivalRenderer.setVisible(false);
      finishLine.setVisible(false);
      returnToMenu(game); // fully reset the sim — no stale race carries into the menu
      shell.showStart();
    },
    onExit: () => {
      leaveRace = null;
      shell.showStart();
    },
  });
};

const exitZen = (): void => {
  zen?.dispose();
  zen = null;
  scene.setSharpness(sharpness.leaveZen());
  post.setSize(window.innerWidth, window.innerHeight);
  shell.showStart();
};

const stepBack = (): void => {
  if (zen) {
    exitZen();
  } else if (leaveRace && (raceResultOpen || (!mpRace && !botRace))) {
    leaveRace();
  } else {
    shell.stepBack();
  }
};

const onScreen = watchBack(window, stepBack);
const shell = new Shell(app, settings, leaderboard, audio, {
  isTouch,
  shareUrl: canonicalUrl,
  onScreen,
  raceGoesOn: liveRaceOn,
  // Resolve the selected car's handling fresh each run (the picker can change
  // it between runs) and pass it into the pure sim — the game layer never reads
  // settings/UI itself.
  onPlay: () => {
    audio.setMuted(false); // a fresh run is never muted (defensive)
    const carId = resolvePlayCarId();
    // The chosen starting biome is a cosmetic mission/rank reward (visual only).
    // Fresh random seed each run — UNLESS racing the ghost, which adopts the ghost's
    // recorded seed so both run the same course (setupRunGhost returns the seed).
    const seed = setupRunGhost(GameMode.Classic, playSeed());
    startRun(game, handlingFor(carId), missions.startBiome(), seed, scoringFor(carId), GameMode.Classic, slowMoFor(carId));
  },
  // OPP-09 / Daily Slalom: start TODAY'S daily challenge — same fixed seed all day
  // (replayable). mode='dailySlalom' makes the sim a constant-speed, gates-only
  // slalom AND routes the run-end result to the daily store (not the main
  // leaderboard). Uses the player's LOCAL date (see dailySeed).
  onPlayDaily: () => {
    audio.setMuted(false);
    const carId = resolvePlayCarId();
    // Daily seed is fixed for the day; setupRunGhost races a ghost only if it was
    // recorded on THIS seed (today), and returns that same seed.
    const today = new Date();
    dailyKey = dailyDateKey(today);
    const seed = setupRunGhost(GameMode.DailySlalom, dailySeed(today));
    dailyBest = daily.today(dailyKey)?.bestScore ?? 0;
    dailyTarget.score = dailyBest;
    startRun(game, handlingFor(carId), missions.startBiome(), seed, scoringFor(carId), GameMode.DailySlalom, slowMoFor(carId));
  },
  onPause: () => {
    if (!liveRaceOn()) pause(game);
    audio.setMuted(true); // silence the engine drone while paused
  },
  onResume: () => {
    resume(game);
    audio.setMuted(false);
  },
  onMenu: () => {
    if (mpRace || botRace) leaveRace?.();
    returnToMenu(game); // fully reset — no stale run carries into the menu
    audio.setMuted(false);
    ghostGame = null; // drop any rival ghost; the next run sets up its own
    ghostRenderer.setVisible(false);
  },
  onMultiplayer: () => openMpLobby(),
  // vs-COMPUTER race: open the difficulty picker; on pick it starts a LOCAL BotRace
  // (a 2nd GameState driven by bot intents on the same shared course) and hands the
  // running race back here to step + render the rival.
  onVsComputer: () => {
    audio.setMuted(false);
    const carId = resolvePlayCarId();
    const botCarId = CARS.find((c) => c.id !== carId)?.id ?? carId; // a visually distinct rival
    leaveRace = mountBotRaceUI(app, {
      game,
      localCarId: carId,
      botCarId,
      makeSeed: playSeed,
      onStartCount: (left) => audio.playRaceCount(left),
      onLeadChange: (leads) => audio.playLeadChange(leads), onNewWorld: () => audio.playMilestone(),
      onRacing: (race) => {
        raceResultOpen = false;
        shell.hide(); // the picker was an external menu — NOW enter real play mode (body.playing on)
        botRace = race; audio.setMuted(document.hidden);
        rivalRenderer.applyCar(carById(race.rivalCarId));
        rivalRenderer.setVisible(true);
      },
      // Crash-slowdown cue: the player hit something and slowed (the run continues).
      onLocalCrash: () => {
        screenFx.flashCrash();
        scene.addShake(JUICE.nearMissShake[JUICE.nearMissShake.length - 1]);
        if (audio.started) audio.playCrash();
      },
      onResult: endRace,
      onLeaveRace: () => {
        botRace = null; audio.setMuted(false);
        leaveRace = null;
        raceResultOpen = false;
        rivalRenderer.setVisible(false);
        finishLine.setVisible(false);
        returnToMenu(game); // fully reset the sim — no stale race carries into the menu
        shell.showStart();
      },
      onExit: () => {
        leaveRace = null;
        shell.showStart();
      },
    });
  },
  // ZEN free-roam (PR1): a PARALLEL system — lazy-load the zen module (kept out of the
  // racing bundle), then it OWNS the frame loop (forward sim bypassed) until EXIT.
  onZen: () => {
    const carId = resolvePlayCarId();
    const glow = cosmeticById(progress.getEquipped('glow'))?.color ?? null;
    void openMode(() => import('./zen/ZenSession'), ({ ZenSession }) => {
      scene.setSharpness(sharpness.enterZen());
      zen = new ZenSession({
        // A FRESH world each time you ENTER Zen (playSeed = a random u32), so there's always something
        // new to explore — UNLESS ?seed= pins it (deterministic for tests + the OG capture). Re-entering
        // draws a new seed → a new world. The impurity (Math.random) stays in the composition root.
        seed: playSeed(),
        renderer: scene.renderer,
        car: carById(carId),
        glow,
        parent: app,
        isTouch,
        lowFx: settings.get('lowFx'),
        soundOn: settings.get('soundEnabled'),
        onToggleSound: () => shell.toggleSound(),
        onMoment: (moment) => audio.playZenMoment(moment),
        onNote: (note) => audio.playZenNote(note),
        onExit: exitZen,
      });
    },
    () => shell.showStart(ZEN_LOAD_FAILED_TEXT));
  },
  credits: () => progress.getCredits(), // PROG-1 balance readout (start + WIPEOUT)
  // PROG-1 PR2 STORE: live data + spend/equip actions. Buying a car adds it to the
  // SAME unlocked[] the stat path fills (dual-unlock); cosmetics are purely visual.
  store: {
    balance: () => progress.getCredits(),
    cars: () =>
      STORE_CARS.map((sc) => ({
        id: sc.carId,
        name: carById(sc.carId).displayName,
        price: sc.price,
        owned: progress.isUnlocked(sc.carId), // bought OR stat-earned (dual-unlock)
        affordable: progress.canAfford(sc.price),
      })),
    cosmetics: () =>
      COSMETICS.map((c) => ({
        id: c.id,
        name: c.name,
        slot: c.slot,
        price: c.price,
        color: cssHex(c.color),
        owned: progress.isOwned(c.id),
        equipped: progress.getEquipped(c.slot) === c.id,
        affordable: progress.canAfford(c.price),
      })),
    buyCar: (id) => {
      const sc = STORE_CARS.find((s) => s.carId === id);
      if (sc) progress.buyCar(id, sc.price);
    },
    buyCosmetic: (id) => {
      const c = cosmeticById(id);
      if (c) progress.buyCosmetic(id, c.price);
    },
    equip: (slot, id) => {
      progress.equip(slot as CosmeticSlot, id);
      applyCosmetics(); // reflect the newly-equipped cosmetic on the in-game car
      applyCosmeticsToPreview(); // ...and on the store preview
    },
    // LIVE PREVIEW (PR3a): a 3D preview of the SELECTED car with the equipped
    // cosmetics; hovering a cosmetic previews it transiently (no commit).
    onPreviewEnter: (container) => {
      storePreview?.dispose();
      storePreview = new CarPreview(container, carById(resolvePlayCarId()));
      applyCosmeticsToPreview();
    },
    onPreviewExit: () => {
      storePreview?.dispose();
      storePreview = null;
    },
    previewCosmetic: (slot, id) => {
      // id → preview that cosmetic on its slot; null → revert to the EQUIPPED item.
      const source = id ?? progress.getEquipped(slot as CosmeticSlot);
      const color = cosmeticById(source)?.color ?? null;
      if (slot === 'trail') storePreview?.setTrail(color);
      else if (slot === 'glow') storePreview?.setGlow(color);
    },
  },
  applyCar: (carId) => {
    vehicle.applyCar(carById(carId));
    storePreview?.setCar(carById(carId));
  },
  // 3D car-picker preview (own light renderer; created on enter, disposed on
  // exit — never runs behind the game).
  onCarPickerEnter: (container, carId) => {
    carPreview?.dispose();
    carPreview = new CarPreview(container, carById(carId));
  },
  onCarPickerCar: (carId) => carPreview?.setCar(carById(carId)),
  onCarPickerExit: () => {
    carPreview?.dispose();
    carPreview = null;
  },
  // Picker lock state: a persisted-unlocked car is null (selectable); otherwise
  // show its requirement + live progress. Monotonic — once earned, never locked.
  carLock: (carId) => (progress.isUnlocked(carId) ? null : unlockProgress(carId, progress.getStats())),
  onLowFxChange: (lowFx) => {
    post.setQuality(!lowFx);
    vehicle.setDetail(lowFx ? 'simple' : 'hero'); // LOW drops the player car to the cheap silhouette
    traffic.setDetail(!lowFx); // LOW drops obstacles to plain boxes (detailed silhouettes on HIGH)
    scenery.setNeon(!lowFx); // LOW falls back to plain scenery pillars
  },
  onCinematicFxChange: (on) => post.setCinematicEnabled(on), // skip the fullscreen grade pass when off

  // MISSIONS panel data (read fresh each time the panel opens). All cosmetic —
  // nothing here gates the core run.
  missions: {
    active: () => {
      const st = missions.state();
      return st.active.map((m) => missionProgress(m, st.stats));
    },
    rank: () => {
      const st = missions.state();
      const next = RANKS[st.rank + 1];
      const nextUnlock = next
        ? next.reward.startBiome !== undefined
          ? `Start in ${BIOMES[next.reward.startBiome].displayName}`
          : `Title: ${next.reward.title}`
        : null;
      return {
        name: RANKS[st.rank].name,
        completed: st.completed,
        nextName: next ? next.name : null,
        toNext: next ? Math.max(0, next.missionsRequired - st.completed) : 0,
        nextUnlock,
      };
    },
    startBiomes: () =>
      BIOMES.map((b, index) => {
        const unlocked = missions.startBiomeUnlocked(index);
        const r = startBiomeUnlockRank(index);
        return {
          index,
          name: b.displayName,
          unlocked,
          requirement: unlocked || r === null ? null : `Rank: ${RANKS[r].name}`,
          selected: index === missions.startBiome(),
        };
      }),
    selectStartBiome: (index: number) => missions.setStartBiome(index),
  },
  // OPP-09 DAILY panel data (read fresh each time the screen opens). `today` is
  // keyed on the player's LOCAL date; history is the rolling 7-day window.
  daily: {
    today: () => daily.today(currentDailyDateKey()),
    streak: () => daily.streak(dailyDateKey(new Date())),
    history: () => daily.history(),
  },
});
watchEsc(window, () => zen !== null || (leaveRace !== null && !mpRace && !botRace), stepBack);
applyCosmetics(); // apply any persisted equipped cosmetics from the first frame
shell.showStart();
document.getElementById('start-status')?.remove();

const invitedCode = inviteCode(window.location.search);
if (invitedCode) {
  const url = new URL(window.location.href);
  url.searchParams.delete('race');
  history.replaceState(history.state, '', url);
  shell.hideForExternal();
  openMpLobby(invitedCode);
}

// MULTIPLAYER CONNECTION TEST (MP-1 PR1): a standalone overlay reached via ?mp=1.
// Connection foundation only — connect two peers, measure RTT, run the cross-engine
// determinism probe. No gameplay. Available in production builds so it can be tested
// on real devices against the deployed signaling function (lazy-loaded so the netcode
// never ships in the normal play path).
if (new URLSearchParams(window.location.search).get('mp') === '1') {
  void import('./net/MultiplayerTestUI').then((m) => m.mountMultiplayerTest(app));
}

// TEST-ONLY screen hook (DEV builds ONLY). `import.meta.env.DEV` is false in the
// production `vite build`, so this whole block is dead-code-eliminated from the
// shipped bundle — a real user can never spoof a screen with fabricated data. It
// boots straight into a post-run screen state (the WIPEOUT placement / chase-target
// / daily-result / unlock variants) that otherwise only appears after a full run,
// so Playwright can DOM-assert them deterministically. Pure presentation:
// shell.showCrash only sets DOM text (no store writes), so injecting fixtures here
// has no side effects. NOTE: render-layer only — touches nothing in src/game/.
if (import.meta.env.DEV) {
  const urlScreen = new URLSearchParams(window.location.search).get('screen');
  if (urlScreen) {
    const best = { distance: 3000, score: 12000 };
    // The fixtures are a fixed list of [name, fn] pairs. We MATCH the user-controlled
    // `urlScreen` against each known name (an equality guard) and call the matched —
    // KNOWN — function. The invoked function is therefore NEVER selected by a user-
    // controlled property/key lookup (no `obj[user]()` / `map.get(user)()`), so there
    // is no prototype-dispatch hole and nothing dynamic to mis-dispatch (clears CodeQL
    // js/unvalidated-dynamic-method-call).
    const fixtures: ReadonlyArray<readonly [string, () => void]> = [
      // classic board placement + a chase target
      ['wipeout-rank', () =>
        shell.showCrash(8200, 1640, best, 4.5, [], [], { rank: 3, isCarBest: false, carId: 'pulse', target: { rank: 2, score: 9400, gap: 1200 } }, null)],
      // the #1 "NEW BEST!" punch
      ['wipeout-best', () =>
        shell.showCrash(15000, 2600, best, 6.0, [], [], { rank: 1, isCarBest: true, carId: 'pulse', target: null }, null)],
      // a per-car best with no board rank
      ['wipeout-carbest', () =>
        shell.showCrash(5400, 1100, best, 2.5, [], [], { rank: null, isCarBest: true, carId: 'nova', target: null }, null)],
      // unlock + mission/rank celebration lines
      ['wipeout-unlock', () =>
        shell.showCrash(9100, 1800, best, 3.5, ['Nova'], ['MISSION COMPLETE: Thread 25 near-misses', 'RANK UP: Runner!', 'UNLOCKED: Nova'], { rank: 5, isCarBest: false, carId: 'pulse', target: { rank: 4, score: 9300, gap: 200 } }, null)],
      // daily-result card (new daily best)
      ['wipeout-daily', () =>
        shell.showCrash(6400, 1200, { distance: 1200, score: 6400 }, 1.0, [], [], null, { isBest: true, runs: 1, bestScore: 6400, bestDistance: 1200, firstOfDay: true, streak: 3 }, 80)],
    ];
    // Match the requested screen against the known names; an unknown value matches
    // nothing and safely no-ops. The called `run` is a KNOWN function, not a lookup.
    for (const [name, run] of fixtures) {
      if (name === urlScreen) {
        run();
        break;
      }
    }
  }
}

watchPicture(scene.renderer.domElement, app, () => shell.requestPause());

// Auto-pause an active run when the page goes into the background. Keep audio
// muted while the page is hidden or the pause screen is open.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) shell.requestPause();
  audio.setMuted(document.hidden || shell.isPaused);
});

// Draw fewer pixels when the device can't keep up. `?sharpness=full` turns this off, for
// pictures and measurements that must compare like with like.
const sharpness = new ModeSharpness(
  new URLSearchParams(window.location.search).get('sharpness') === 'full',
);

let last = performance.now();
let accumulator = 0;
let prevPhase = game.phase;
let roadCueFrom = 0;
let slowmo = 0;
let prevSlowMoTimer = game.powerups.effects.slowMoTimer;
let ready = false; // flips true after the first rendered frame (test hook)
const NO_UNLOCKS: string[] = [];
const drawn = new DrawnGame();
const menuDrive = new MenuDrive();
const drawnRival = new DrawnGame();

function beforeRaceStep(): void {
  drawn.before(game);
  hitWrecks.note(game, scene.lessMotion.matches);
  const rival = liveRaceOn() ? mpRace?.remoteGame : botRace?.rivalGame;
  if (rival) {
    drawnRival.before(rival);
    rivalWrecks.note(rival, scene.lessMotion.matches);
  }
}

function frame(now: number): void {
  const ms = now - last;
  last = now;
  telemetry.push(ms);

  const realDt = Math.min(ms / 1000, MAX_FRAME_DT); // clamp tab-switch stalls

  // ZEN free-roam owns the frame: drive its parallel model + renderer and BYPASS the
  // entire forward sim/render path (no update(game,…), no forward renderers). Steering
  // reuses the shared Controls; the throttle lives in the Zen session.
  if (zen) {
    zen.tick(controls.intent.steer, realDt);
    const zenScale = sharpness.push('zen', ms, true);
    if (zenScale !== null) scene.setSharpness(zenScale);
    if (audio.started) {
      const { sound } = zen;
      audio.updateMusic('zen', sound.speed, sound.world);
      audio.setSpeed(sound.speed * ZEN_MUSIC.engineRange);
      audio.setBiomeTone(sound.tone);
    }
    controls.endFrame();
    neonFrame++;
    if (NEON_DEBUG) {
      window.__neonDebug = {
        mode: 'zen',
        frame: neonFrame,
        seed: game.seed,
        distance: game.distance,
        vehicle: { lateral: game.vehicle.lateral, speed: game.vehicle.speed },
        sharpness: sharpness.scale('zen'),
        zen: zen.debugSnapshot(),
      };
    }
    requestAnimationFrame(frame);
    return;
  }

  const playing = game.phase === Phase.Playing;

  const raceScale = sharpness.push('race', ms, playing);
  if (raceScale !== null) {
    scene.setSharpness(raceScale);
    post.setSize(window.innerWidth, window.innerHeight);
  }

  // Advance the sim only while playing. When on the menu / paused / crash
  // screens, don't bank time in the accumulator (so resuming never fast-forwards
  // a backlog of steps).
  let nearMisses = 0;
  let nearMissClosest = Infinity; // smallest near-miss gap across this frame's substeps (OPP-14)
  let gateThreads = 0; // clean gate threads this frame (Daily Slalom feedback)
  let gateCenteredness = 0; // the latest thread's centeredness (0 edge → 1 centre)
  let gateMilestone = false; // a clean-streak milestone was crossed this frame
  let gateMissed = false; // a slalom miss cost a life this frame but the run continued
  let collectedKind: PowerupKind | null = null;
  let shieldBlocked = false;
  let rampBoosts = 0;
  let milestoneLabel: string | null = null;
  let biomeCelebrate = false;
  let objectiveLabel: string | null = null;
  const mpActive = liveRaceOn();
  const botActive = botRace?.isRacing ?? false;
  const raceActive = mpActive || botActive;
  let moments: RaceMoments | null = null;
  if (mpActive) {
    // LIVE 2P lockstep: schedule + send local input, then step BOTH sims for every
    // frame whose inputs are known (stalls cleanly if the remote input is late).
    // controls.endFrame() below clears the deploy edge, same as the SP path.
    mpRace!.tick(controls.intent, performance.now(), beforeRaceStep);
    moments = mpRace!.moments;
  } else if (botActive) {
    // vs-COMPUTER: step BOTH sims at the fixed timestep, generating the bot's intent
    // each sub-step from ITS OWN state (anti-rubber-band). Same deploy-latch handling
    // as SP (update consumes it; controls.endFrame() below clears it).
    moments = botRace!.tick(controls.intent, realDt, beforeRaceStep);
  } else if (playing) {
    // Optional micro slow-mo after a near-miss: feed the sim scaled time.
    const simScale = slowmo > 0 ? JUICE.slowmoScale : 1;
    if (slowmo > 0) slowmo -= realDt;
    accumulator += realDt * simScale;
    while (accumulator >= TIMESTEP) {
      // Only record / advance the ghost on REAL playing sub-steps — a crash mid-loop
      // turns later sub-steps into no-ops (update() freezes once Crashed), which we
      // must not record or step the ghost through.
      const liveStep = game.phase === Phase.Playing;
      // RECORD this sub-step's intent BEFORE update() consumes the deploy latch.
      if (liveStep) recordFrame(recBuf, controls.intent);
      drawn.before(game);
      hitWrecks.note(game, scene.lessMotion.matches);
      // Keep sampling the ghost's pose after its recording ends.
      if (liveStep && ghostGame) drawnRival.before(ghostGame);
      update(game, controls.intent, TIMESTEP);
      // REPLAY the rival ghost in LOCKSTEP — one ghost step per live step, same dt,
      // feeding the next recorded intent. Same seed + inputs ⇒ its exact run (#73).
      if (liveStep && ghostActive && ghostGame && ghostRec) {
        ghostScratchIntent.steer = ghostRec.steers[ghostFrame];
        ghostScratchIntent.deploySlowMo = ghostDeploySet.has(ghostFrame);
        update(ghostGame, ghostScratchIntent, TIMESTEP);
        ghostFrame++;
        if (ghostFrame >= ghostRec.steers.length) {
          ghostActive = false; // recording exhausted — freeze + fade the ghost car
          ghostRenderer.markEnded();
        }
        // Beat-the-ghost moment: the first instant the live score passes the ghost's
        // FINAL score (you've out-scored its whole run). A phantom — no collision.
        if (!ghostBeaten) {
          const liveScore = isSlalom(game) ? game.slalomScore.score : game.score.score;
          if (liveScore > ghostRec.score) {
            ghostBeaten = true;
            hud.showToast('GHOST BEATEN!', cssHex(GHOST.glowColor));
          }
        }
      }
      nearMisses += game.lastEvents.nearMisses;
      nearMissClosest = Math.min(nearMissClosest, game.lastEvents.nearMissClosest ?? Infinity);
      if (game.lastEvents.gateThreaded) {
        gateThreads += 1;
        gateCenteredness = game.lastEvents.gateCenteredness ?? 0;
        if (game.lastEvents.gateMilestone) gateMilestone = true;
      }
      if (game.lastEvents.gateMissed) gateMissed = true;
      if (game.lastEvents.collected) collectedKind = game.lastEvents.collected;
      if (game.lastEvents.shieldBlocked) shieldBlocked = true;
      rampBoosts += game.lastEvents.rampBoosts ?? 0;
      if (game.lastEvents.milestone) milestoneLabel = game.lastEvents.milestone;
      if (game.lastEvents.biomeChanged) biomeCelebrate = true;
      if (game.lastEvents.objectiveDone) objectiveLabel = game.lastEvents.objectiveDone;
      accumulator -= TIMESTEP;
    }
  } else {
    accumulator = 0;
    // Not playing: drop any deploy armed off the track (menu / pause / crash) so
    // it can't fire on the next run's first step. (The sim consumes it while
    // playing; here there are no sub-steps to do so.)
    controls.intent.deploySlowMo = false;
  }
  controls.showSlowMo(slowMoState(game.powerups.effects));
  const slowMoTimer = game.powerups.effects.slowMoTimer;
  const didStartSlowMo = slowMoStarted(prevSlowMoTimer, slowMoTimer);
  prevSlowMoTimer = slowMoTimer;
  screenFx.showSlowMo(game.phase === Phase.Playing ? slowMoTimer : 0);
  if (moments) {
    nearMisses = moments.nearMisses;
    nearMissClosest = moments.nearMissClosest;
    collectedKind = moments.collected;
    shieldBlocked = moments.shieldBlocked;
    rampBoosts = moments.rampBoosts;
  }
  controls.endFrame();

  const newBest = playing && !mpActive && !botActive &&
    crossedBest(isSlalom(game) ? game.slalomScore.score : game.score.score, bestToBeat(isSlalom(game), leaderboard.bestRun().score, dailyBest), newBestShown);
  if (newBest) newBestShown = true;

  const crashed = game.phase === Phase.Crashed && prevPhase === Phase.Playing;

  // Near-miss CRESCENDO (OPP-13+04): feedback escalates across 4 combo bands —
  // restrained at low combo, an event at a high streak. The tier comes from the
  // live combo (scoring is unchanged); each channel scales by the JUICE table.
  // OPP-14 tie-in: a tight GRAZE (very close pass) bumps the tier by +1 (capped),
  // so shaving the paint punches above its combo band even at a low combo.
  const grazeBump = nearMissClosest <= JUICE.nearMissGrazeBumpGap ? 1 : 0;
  const nmTier = nearMisses > 0 ? Math.min(nearMissTier(game.score.combo) + grazeBump, JUICE.nearMissTierThresholds.length) : 0;
  if (nearMisses > 0) {
    screenFx.pulseNearMiss(JUICE.nearMissEdge[nmTier]); // brighter edge at higher tier
    speedLines.burst(); // a quick whoosh streak reinforcing the near-miss/combo
    if (!raceActive) slowmo = JUICE.nearMissSlowmo;
    const shakeMag = JUICE.nearMissShake[nmTier];
    if (shakeMag > 0) scene.addShake(shakeMag); // tier 0 = no shake (stays slick)
    if (!raceActive && nmTier >= JUICE.nearMissCalloutTier) hud.showNearMiss(JUICE.nearMissCalloutText[nmTier]);
    if (nmTier >= JUICE.nearMissCaTier) post.pulseAberration(POSTFX.aberrationPulsePeak); // top tier only
  }
  // DAILY SLALOM feedback — its OWN signal (gate threads), NOT the near-miss path.
  // SLALOM-ONLY: the gate-thread EVENT also fires in classic (slalom scoring reads
  // it via a mode-agnostic seam), so the FEEDBACK must be guarded by isSlalom here
  // — otherwise threading a gate in CLASSIC would pulse+chime, which #64 removed
  // (classic gates: thread = nothing, wall = crash).
  // PER-GATE is deliberately SUBTLE (fires ~every second): a light edge pulse +
  // a chime, both scaled by how centred the thread was. NO per-gate shake or
  // slow-mo (that constant heaviness was the problem we removed with gate near-
  // misses). A STREAK MILESTONE is the loud, earned moment: a bright pulse + a
  // small one-off shake + the milestone fanfare + a callout. (A miss is the crash
  // sting, below.)
  if (isSlalom(game) && gateThreads > 0) {
    const c = gateCenteredness; // already clamped 0..1 at detection
    screenFx.pulseNearMiss(SLALOM_FX.gatePulseMin + (SLALOM_FX.gatePulseMax - SLALOM_FX.gatePulseMin) * c);
    audio.playNearMiss(SLALOM_FX.gatePitchMin + (SLALOM_FX.gatePitchMax - SLALOM_FX.gatePitchMin) * c);
    if (gateMilestone) {
      screenFx.pulseNearMiss(SLALOM_FX.milestonePulse);
      scene.addShake(SLALOM_FX.milestoneShake);
      audio.playMilestone();
      hud.showNearMiss(`CLEAN x${game.slalomScore.cleanMultiplier}`);
    }
  }
  // SLALOM MISS sting (PR 3): a non-fatal gate-wall miss (lost a life, run
  // continues) — pronounced punctuation: a flash + a notable shake (below the full
  // crash shake; the run isn't over). The streak just reset; the FATAL miss is the
  // crash block below instead. `gateMissed` is set only in slalom, but guard by
  // isSlalom anyway (defensive — never let a slalom signal feed classic).
  if (isSlalom(game) && gateMissed) {
    screenFx.flashCrash();
    scene.addShake(SLALOM_FX.missShake);
    hud.showNearMiss(`MISS · ${game.lives} LEFT`);
  }
  if (didStartSlowMo) {
    screenFx.pulsePickup(cssHex(POWERUP_DEFS[PowerupKind.SlowMo].color));
    if (audio.started) audio.playSlowMo();
  }
  // Powerup collection juice: a screen glow in the pickup's colour. A shield
  // absorbing a crash flashes the shield colour ("saved!").
  if (collectedKind) screenFx.pulsePickup(cssHex(POWERUP_DEFS[collectedKind].color));
  if (shieldBlocked) screenFx.pulsePickup(cssHex(POWERUP_DEFS[PowerupKind.Shield].color));
  // Ramp boost juice: a green flash in the ramp's "go" colour.
  if (rampBoosts > 0) screenFx.pulsePickup(cssHex(OBSTACLE_DEFS[ObstacleKind.Ramp].color));
  let unlockedNames = NO_UNLOCKS;
  let missionLines = NO_UNLOCKS;
  let rankUps = 0;
  // SP run-end recording (leaderboard / daily / missions / ghost) — SKIPPED during a
  // live 2P race: MP race-end + win/lose is PR3 (a local crash here just freezes the
  // local car while the remote keeps racing; no SP wipeout / leaderboard write).
  // Run-end (solo classic/daily only). NOTE: this also excludes vs-Computer races
  // even though it only checks `!mpActive` — a bot race runs the player sim with
  // mpRace=true, which converts a crash to a slowdown, so the player game never
  // reaches Phase.Crashed mid-race (→ `crashed` is false here). So race credits come
  // ONLY from the onResult win-award, never this per-run block (no double-award). If
  // the crash path ever stops converting in races, add an explicit `&& !botActive`.
  if (crashed && !mpActive) {
    scene.addShake(JUICE.shakeMagnitude);
    const carIdNow = settings.get('selectedCarId');
    const car = carById(carIdNow);
    const glow = cosmeticById(progress.getEquipped('glow'))?.color ?? car.cosmetic.glow;
    const pieces = [car.cosmetic.body, glow, car.cosmetic.accent];
    shards.burst(game.vehicle.lateral, pieces, scene.lessMotion.matches);
    screenFx.flashCrash();
    // Route the result by run type, keeping daily + main board SEPARATE (OPP-09).
    // A DAILY run records ONLY to the daily store (today's best + run count); a
    // normal run records ONLY to the leaderboard. Neither writes to the other.
    let placement: RunPlacement | null = null;
    let dailyResult: DailyResult | null = null;
    let bestForCrash = leaderboard.bestRun();
    // The run's score: slalom uses its event-driven score, classic the integral.
    const runScore = isSlalom(game) ? game.slalomScore.score : game.score.score;
    let creditsEarned = 0;
    if (isSlalom(game)) {
      // Daily Slalom submits its OWN event-driven score (not the classic integral).
      dailyResult = daily.submitDaily(dailyKey, game.slalomScore.score, game.distance, carIdNow, currentDailyDateKey());
      bestForCrash = { distance: dailyResult.bestDistance, score: dailyResult.bestScore };
      // DAILY completion credits: once per day (the first run), plus a streak bonus.
      if (dailyResult.firstOfDay) {
        creditsEarned += CREDITS.dailyComplete + Math.min(dailyResult.streak * CREDITS.dailyStreakPerDay, CREDITS.dailyStreakCap);
        progress.addCredits(creditsEarned);
      }
    } else {
      placement = leaderboard.submit({
        score: game.score.score,
        distance: game.distance,
        carId: carIdNow,
      });
    }
    // Fold this run into the lifetime totals, surface anything newly unlocked, and
    // award the per-run credit drip (PROG-1).
    const result = progress.recordRun({
      score: runScore,
      distance: game.distance,
      bestCombo: game.score.peakCombo,
      powerupsCollected: game.powerups.collected,
      biomesSeen: biomesSeenForDistance(game.distance),
    });
    creditsEarned += result.creditsAwarded;
    unlockedNames = result.newlyUnlocked.map((id) => carById(id).displayName);
    // Commit the run to the across-run mission/rank progression (crash included).
    const mission = missions.commitRun({
      nearMisses: game.score.nearMisses,
      powerups: game.powerups.collected,
      shields: game.runStats.shields,
      slowMosDeployed: game.runStats.slowMosDeployed,
      distance: game.distance,
      score: game.score.score,
      reachedMidnight: biomesSeenForDistance(game.distance) >= 2,
    });
    rankUps = mission.rankUps.length;
    // RIVAL GHOST: assemble this run's recording and save it as the mode's new
    // ghost if it out-scored the stored one. Recorded on the seed actually played
    // (game.seed) + the car used, so a future replay reproduces it exactly.
    const ghostScore = isSlalom(game) ? game.slalomScore.score : game.score.score;
    const recording = buildRecording(recBuf, {
      seed: game.seed,
      mode: game.mode,
      carId: carIdNow,
      score: ghostScore,
      distance: game.distance,
      date: Date.now(),
    });
    const becameGhost = ghosts.submit(recording);
    missionLines = [
      // Surface the satisfying ghost moments first (only when a ghost was raced/set).
      ...(ghostBeaten ? ['RIVAL GHOST BEATEN!'] : []),
      ...(becameGhost && ghostRec ? ['NEW RIVAL GHOST SET'] : []),
      ...mission.completedMissions.map((l) => `MISSION COMPLETE: ${l}`),
      ...mission.rankUps.map((n) => `RANK UP: ${n}!`),
      ...mission.unlocked.map((u) => `UNLOCKED: ${u}`),
    ];
    shell.showCrash(runScore, game.distance, bestForCrash, game.score.peakCombo, unlockedNames, missionLines, placement, dailyResult, creditsEarned);
  }
  if (audio.started) {
    // The soundtrack builds with speed and combo, and sinks under water in slow-mo.
    const running = game.phase === Phase.Playing;
    audio.updateMusic(
      !running ? 'idle' : game.powerups.effects.slowMoTimer > 0 ? 'slowMo' : 'run',
      running ? runIntensity(normalizedSpeed(game.vehicle.speed), (game.score.combo - SCORING.baseCombo) / (SCORING.maxCombo - SCORING.baseCombo)) : 0,
    );
    audio.setSpeed(normalizedSpeed(game.vehicle.speed));
    // Biome-aware tone: glide the engine voicing between the current → next biome.
    audio.setBiomeTone(lerp(BIOMES[game.biome.from].audioTone, BIOMES[game.biome.to].audioTone, game.biome.blend));
    if (nearMisses > 0) audio.playNearMiss(JUICE.nearMissPitch[nmTier]); // riser scales with tier
    const moment = pickupMoment(
      collectedKind !== null,
      shieldBlocked,
      boostCount(rampBoosts, collectedKind, raceActive),
    );
    if (moment === 'shieldSave') audio.playShieldSave();
    else if (moment === 'boost') audio.playBoost();
    else if (moment === 'pickup') audio.playPickup();
    if (crashed) audio.playCrash();
    // A non-fatal slalom miss plays the crash sound too (the sting) — `gateMissed`
    // and `crashed` are mutually exclusive (survived vs fatal), so never both.
    if (isSlalom(game) && gateMissed) audio.playCrash();
    // Rank ups play their own longer fanfare over the WIPEOUT.
    const wipeout = wipeoutFanfare(rankUps, unlockedNames.length + missionLines.length);
    if (wipeout === 'rankUp') audio.playRankUp(UI.crashRevealMs / 1000);
    else if (wipeout === 'celebrate') audio.playMilestone(UI.crashRevealMs / 1000);
  }

  // Celebration priority: new best > shield saved > milestone > biome > objective.
  if (newBest) {
    hud.showToast('NEW BEST!', CSS_PALETTE.ahead);
    screenFx.pulsePickup(CSS_PALETTE.ahead);
    if (audio.started) audio.playNewBest();
  } else if (shieldBlocked && !raceActive) {
    hud.showToast(SHIELD_SAVED_TEXT, cssHex(POWERUP_DEFS[PowerupKind.Shield].color));
  } else {
    const toast = milestoneLabel
      ? { text: milestoneLabel, color: PALETTE.magenta, fanfare: true }
      : biomeCelebrate
        ? { text: biomeToastLabel(game.biome.from), color: PALETTE.cyan, fanfare: true }
        : objectiveLabel
          ? { text: objectiveDoneText(objectiveLabel), color: PALETTE.cyan, fanfare: false }
          : null;
    if (toast) {
      hud.showToast(toast.text, cssHex(toast.color));
      const bigMilestone = isBigMilestone(milestoneLabel);
      if (bigMilestone) screenFx.pulsePickup(CSS_PALETTE.magenta);
      if (audio.started) {
        if (bigMilestone) audio.playBigMilestone();
        else if (toast.fanfare) audio.playMilestone();
        else audio.playPickup();
      }
    }
  }
  if (playing && !mpActive && !botActive && !isSlalom(game)) {
    if (!gateCueShown && gateAhead(game.traffic, game.distance)) {
      gateCueShown = true;
      hud.showRoadCue('gate');
    } else {
      const roadCue = roadAheadCue(game.seed, roadCueFrom, game.distance);
      if (roadCue !== null) hud.showRoadCue(roadCue);
    }
  }
  if (playing && !mpActive && !botActive && isSlalom(game)) {
    const courseCue = slalomCue(game.traffic, game.seed, roadCueFrom, game.distance);
    if (courseCue !== null) hud.showRoadCue(courseCue);
  }
  roadCueFrom = game.distance;
  prevPhase = game.phase;

  let share = 1;
  if (game.phase === Phase.Playing) {
    share = mpActive ? mpRace!.stepShare() : botActive ? botRace!.stepShare() : accumulator / TIMESTEP;
  }
  hitWrecks.note(game, scene.lessMotion.matches);
  drawn.draw(game, share);
  menuDrive.apply(drawn, game, realDt, scene.lessMotion.matches);
  hitWrecks.apply(drawn);

  // Visuals advance on real time (only the simulation slows in slow-mo).
  scene.updateCamera(drawn, realDt);
  environment.update(drawn.distance, scene.camera.position.x, scene.camera.position.z, realDt);
  stars.update(scene.camera.position.x, scene.camera.position.z);
  // Anchor roadside scenery to the ROAD centre (not the camera/player lateral) so
  // props never slide onto the road when the player is at an edge. (Bug fix.)
  scenery.update(
    drawn.distance,
    roadCenterAt(game.seed, drawn.distance),
    game.startBiome,
    game.phase === Phase.Menu && !scene.lessMotion.matches ? game.biome.from : undefined,
  );
  worldArch.sync(drawn, game.seed, game.startBiome);
  biomeView.apply(game.biome); // environment palette + stars + traffic tint follow the active biome (self-throttled)
  road.setBands(!scene.lessMotion.matches);
  road.sync(game.seed, drawn.distance);
  vehicle.sync(drawn.vehicle);
  // RIVAL GHOST: place the phantom on the SAME course offset by how far apart the
  // two runs are (ahead = -z, same mapping as traffic). Visible only while playing.
  // It non-interacting: a separate sim state, never read by the live sim.
  if (ghostGame) {
    drawnRival.draw(ghostGame, share);
    ghostRenderer.setVisible(playing);
    ghostRenderer.sync(drawnRival.vehicle, -(drawnRival.distance - drawn.distance));
  }
  // RACE rival: draw the rival car (remote player OR the bot) from its own sim,
  // offset by the distance gap, same z-mapping. Phantom — no collision with the
  // local car. The 2P and vs-Computer paths share the rival renderer + finish line.
  const rivalGame = mpActive ? mpRace?.remoteGame : botActive ? botRace?.rivalGame : null;
  if (rivalGame) {
    drawnRival.draw(rivalGame, share);
    rivalWrecks.note(rivalGame, scene.lessMotion.matches);
    rivalWrecks.update(game.phase === Phase.Paused ? 0 : realDt, drawnRival.distance, drawn.distance);
    rivalRenderer.setVisible(true);
    rivalRenderer.sync(drawnRival.vehicle, -(drawnRival.distance - drawn.distance));
    rivalRenderer.group.position.x += startGridShift(drawn.distance);
    rivalRenderer.setOpacity(rivalOpacity(rivalRenderer.group.position.x - drawn.vehicle.lateral, rivalRenderer.group.position.z));
    // Finish line at the shared finish distance (render-only; the win is decided in sim).
    finishLine.setVisible(true);
    finishLine.sync(MP_RACE.finishDistance, drawn.distance);
  } else if (!mpActive && !botActive) {
    rivalRenderer.setVisible(false);
    finishLine.setVisible(false);
    rivalWrecks.clear();
  }
  // Car light-trail: lengthens with speed. Fed 0 speed when not playing so it
  // fades out on the menu / pause / WIPEOUT screens.
  trail.update(
    drawn.vehicle.lateral,
    playing ? drawn.vehicle.speed : 0,
    playing ? normalizedSpeed(drawn.vehicle.speed) : 0,
    realDt,
  );
  traffic.sync(drawn.traffic, drawn.distance);
  gateLight.sync(drawn.traffic, drawn.distance);
  powerups.sync(drawn.powerups, drawn.distance, drawn.vehicle.lateral, realDt);
  // Speed lines only stream while actually playing — otherwise they keep
  // rushing on the frozen menu / pause / WIPEOUT screens (the cyan edge streak
  // seen on the crash screen). Feeding 0 fades them out.
  speedLines.update(
    scene.camera.position.x,
    scene.camera.position.y,
    scene.camera.position.z,
    playing ? normalizedSpeed(drawn.vehicle.speed) : 0,
    realDt,
  );
  vehicle.setVisible(game.phase !== Phase.Crashed);
  effectRings.sync(drawn, isSlalom(game));
  if (game.phase === Phase.Crashed) shards.update(realDt);
  else shards.clear();
  hitWrecks.update(game.phase === Phase.Paused ? 0 : realDt, game.distance);
  screenFx.update(realDt);
  hud.sync(game, isSlalom(game) ? dailyTarget : leaderboard.bestRun());
  // Bank-collect cue: a slow-mo BANKS silently (no immediate effect), so pulse its
  // HUD count chip as the bank ticks up — fired from the existing collect event.
  // Runs after sync so the chip is shown/updated first. At cap (x3) the chip still
  // flashes and the number stays x3 (the extra charge is spent — see Powerups).
  if (collectedKind === PowerupKind.SlowMo) hud.pulseSlowMoBank();
  trailInfo.active = trail.activeCount();
  trailInfo.cap = trail.capacity();
  debug.update(game, telemetry, hud.comboText(), trailInfo, scenery.activeCount);

  post.render(realDt);
  // First-frame-ready signal for the browser smoke test — set once, AFTER a
  // successful render, so a test never screenshots an undrawn canvas.
  if (!ready) {
    ready = true;
    window.__READY__ = true;
  }
  neonFrame++;
  if (NEON_DEBUG) {
    window.__neonDebug = {
      mode: game.phase, // 'menu' | 'playing' | 'paused' | 'crashed'
      frame: neonFrame,
      seed: game.seed,
      distance: game.distance,
      vehicle: { lateral: game.vehicle.lateral, speed: game.vehicle.speed },
      sharpness: sharpness.scale('race'),
    };
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

window.addEventListener('resize', () => {
  scene.resize(window.innerWidth, window.innerHeight);
  post.setSize(window.innerWidth, window.innerHeight);
});

if (import.meta.env.PROD) registerOffline();
