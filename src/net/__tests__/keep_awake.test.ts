// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGameState } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { MP_RACE, RACE_START } from '../../utils/constants';
import { MpRace } from '../MpRace';
import { mountMpRaceUI } from '../MpRaceUI';
import type { PeerEvents } from '../PeerConnection';

type Transport = { events: PeerEvents; send: (message: unknown) => void };
const transports: Transport[] = [];
const cleanups: (() => void)[] = [];
const code = 'TEST';
const hostMessage = 'Send this code to your friend. The race starts when they join.';
const tickMs = 1000 / 64;
const startTicks = Math.ceil(RACE_START.countFrom * RACE_START.stepMs / tickMs) + 12;
let visibility: DocumentVisibilityState;

vi.mock('../PeerConnection', () => ({
  PeerConnection: class {
    readonly events: PeerEvents;
    constructor(events: PeerEvents) {
      this.events = events;
      transports.push(this);
    }
    async host() { this.events.onCode?.(code); }
    async join() {}
    send: Transport['send'] = () => {};
    close() { this.events.onState?.('closed'); }
  },
}));

function mountLobby() {
  const root = document.createElement('div');
  document.body.append(root);
  const game = createGameState();
  const onRacing = vi.fn<(race: MpRace) => void>();
  const onResult = vi.fn();
  cleanups.push(mountMpRaceUI(root, { game, localCarId: 'pulse', onRacing, onResult, onExit: vi.fn() }));
  return {
    game,
    onRacing,
    onResult,
    button: (label: string) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent === label)!,
    input: root.querySelector('input')!,
    status: root.querySelector('[role="status"]')!,
  };
}

function screenLock() {
  const lock = {
    released: false,
    release: vi.fn(async () => { lock.released = true; }),
  };
  return lock;
}

function installWakeLock() {
  const locks: ReturnType<typeof screenLock>[] = [];
  const request = vi.fn(async () => {
    const lock = screenLock();
    locks.push(lock);
    return lock;
  });
  vi.stubGlobal('navigator', { wakeLock: { request } });
  return { request, locks };
}

function showPage(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

function startRace() {
  const host = mountLobby();
  host.button('HOST').click();
  const join = new MpRace(false, 'nova', {}, RACE_START.countFrom);
  cleanups.push(() => join.close());
  join.bindLocalGame(createGameState());
  const [hostPeer, joinPeer] = transports.slice(-2);
  let queued: (() => void)[] = [];
  hostPeer.send = (message) => queued.push(() => joinPeer.events.onMessage?.(message));
  joinPeer.send = (message) => queued.push(() => hostPeer.events.onMessage?.(message));
  const deliver = () => {
    const batch = queued;
    queued = [];
    for (const receive of batch) receive();
  };
  joinPeer.events.onState?.('connected');
  hostPeer.events.onState?.('connected');
  deliver(); // hello
  deliver(); // ready

  const race = host.onRacing.mock.calls[0][0];
  const hostIntent = createIntent();
  const joinIntent = createIntent();
  let now = 0;
  const advance = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      deliver();
      now += tickMs;
      race.tick(hostIntent, now);
      join.tick(joinIntent, now);
    }
  };
  return {
    ...host,
    advance,
    finish() {
      host.game.distance = join.remoteGame!.distance = MP_RACE.finishDistance;
      advance(12);
    },
    friendAsksRematch: () => join.askRematch(),
    friendLeaves: () => hostPeer.events.onState?.('closed'),
  };
}

beforeEach(() => {
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});

afterEach(() => {
  for (const close of cleanups.splice(0)) close();
  transports.length = 0;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('NEONDRIFT-T79 HOST and JOIN keep the screen on until the wait ends', async () => {
  const { request, locks } = installWakeLock();
  const host = mountLobby();
  expect(request).not.toHaveBeenCalled();
  host.button('HOST').click();
  await Promise.resolve();
  expect(request).toHaveBeenCalledExactlyOnceWith('screen');
  expect(locks[0].release).not.toHaveBeenCalled();
  host.button('BACK').click();
  expect(locks[0].release).toHaveBeenCalledOnce();

  const join = mountLobby();
  join.input.value = code;
  join.button('JOIN').click();
  await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenLastCalledWith('screen');
  expect(join.status.textContent).toBe(`Looking for ${code}…`);
  expect(locks[1].release).not.toHaveBeenCalled();
  transports.at(-1)!.events.onState?.('failed', 'Could not reach your friend.');
  expect(locks[1].release).toHaveBeenCalledOnce();
  expect(join.status.textContent).toBe('Could not reach your friend.');

  join.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(3);
  join.button('BACK').click();
  expect(locks[2].release).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T79 the screen stays on through the race and may go dark at the result', async () => {
  const { request, locks } = installWakeLock();
  const host = startRace();
  await Promise.resolve();
  expect(host.onRacing).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledExactlyOnceWith('screen');
  expect(locks[0].release).not.toHaveBeenCalled();
  host.advance(startTicks);
  expect(host.game.distance).toBeGreaterThan(0);
  expect(locks[0].release).not.toHaveBeenCalled();

  host.finish();
  expect(host.onResult).toHaveBeenCalledOnce();
  expect(locks[0].release).toHaveBeenCalledOnce();
  showPage('hidden');
  showPage('visible');
  expect(request).toHaveBeenCalledTimes(1);

  host.button('REMATCH').click();
  await Promise.resolve();
  host.advance(startTicks);
  expect(host.onRacing).toHaveBeenCalledOnce();
  expect(locks[1].release).not.toHaveBeenCalled();

  host.friendAsksRematch();
  host.advance(startTicks);
  expect(host.onRacing).toHaveBeenCalledTimes(2);
  expect(host.game.distance).toBeGreaterThan(0);
  expect(host.game.distance).toBeLessThan(MP_RACE.finishDistance);
  expect(request).toHaveBeenCalledTimes(2);
  expect(locks[1].release).not.toHaveBeenCalled();

  host.finish();
  expect(host.onResult).toHaveBeenCalledTimes(2);
  expect(locks[1].release).toHaveBeenCalledOnce();
  host.button('REMATCH').click();
  await Promise.resolve();
  host.friendLeaves();
  expect(locks[2].release).toHaveBeenCalledOnce();
  expect(host.button('REMATCH').hidden).toBe(true);
  host.button('MENU').click();

  const anotherHost = startRace();
  await Promise.resolve();
  anotherHost.advance(startTicks);
  anotherHost.finish();
  anotherHost.button('REMATCH').click();
  await Promise.resolve();
  expect(locks[4].release).not.toHaveBeenCalled();
  anotherHost.button('MENU').click();
  expect(locks[4].release).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T79 a player who comes back from another app keeps the screen on again', async () => {
  const { request, locks } = installWakeLock();
  const host = mountLobby();
  host.button('HOST').click();
  await Promise.resolve();

  showPage('hidden');
  locks[0].released = true; // The browser revoked the first lock while hidden.
  expect(request).toHaveBeenCalledTimes(1);
  showPage('visible');
  showPage('visible'); // A pending request still counts as one acquisition.
  await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenLastCalledWith('screen');
  expect(locks[1].release).not.toHaveBeenCalled();

  host.button('BACK').click();
  expect(locks[1].release).toHaveBeenCalledOnce();
  showPage('hidden');
  showPage('visible');
  expect(request).toHaveBeenCalledTimes(2);
});

it('NEONDRIFT-T79 a lock that comes too late is given back at once', async () => {
  const { request } = installWakeLock();
  const lock = screenLock();
  let grant!: (lock: ReturnType<typeof screenLock>) => void;
  request.mockReturnValueOnce(new Promise((resolve) => { grant = resolve; }));
  const host = mountLobby();
  host.button('HOST').click();
  expect(request).toHaveBeenCalledExactlyOnceWith('screen');
  host.button('BACK').click();
  expect(lock.release).not.toHaveBeenCalled();

  grant(lock);
  await Promise.resolve();
  expect(lock.release).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T79 a browser without the lock hosts as before', async () => {
  const error = vi.spyOn(console, 'error');
  const warn = vi.spyOn(console, 'warn');
  vi.stubGlobal('navigator', {});
  const unsupported = mountLobby();
  unsupported.button('HOST').click();
  expect(unsupported.status.previousElementSibling?.textContent).toBe(code);
  expect(unsupported.status.textContent).toBe(hostMessage);
  unsupported.button('BACK').click();

  const { request } = installWakeLock();
  request.mockRejectedValueOnce(new DOMException('Battery saver', 'NotAllowedError'));
  const refused = mountLobby();
  refused.button('HOST').click();
  await Promise.resolve();
  expect(request).toHaveBeenCalledExactlyOnceWith('screen');
  expect(refused.status.previousElementSibling?.textContent).toBe(code);
  expect(refused.status.textContent).toBe(hostMessage);
  expect(error).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
});
