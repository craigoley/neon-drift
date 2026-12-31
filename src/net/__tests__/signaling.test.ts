/**
 * Signaling polls retry transient failures and distinguish server errors, a missing
 * offer, an unanswered code, and cancellation. Fetch is mocked, and fake timers
 * drive retries and lobby deadlines.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NET } from '../../utils/constants';
import { pollSDP, postSDP } from '../signaling';
import { ConnectError, type ConnectReason } from '../connectionStatus';

function stubFetch(impl: () => Response | Promise<Response>) {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const resp = (status: number, body = '') =>
  new Response(body, { status });

async function reasonOf(p: Promise<unknown>): Promise<ConnectReason | 'NO-THROW'> {
  try {
    await p;
    return 'NO-THROW';
  } catch (e) {
    return e instanceof ConnectError ? e.reason : ('NO-THROW' as const);
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('pollSDP — stage-tagged outcomes', () => {
  it('returns the SDP body on 200', async () => {
    stubFetch(() => resp(200, 'SDP-DATA'));
    await expect(pollSDP('UVPBE', 'offer', undefined, 1000)).resolves.toBe('SDP-DATA');
  });

  it('joiner waiting on a GONE offer (404 → deadline) → "expired", not "no-join"', async () => {
    stubFetch(() => resp(404));
    expect(await reasonOf(pollSDP('UVPBE', 'offer', undefined, 0))).toBe('expired');
  });

  it('host waiting on an absent answer (404 → deadline) → "no-join"', async () => {
    stubFetch(() => resp(404));
    expect(await reasonOf(pollSDP('UVPBE', 'answer', undefined, 0))).toBe('no-join');
  });

  it('a non-404 status (e.g. 503 Redis down) → "server"', async () => {
    vi.useFakeTimers();
    stubFetch(() => resp(503));
    const result = pollSDP('UVPBE', 'offer', undefined, 5000);
    await Promise.all([
      expect(result).rejects.toMatchObject({ reason: 'server', detail: 'GET offer → HTTP 503' }),
      vi.runAllTimersAsync(),
    ]);
  });

  it('a network error → "server"', async () => {
    vi.useFakeTimers();
    const fetchMock = stubFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const result = pollSDP('UVPBE', 'answer', undefined, NET.signalPollMs / 2);
    await Promise.all([
      expect(result).rejects.toMatchObject({ reason: 'server', detail: 'GET answer network error: TypeError: Failed to fetch' }),
      vi.runAllTimersAsync(),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('an aborted signal → "aborted"', async () => {
    stubFetch(() => resp(404));
    const ac = new AbortController();
    ac.abort();
    expect(await reasonOf(pollSDP('UVPBE', 'offer', ac.signal, 5000))).toBe('aborted');
  });

  it('NEONDRIFT-T77 a poll outlives lost requests and finds the friend', async () => {
    vi.useFakeTimers();
    const brokenAnswer = new Response(new ReadableStream({
      start(controller) {
        controller.error(new TypeError('Connection lost while reading SDP'));
      },
    }));
    const fetchMock = stubFetch(() => resp(200, 'SDP-DATA'))
      .mockImplementationOnce(() => { throw new TypeError('Failed to fetch'); })
      .mockResolvedValueOnce(resp(503))
      .mockResolvedValueOnce(brokenAnswer);

    const result = pollSDP('UVPBE', 'answer', undefined, NET.hostWaitMs);
    await Promise.all([
      expect(result).resolves.toBe('SDP-DATA'),
      (async () => {
        await vi.advanceTimersByTimeAsync(3 * NET.signalPollMs - 1);
        expect(fetchMock).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(1);
        expect(fetchMock).toHaveBeenCalledTimes(4);
      })(),
    ]);
  });

  it('NEONDRIFT-T77 a server that stays away ends the wait', async () => {
    vi.useFakeTimers();
    const fetchMock = stubFetch(() => resp(503));
    const first = reasonOf(pollSDP('UVPBE', 'answer', undefined, NET.hostWaitMs));
    await vi.runAllTimersAsync();
    expect(await first).toBe('server');
    expect(fetchMock).toHaveBeenCalledTimes(NET.signalFailLimit);

    // Break the streak on the request that would otherwise end the wait.
    fetchMock.mockClear().mockImplementation(() =>
      resp(fetchMock.mock.calls.length === NET.signalFailLimit ? 404 : 503));
    const second = reasonOf(pollSDP('UVPBE', 'answer', undefined, NET.hostWaitMs));
    await vi.runAllTimersAsync();
    expect(await second).toBe('server');
    expect(fetchMock).toHaveBeenCalledTimes(2 * NET.signalFailLimit);
  });

  it('NEONDRIFT-T77 a refused code ends the wait at once', async () => {
    vi.useFakeTimers();
    const fetchMock = stubFetch(() => resp(400));
    const startedAt = Date.now();
    const result = reasonOf(pollSDP('UVPBE', 'offer', undefined, NET.joinFindMs));
    await vi.runAllTimersAsync();
    expect(await result).toBe('server');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(Date.now()).toBe(startedAt);
  });

  it('NEONDRIFT-T77 a poll that was given up asks nothing more', async () => {
    vi.useFakeTimers();
    let rejectRequest!: (error: Error) => void;
    const request = new Promise<Response>((_resolve, reject) => { rejectRequest = reject; });
    const fetchMock = stubFetch(() => request);
    const controller = new AbortController();
    const result = reasonOf(pollSDP('UVPBE', 'answer', controller.signal, NET.hostWaitMs));
    expect(fetchMock).toHaveBeenCalledOnce();

    controller.abort();
    rejectRequest(new TypeError('Failed to fetch'));
    await vi.runAllTimersAsync();
    expect(await result).toBe('aborted');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/signal?code=UVPBE&role=answer', { signal: controller.signal });
  });

  it('NEONDRIFT-T77 a search for a code that is gone still ends as expired', async () => {
    vi.useFakeTimers();
    stubFetch(() => resp(404));
    const startedAt = Date.now();
    const result = reasonOf(pollSDP('UVPBE', 'offer', undefined, NET.joinFindMs));
    await vi.runAllTimersAsync();
    expect(await result).toBe('expired');
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(NET.joinFindMs);
  });

  it('NEONDRIFT-T77 a host whom nobody joins still ends without a friend', async () => {
    vi.useFakeTimers();
    stubFetch(() => resp(404));
    const startedAt = Date.now();
    const result = reasonOf(pollSDP('UVPBE', 'answer', undefined, NET.hostWaitMs));
    await vi.runAllTimersAsync();
    expect(await result).toBe('no-join');
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(NET.hostWaitMs);
  });

  it('NEONDRIFT-T77 a server that is down for good still ends as a server problem', async () => {
    vi.useFakeTimers();
    stubFetch(() => resp(503));
    const host = reasonOf(pollSDP('UVPBE', 'answer', undefined, NET.hostWaitMs));
    const join = reasonOf(pollSDP('UVPBE', 'offer', undefined, NET.joinFindMs));
    await vi.runAllTimersAsync();
    expect(await host).toBe('server');
    expect(await join).toBe('server');
  });
});

describe('postSDP — stage-tagged outcomes', () => {
  it('resolves on 200', async () => {
    stubFetch(() => resp(200));
    await expect(postSDP('UVPBE', 'answer', 'SDP')).resolves.toBeUndefined();
  });

  it('a non-OK POST → "server"', async () => {
    stubFetch(() => resp(503));
    expect(await reasonOf(postSDP('UVPBE', 'answer', 'SDP'))).toBe('server');
  });
});
