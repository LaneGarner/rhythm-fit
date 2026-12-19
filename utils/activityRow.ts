import { Activity } from '../shared/activity';

/** An activity built from a server row, with its edit time and tombstone. */
export type RemoteActivity = Activity & {
  updated_at: string;
  deleted_at?: string;
};

// Every public.activities column the app reads. Unknown columns (user_id,
// created_at, and the legacy camelCase "supersetId"/"supersetPosition") are
// ignored.
const ACTIVITY_COLUMNS = [
  'id',
  'date',
  'type',
  'name',
  'completed',
  'notes',
  'sets',
  'recurring',
  'superset_id',
  'superset_position',
  'order',
  'tracking_fields',
  'updated_at',
  'deleted_at',
] as const;

type ActivityRow = Record<(typeof ACTIVITY_COLUMNS)[number], unknown>;

// Postgres timestamptz as JSON (ISO "T") or as text (" " separator), with
// any number of fractional digits and an offset of Z, +HH, +HHMM or +HH:MM.
const TIMESTAMP =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)$/i;

/** Parses a server timestamp to an ISO string, or null if it is invalid. */
export function parseServerTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = TIMESTAMP.exec(value.trim());
  if (!match) return null;
  const [, date, time, fraction = '', zone] = match;
  const millis = fraction.padEnd(3, '0').slice(0, 3);
  let offset = zone.toUpperCase();
  if (offset !== 'Z') {
    const digits = offset.slice(1).replace(':', '').padEnd(4, '0');
    offset = `${offset[0]}${digits.slice(0, 2)}:${digits.slice(2)}`;
  }
  const parsed = Date.parse(`${date}T${time}.${millis}${offset}`);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

/**
 * Maps a raw public.activities row (snake_case, as Supabase Realtime sends
 * it) to the app's Activity shape, the same way the backend's
 * transformActivity does for downloads: empty columns stay null. Returns
 * null for a row without an id or a valid updated_at, and for a row that
 * leaves out a column (Realtime omits unchanged large values from an
 * UPDATE, and applying such a row would wipe the local value).
 */
export function activityFromRow(value: unknown): RemoteActivity | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  if (ACTIVITY_COLUMNS.some(column => !(column in value))) return null;
  const row = value as ActivityRow;
  if (typeof row.id !== 'string' || row.id === '') return null;

  const updatedAt = parseServerTimestamp(row.updated_at);
  if (!updatedAt) return null;
  const deletedAt =
    row.deleted_at === null ? null : parseServerTimestamp(row.deleted_at);
  if (row.deleted_at !== null && !deletedAt) return null;

  // The download path stores the server's nulls as they are, so a row from
  // Realtime and the same row downloaded later look the same.
  const activity = {
    id: row.id,
    date: row.date,
    type: row.type,
    name: row.name,
    completed: row.completed,
    notes: row.notes,
    sets: row.sets,
    recurring: row.recurring,
    updated_at: updatedAt,
    supersetId: row.superset_id,
    supersetPosition: row.superset_position,
    order: row.order,
    trackingFields: row.tracking_fields,
  } as RemoteActivity;
  if (deletedAt) activity.deleted_at = deletedAt;
  return activity;
}
