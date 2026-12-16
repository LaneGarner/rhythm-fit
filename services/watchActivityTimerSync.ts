import type { WatchActivityTimer } from '../shared/watchActivityTimer';
import {
  parseWatchTimerAction,
  watchTimerElapsed,
} from '../shared/watchActivityTimer';

export interface TimerObservation {
  timer: Omit<WatchActivityTimer, 'revision'> | null;
  /** Includes the saved set, so phone edits invalidate offline actions. */
  setFingerprint: string;
  controlFingerprint: string;
  expired: boolean;
  hasPhoneTimer: boolean;
}
export interface TimerSyncState {
  timer: WatchActivityTimer | null;
  setFingerprint: string;
  controlFingerprint: string;
  acknowledgedActionIds: string[];
  sentAt?: number;
}
export class ActivityTimerSync {
  state: TimerSyncState;
  private restoring = true;
  constructor(
    saved: TimerSyncState | null,
    private revision: () => string,
    private apply: (timer: WatchActivityTimer, stop: boolean) => void
  ) {
    this.state = saved ?? {
      timer: null,
      setFingerprint: '',
      controlFingerprint: '',
      acknowledgedActionIds: [],
    };
  }
  observe(observed: TimerObservation) {
    const previous = this.state.timer;
    const sameSet =
      previous &&
      observed.timer &&
      previous.activityId === observed.timer.activityId &&
      previous.setId === observed.timer.setId &&
      this.state.setFingerprint === observed.setFingerprint;
    if (
      this.restoring &&
      sameSet &&
      !observed.hasPhoneTimer &&
      !previous.completed
    ) {
      this.apply(previous, false);
      this.state.controlFingerprint = observed.controlFingerprint;
      this.restoring = false;
      return true;
    }
    this.restoring = false;
    const unchanged =
      sameSet &&
      (this.state.controlFingerprint === observed.controlFingerprint ||
        observed.expired);
    this.state = {
      ...this.state,
      timer: observed.timer
        ? {
            ...observed.timer,
            revision: unchanged ? previous!.revision : this.revision(),
          }
        : null,
      setFingerprint: observed.setFingerprint,
      controlFingerprint: observed.controlFingerprint,
    };
    return false;
  }
  accept(json: string, now: number): boolean {
    const action = parseWatchTimerAction(json);
    if (!action) return false;
    if (this.state.acknowledgedActionIds.includes(action.id)) return false;
    this.state.acknowledgedActionIds = [
      ...this.state.acknowledgedActionIds,
      action.id,
    ].slice(-256);
    const timer = this.state.timer;
    if (
      !timer ||
      timer.completed ||
      action.baseRevision !== timer.revision ||
      action.activityId !== timer.activityId ||
      action.setId !== timer.setId ||
      action.at > now + 5000
    )
      return false;
    const elapsed =
      action.command === 'start'
        ? 0
        : Math.min(timer.duration, Math.floor(action.elapsed));
    const running = action.command === 'start' || action.command === 'resume';
    const next: WatchActivityTimer = {
      ...timer,
      elapsed,
      isRunning: running,
      startedAt: running ? action.at - elapsed * 1000 : null,
      revision: action.id,
      completed: action.command === 'stop',
    };
    this.state.timer = next;
    this.apply(next, action.command === 'stop');
    return true;
  }
  snapshot(now: number) {
    const timer = this.state.timer;
    this.state.sentAt = Math.max(now, (this.state.sentAt ?? 0) + 1);
    return {
      version: 1 as const,
      sentAt: this.state.sentAt,
      timer: timer
        ? { ...timer, elapsed: watchTimerElapsed(timer, now) }
        : null,
      acknowledgedActionIds: this.state.acknowledgedActionIds,
    };
  }
}
