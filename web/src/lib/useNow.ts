import { useEffect, useState } from "react";

/** The current time in milliseconds, refreshed every `everyMs` (10 seconds by default) so durations move on their own. */
export function useNow(everyMs = 10_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}
