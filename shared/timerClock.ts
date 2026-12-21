interface ClockState {
  seconds: number;
  isRunning: boolean;
  startedAt: number | null;
  mode: 'countUp' | 'countDown' | 'emom';
  targetSeconds: number;
  activityCountdown?: { seconds: number };
  emomIntervalSeconds: number;
  emomTotalRounds: number;
  emomCurrentRound: number;
}

export function projectTimer<T extends ClockState>(timer: T, now: number): T {
  if (!timer.isRunning || timer.startedAt === null) return timer;
  const elapsed = Math.max(0, Math.floor((now - timer.startedAt) / 1000));
  if (timer.mode === 'countUp') {
    return elapsed === timer.seconds ? timer : { ...timer, seconds: elapsed };
  }
  if (timer.mode === 'emom') {
    const interval = Math.max(1, timer.emomIntervalSeconds);
    const advanced = Math.floor(elapsed / interval);
    const round = timer.emomCurrentRound + advanced;
    if (round <= timer.emomTotalRounds) {
      const seconds = interval - (elapsed % interval);
      if (round === timer.emomCurrentRound && seconds === timer.seconds)
        return timer;
      return {
        ...timer,
        seconds,
        emomCurrentRound: round,
        startedAt: timer.startedAt + advanced * interval * 1000,
      };
    }
  } else {
    const seconds = Math.max(
      0,
      (timer.activityCountdown?.seconds ?? timer.targetSeconds) - elapsed
    );
    if (seconds > 0)
      return seconds === timer.seconds ? timer : { ...timer, seconds };
  }
  return {
    ...timer,
    seconds: 0,
    isRunning: false,
    startedAt: null,
    emomCurrentRound: 0,
  };
}
