import type { CspStatus } from './cspBridge';

interface StatusText {
  /** Fits the title bar and says what is going on without the dot. */
  short: string;
  title: string;
  detail: string;
  hint: string;
}

export function describeStatus(status: CspStatus): StatusText {
  switch (status.state) {
    case 'connected':
      return {
        short: 'Connected',
        title: 'Connected',
        detail: `${status.host}, port ${status.port}`,
        hint: 'Connected to Clip Studio Paint. Click for connection settings.',
      };
    case 'scanning':
      return {
        short: 'Scanning…',
        title: 'Scanning…',
        detail: 'Looking for the QR code on your screen.',
        hint: 'Looking for the QR code on your screen.',
      };
    case 'connecting':
      return {
        short: 'Connecting…',
        title: 'Connecting…',
        detail: `${status.host}, port ${status.port}`,
        hint: 'Connecting to Clip Studio Paint.',
      };
    case 'error':
      return {
        short: 'Failed, retry',
        title: 'Could not connect',
        detail: status.message,
        hint: `${status.message} Click to scan the QR code again.`,
      };
    default:
      return {
        short: 'Scan QR',
        title: 'Not connected',
        detail:
          status.message || 'Open Companion Mode in Clip Studio Paint, then scan its QR code.',
        hint: 'Open Companion Mode in Clip Studio Paint, then click to scan its QR code.',
      };
  }
}

/** Connecting twice would drop the attempt that is already running. */
export function isBusy(status: CspStatus): boolean {
  return status.state === 'scanning' || status.state === 'connecting';
}
