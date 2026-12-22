import { describe, expect, it } from 'vitest';
import type { CspStatus } from '../cspBridge';
import { describeStatus, isBusy } from '../cspStatus';

const STATUSES: CspStatus[] = [
  { state: 'disconnected' },
  { state: 'scanning' },
  { state: 'connecting', host: '127.0.0.1', port: 60024 },
  { state: 'connected', host: '127.0.0.1', port: 60024 },
  { state: 'error', message: 'No QR code found.' },
];

describe('connection status', () => {
  it('has a different label, short enough for the title bar, in every state', () => {
    const labels = STATUSES.map((s) => describeStatus(s).short);
    expect(new Set(labels).size).toBe(STATUSES.length);
    for (const label of labels) expect(label.length).toBeLessThanOrEqual(13);
  });

  it('blocks another attempt only while one is running', () => {
    expect(STATUSES.filter(isBusy).map((s) => s.state)).toEqual(['scanning', 'connecting']);
  });
});
