export interface WatchActivityTimer {
  activityId: string;
  setId: string;
  title: string;
  duration: number;
  elapsed: number;
  isRunning: boolean;
  /** Count-up origin in milliseconds, including elapsed time before a pause. */
  startedAt: number | null;
  revision: string;
  completed?: boolean;
}

export interface WatchActivityTimerSnapshot {
  version: 1;
  /** Monotonic phone snapshot ordering token; omitted only by legacy clients. */
  sentAt?: number;
  timer: WatchActivityTimer | null;
  acknowledgedActionIds: string[];
}

export interface WatchActivityTimerAction {
  version: 1;
  id: string;
  baseRevision: string;
  activityId: string;
  setId: string;
  command: 'start' | 'pause' | 'resume' | 'stop';
  at: number;
  elapsed: number;
}

export function parseWatchTimerAction(
  json: string
): WatchActivityTimerAction | null {
  try {
    const value = JSON.parse(json);
    if (
      value?.version !== 1 ||
      !['id', 'baseRevision', 'activityId', 'setId'].every(
        key =>
          typeof value[key] === 'string' &&
          value[key].length > 0 &&
          value[key].length <= 1024
      ) ||
      !['start', 'pause', 'resume', 'stop'].includes(value.command) ||
      !Number.isFinite(value.at) ||
      value.at < 0 ||
      !Number.isFinite(value.elapsed) ||
      value.elapsed < 0
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

export function watchTimerElapsed(
  timer: WatchActivityTimer,
  now: number
): number {
  return Math.min(
    timer.duration,
    Math.max(
      0,
      Math.floor(
        timer.isRunning && timer.startedAt !== null
          ? (now - timer.startedAt) / 1000
          : timer.elapsed
      )
    )
  );
}
