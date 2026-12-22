import { useRef } from 'react';
import { useStore } from 'zustand';
import { describeStatus } from '../../cspStatus';
import type { StoreProps } from './controls';

function Status({ store }: StoreProps) {
  const status = useStore(store, (s) => s.cspStatus);
  const text = status && describeStatus(status);
  return (
    <div className="pt-4 pb-3">
      <div className="flex items-center gap-2 text-base">
        <span className="csp-dot" data-state={status?.state} />
        <span role="status">{text?.title}</span>
      </div>
      <div className="text-ink-2">{text?.detail}</div>
    </div>
  );
}

export function ConnectionPage({ store }: StoreProps) {
  const { scanAndConnect, reconnect, disconnect, connectUrl } = store.getState();
  const url = useRef<HTMLInputElement>(null);
  return (
    <>
      <Status store={store} />
      <div className="flex gap-2 pb-6">
        <button type="button" className="btn" onClick={scanAndConnect}>
          Scan QR
        </button>
        <button type="button" className="btn" onClick={reconnect}>
          Reconnect
        </button>
        <button type="button" className="btn" onClick={disconnect}>
          Disconnect
        </button>
      </div>
      <label className="block text-base" htmlFor="csp-url">
        Companion Mode address
      </label>
      <div className="text-ink-2">Paste it here if the QR code cannot be scanned.</div>
      <div className="mt-2 flex gap-2">
        <input
          type="text"
          className="field flex-1"
          id="csp-url"
          placeholder="https://companion.clip-studio.com/rc/en?s="
          spellCheck={false}
          autoComplete="off"
          ref={url}
        />
        <button type="button" className="btn" onClick={() => connectUrl(url.current!.value)}>
          Connect
        </button>
      </div>
    </>
  );
}
