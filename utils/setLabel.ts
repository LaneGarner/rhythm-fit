export interface SetProgressUnit {
  number: number;
  completed: boolean;
}

export function getSetProgressLabel(units: readonly SetProgressUnit[]): string {
  const total = units.length;
  if (total === 0) return 'Sets · 0';

  const current = units.find(unit => !unit.completed);
  if (current) return `Set ${current.number} of ${total}`;

  return `All ${total} ${total === 1 ? 'set' : 'sets'} done`;
}
