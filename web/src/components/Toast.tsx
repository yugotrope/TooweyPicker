import { Fragment, useEffect, useState } from 'react';

export interface ToastMessage {
  /** Different for each message, so repeating a text shows and announces it again. */
  id: number;
  text: string;
}

interface ToastProps {
  message: ToastMessage | null;
  ms: number;
  role: 'alert' | 'status';
}

/** Shows each new message for `ms`. Always mounted, or screen readers would miss the first one. */
export function Toast({ message, ms, role }: ToastProps) {
  const [expiredId, setExpiredId] = useState<number | null>(null);
  const id = message?.id;
  useEffect(() => {
    if (id === undefined) return;
    const timer = window.setTimeout(() => setExpiredId(id), ms);
    return () => window.clearTimeout(timer);
  }, [id, ms]);
  const shown = id !== undefined && id !== expiredId;
  return (
    <div className={shown ? 'toast show' : 'toast'} role={role}>
      <Fragment key={id}>{message?.text}</Fragment>
    </div>
  );
}
