/**
 * Client side of the store-and-poll signaling (MP-1 PR1). Thin fetch wrapper around
 * /api/signal: POST your SDP under a match code, poll for the peer's. Carries NO
 * game data — only the one-time WebRTC handshake.
 */

import { NET } from '../utils/constants';
import { ConnectError } from './connectionStatus';

export type SignalRole = 'offer' | 'answer';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const url = (code: string, role: SignalRole) => `/api/signal?code=${encodeURIComponent(code)}&role=${role}`;

/** Store this peer's SDP under the match code. */
export async function postSDP(code: string, role: SignalRole, sdp: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url(code, role), { method: 'POST', body: sdp });
  } catch (e) {
    throw new ConnectError('server', `POST ${role} network error: ${String(e)}`);
  }
  if (!res.ok) throw new ConnectError('server', `POST ${role} → HTTP ${res.status}`);
}

/**
 * Poll for the peer's SDP on HTTP 200. Retry network, body-read, and 5xx failures at the
 * usual interval until the consecutive failure limit or deadline. A 404 resets
 * the streak and means 'expired' for an offer or 'no-join' for an answer past
 * the deadline. Other statuses end the wait immediately. Cancellation takes
 * precedence over any result from an in-flight request.
 */
export async function pollSDP(
  code: string,
  role: SignalRole,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let consecutiveFailures = 0;
  for (;;) {
    if (signal?.aborted) throw new ConnectError('aborted');
    let status: number | undefined;
    let sdp: string | undefined;
    let networkError: string | undefined;
    try {
      const res = await fetch(url(code, role), { signal });
      if (res.status === 200) sdp = await res.text();
      status = res.status;
    } catch (e) {
      networkError = `GET ${role} network error: ${String(e)}`;
    }
    if (signal?.aborted) throw new ConnectError('aborted');
    if (sdp !== undefined) return sdp;

    const pastDeadline = Date.now() > deadline;
    if (status === 404) {
      consecutiveFailures = 0;
      if (pastDeadline) {
        throw new ConnectError(role === 'offer' ? 'expired' : 'no-join', `${role} poll gave up after ${timeoutMs}ms`);
      }
    } else {
      const retryable = status === undefined || status >= 500;
      if (!retryable || pastDeadline || ++consecutiveFailures >= NET.signalFailLimit) {
        throw new ConnectError('server', networkError ?? `GET ${role} → HTTP ${status}`);
      }
    }
    await sleep(NET.signalPollMs);
  }
}
