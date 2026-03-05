// Minimum observation windows by channel type (in milliseconds)
const MINIMUM_WINDOWS: Record<string, number> = {
  cold_email: 72 * 60 * 60 * 1000, // 72 hours
  landing_page_paid: 7 * 24 * 60 * 60 * 1000, // 7 days
  organic_content: 14 * 24 * 60 * 60 * 1000, // 14 days
  outbound_dms: 5 * 24 * 60 * 60 * 1000, // 5 days
  default: 3 * 24 * 60 * 60 * 1000, // 3 days default
};

export function getMinimumWindow(channelType: string): number {
  return MINIMUM_WINDOWS[channelType] ?? MINIMUM_WINDOWS.default;
}

export function isObservationWindowMet(
  channelType: string,
  executionCompletedAt: Date,
  now: Date = new Date(),
): boolean {
  const minimumMs = getMinimumWindow(channelType);
  const elapsed = now.getTime() - executionCompletedAt.getTime();
  return elapsed >= minimumMs;
}

export function getWindowStatus(
  channelType: string,
  executionCompletedAt: Date,
  now: Date = new Date(),
): { met: boolean; elapsedMs: number; requiredMs: number; remainingMs: number } {
  const requiredMs = getMinimumWindow(channelType);
  const elapsedMs = now.getTime() - executionCompletedAt.getTime();
  return {
    met: elapsedMs >= requiredMs,
    elapsedMs,
    requiredMs,
    remainingMs: Math.max(0, requiredMs - elapsedMs),
  };
}
