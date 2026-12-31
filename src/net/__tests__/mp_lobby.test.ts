// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGameState } from '../../game/GameState';
import { share } from '../../ui/share';
import { NET, UI } from '../../utils/constants';
import { mountMpRaceUI, type MpRaceUIOptions } from '../MpRaceUI';

const HOST_MESSAGE = 'Send this code to your friend. The race starts when they join.';
const EMPTY_CODE_MESSAGE = "Type your friend's code first.";
const UNSUPPORTED_MESSAGE = "This browser can't connect to a friend. Open the game in Chrome or Safari.";

class StubChannel {
  readyState: RTCDataChannelState = 'connecting';
  onopen?: () => void;
  onclose?: () => void;
  send = vi.fn();

  close() {
    this.readyState = 'closed';
  }
}

class StubPeer {
  static instances: StubPeer[] = [];
  readonly channel = new StubChannel();
  readonly iceGatheringState = 'complete';
  connectionState: RTCPeerConnectionState = 'new';
  onconnectionstatechange?: () => void;
  localDescription?: RTCSessionDescriptionInit;

  constructor() {
    StubPeer.instances.push(this);
  }

  createDataChannel() {
    return this.channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: 'test offer' };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'test answer' };
  }

  async setLocalDescription(description: RTCSessionDescriptionInit) {
    this.localDescription = description;
  }

  close() {
    this.connectionState = 'closed';
  }
}

function stubTransport() {
  vi.stubGlobal('RTCPeerConnection', StubPeer);
  const fetchMock = vi.fn<typeof fetch>((_url, init) => {
    if (init?.method === 'POST') return Promise.resolve(new Response(null, { status: 200 }));
    return new Promise<Response>(() => {});
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function mountLobby(opts: Pick<MpRaceUIOptions, 'gameUrl' | 'invitedCode'> = {}) {
  const onExit = vi.fn();
  mountMpRaceUI(document.body, {
    game: createGameState(99),
    localCarId: 'pulse',
    onRacing: vi.fn(),
    onExit,
    ...opts,
  });
  const lobby = document.querySelector('.mp-race-ui')!;
  const button = (label: string) => Array.from(lobby.querySelectorAll('button')).find((b) => b.textContent === label)!;
  const status = lobby.querySelector('[role="status"]')!;
  return {
    lobby,
    status,
    codeLine: status.previousElementSibling!,
    codeInput: lobby.querySelector('input')!,
    host: button('HOST'),
    join: button('JOIN'),
    sendLink: button('SEND LINK'),
    back: button('BACK'),
    onExit,
  };
}

function pressEnter(input: HTMLInputElement) {
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}

beforeEach(() => {
  StubPeer.instances.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  Array.from(document.querySelectorAll<HTMLButtonElement>('.mp-race-ui button'))
    .find((button) => button.textContent === 'BACK')?.click();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('NEONDRIFT-T40 the host reads to send the code to a friend', async () => {
  const fetchMock = stubTransport();
  const { host, codeLine, status } = mountLobby();

  host.click();

  const code = codeLine.textContent!;
  expect(code).toHaveLength(NET.codeLength);
  expect(status.textContent).toBe(HOST_MESSAGE);
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith(`/api/signal?code=${code}&role=answer`, { signal: expect.any(AbortSignal) }));

  const { channel } = StubPeer.instances[0];
  channel.readyState = 'open';
  channel.onopen?.();
  expect(status.textContent).toBe('Friend found. Starting the race…');
});

it('NEONDRIFT-T77 a host keeps the code when a request is lost', async () => {
  const fetchMock = stubTransport()
    .mockResolvedValueOnce(new Response())
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  const { host, codeLine, status, sendLink } = mountLobby({ gameUrl: 'https://neon.example/' });

  host.click();
  const code = codeLine.textContent;
  expect(code).toHaveLength(NET.codeLength);
  const answerUrl = `/api/signal?code=${code}&role=answer`;
  await vi.waitFor(() => {
    expect(fetchMock).toHaveBeenNthCalledWith(3, answerUrl, { signal: expect.any(AbortSignal) });
  }, { timeout: 3 * NET.signalPollMs });

  expect(fetchMock).toHaveBeenNthCalledWith(2, answerUrl, { signal: expect.any(AbortSignal) });
  expect(codeLine.textContent).toBe(code);
  expect(status.textContent).toBe(HOST_MESSAGE);
  expect(host.disabled).toBe(true);
  expect(sendLink.hidden).toBe(false);
});

it('NEONDRIFT-T40 the joiner reads which code is looked for, and Enter joins like JOIN', () => {
  const fetchMock = stubTransport();
  const { codeInput, status, join } = mountLobby();
  codeInput.value = ' pqrsz ';

  pressEnter(codeInput);

  expect(status.textContent).toBe('Looking for PQRSZ…');
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/signal?code=PQRSZ&role=offer', { signal: expect.any(AbortSignal) });
  expect(join.disabled).toBe(true);
  pressEnter(codeInput);
  expect(StubPeer.instances).toHaveLength(1);
});

it('NEONDRIFT-T40 JOIN with no code asks for it, and the line leaves when the player types', () => {
  const fetchMock = stubTransport();
  const { codeInput, status, join } = mountLobby();

  join.click();

  expect(status.textContent).toBe(EMPTY_CODE_MESSAGE);
  expect(document.activeElement).toBe(codeInput);
  pressEnter(codeInput);
  expect(status.textContent).toBe(EMPTY_CODE_MESSAGE);
  expect(StubPeer.instances).toHaveLength(0);
  expect(fetchMock).not.toHaveBeenCalled();

  codeInput.value = 'P';
  codeInput.dispatchEvent(new Event('input', { bubbles: true }));
  expect(status.textContent).toBe('');
});

it('NEONDRIFT-T40 a failed host clears the dead code, says why and can host again', async () => {
  const fetchMock = stubTransport();
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
  const { host, join, codeLine, status } = mountLobby();

  host.click();
  expect(codeLine.textContent).toHaveLength(NET.codeLength);
  await vi.waitFor(() => {
    expect(status.textContent).toBe('Multiplayer server unavailable — try again in a moment.');
  });
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('HTTP 503'));
  expect(codeLine.textContent).toBe('');
  expect(host.disabled).toBe(false);
  expect(join.disabled).toBe(false);

  host.click();
  expect(codeLine.textContent).toHaveLength(NET.codeLength);
  expect(status.textContent).toBe(HOST_MESSAGE);
  expect(StubPeer.instances).toHaveLength(2);
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
});

it('NEONDRIFT-T40 an attempt that was given up cannot change the message of the new one', async () => {
  const fetchMock = stubTransport();
  let finishOldPoll!: (response: Response) => void;
  const oldPoll = new Promise<Response>((resolve) => { finishOldPoll = resolve; });
  fetchMock.mockResolvedValueOnce(new Response()).mockReturnValueOnce(oldPoll);
  const { host, join, codeLine, status } = mountLobby();
  host.click();
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

  const firstPeer = StubPeer.instances[0];
  firstPeer.connectionState = 'failed';
  firstPeer.onconnectionstatechange?.();
  expect(status.textContent).toContain('same Wi-Fi');
  expect(codeLine.textContent).toBe('');
  host.click();
  expect(firstPeer.connectionState).toBe('closed');
  const newCode = codeLine.textContent;
  expect(newCode).toHaveLength(NET.codeLength);

  firstPeer.channel.onclose?.();
  finishOldPoll(new Response(null, { status: 503 }));
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));

  expect(console.error).toHaveBeenCalledOnce();
  expect(codeLine.textContent).toBe(newCode);
  expect(status.textContent).toBe(HOST_MESSAGE);
  expect(host.disabled).toBe(true);
  expect(join.disabled).toBe(true);
});

it('NEONDRIFT-T40 a browser that cannot connect says so and keeps its buttons', () => {
  const { host, join, back, codeInput, codeLine, status, onExit } = mountLobby();

  host.click();

  expect(status.textContent).toBe(UNSUPPORTED_MESSAGE);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('RTCPeerConnection'));
  expect(codeLine.textContent).toBe('');
  expect(host.disabled).toBe(false);
  expect(join.disabled).toBe(false);
  codeInput.value = 'PQRSZ';
  join.click();
  expect(console.error).toHaveBeenCalledTimes(2);
  expect(status.textContent).toBe(UNSUPPORTED_MESSAGE);
  back.click();
  expect(onExit).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T40 BACK leaves the lobby once', async () => {
  const fetchMock = stubTransport();
  const { host, back, status, onExit } = mountLobby();
  host.click();
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  StubPeer.instances[0].channel.onclose?.();
  expect(status.textContent).toBe('The connection closed. Host a new code to try again.');
  host.click();
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));

  back.click();
  back.click();

  expect(document.querySelector('.mp-race-ui, .mp-race-strip')).toBeNull();
  expect(StubPeer.instances[1].connectionState).toBe('closed');
  expect(onExit).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T71 the host sends a link that holds the code', () => {
  stubTransport();
  const nativeShare = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { share: nativeShare });
  const { host, sendLink, codeLine } = mountLobby({ gameUrl: 'https://neon.example/' });

  expect(sendLink.hidden).toBe(true);
  host.click();
  expect(sendLink.hidden).toBe(false);
  expect(codeLine.textContent).toHaveLength(NET.codeLength);

  sendLink.click();
  expect(nativeShare).toHaveBeenCalledExactlyOnceWith({
    title: 'Race me in Neon Drift',
    url: `https://neon.example/?race=${codeLine.textContent}`,
  });
});

it('NEONDRIFT-T71 without a share sheet the link is copied and the lobby says so', async () => {
  stubTransport();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  vi.useFakeTimers();
  try {
    const menu = document.body.appendChild(document.createElement('div'));
    share({ title: 'Neon Drift', url: 'https://neon.example/' }, menu);
    await Promise.resolve();
    const toast = menu.querySelector('.ui-toast--visible');
    expect(toast?.textContent).toBe('Link copied');

    const { lobby, host, sendLink, codeLine } = mountLobby({ gameUrl: 'https://neon.example/' });
    host.click();
    sendLink.click();
    await Promise.resolve();

    expect(writeText).toHaveBeenLastCalledWith(`https://neon.example/?race=${codeLine.textContent}`);
    expect(lobby.querySelector('.ui-toast--visible')).toBe(toast);
    expect(toast?.textContent).toBe('Link copied');
    vi.advanceTimersByTime(UI.toastDurationMs);
    expect(lobby.querySelector('.ui-toast--visible')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('NEONDRIFT-T71 a failed host takes the link button away', async () => {
  const fetchMock = stubTransport();
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
  const { host, sendLink, codeLine } = mountLobby({ gameUrl: 'https://neon.example/' });

  host.click();
  expect(sendLink.hidden).toBe(false);
  await vi.waitFor(() => expect(sendLink.hidden).toBe(true));
  expect(codeLine.textContent).toBe('');
});

it('NEONDRIFT-T71 an invited friend has the code filled in and joins with one press', () => {
  const fetchMock = stubTransport();
  const { codeInput, join, status } = mountLobby({ invitedCode: 'PQRSZ' });

  expect(codeInput.value).toBe('PQRSZ');
  expect(status.textContent).toBe('Your friend is waiting. Press JOIN to race.');
  expect(fetchMock).not.toHaveBeenCalled();

  join.click();
  expect(status.textContent).toBe('Looking for PQRSZ…');
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/signal?code=PQRSZ&role=offer', { signal: expect.any(AbortSignal) });
});
