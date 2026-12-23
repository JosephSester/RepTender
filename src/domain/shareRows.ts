import type { Feeding, HabitatReading, Measurement, Note, Poop, Regurgitation, Shed, VetVisit } from './types';
import { formatHumidity, formatLength, formatTemp, formatWeight, type Units } from './units';
import { poopKindLabel } from './poop';
import { shedQualityLabel } from './sheds';

/** The tables whose rows of a shared pet are kept equal on every member phone (Plan 6 spec §2.2). */
export const SHARED_TABLES = [
  'pets', 'feedings', 'regurgitations', 'sheds', 'poops', 'measurements', 'habitatReadings', 'notes', 'vetVisits',
  'careTasks', 'careCompletions',
] as const;

export type SharedTable = (typeof SHARED_TABLES)[number];

export const isSharedTable = (v: unknown): v is SharedTable => typeof v === 'string' && (SHARED_TABLES as readonly string[]).includes(v);

/** Log entries: a new one from another phone sends a notification (spec §2.1). Pets and care tasks don't. */
export const ENTRY_TABLES: readonly SharedTable[] = [
  'feedings', 'regurgitations', 'poops', 'sheds', 'measurements', 'habitatReadings', 'notes', 'vetVisits', 'careCompletions',
];

/** Record ids the server accepts. A row with any other id (from an odd old backup) is never shared. */
export const isShareableId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);

/** The server's limit for one row's JSON. A bigger row stays on this phone. */
export const MAX_ROW_BYTES = 16 * 1024;

/** Limits of a notification the server passes on. */
export const MAX_NOTICE_TITLE = 80;
export const MAX_NOTICE_BODY = 160;

export type Row = Record<string, unknown>;

/** "<table>|<id>": one shared row (the sync base key adds the share id in front). */
export const rowKey = (table: SharedTable, id: string): string => `${table}|${id}`;

const isObject = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (!isObject(v)) return v;
  const out: Row = {};
  for (const key of Object.keys(v).sort()) if (v[key] !== undefined) out[key] = sortKeys(v[key]);
  return out;
}

/** JSON with object keys sorted at every level and undefined fields left out, so equal rows always give equal text. */
export const canonicalJson = (v: unknown): string => JSON.stringify(sortKeys(v));

/** The UTF-8 size of a text. */
export const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** The row as the other phones see it: without this phone's photos (parents' too) and its links to its other pets (spec §2.2). */
export function sharedForm(table: SharedTable, row: Row): Row {
  if (table === 'vetVisits') {
    const { photoIds: _photos, ...rest } = row;
    return rest;
  }
  if (table !== 'pets') return row;
  const { photoId: _photo, ...rest } = row;
  for (const parent of ['sire', 'dam'] as const) {
    const ref = rest[parent];
    if (!isObject(ref)) continue;
    const { petId: _link, photoId: _parentPhoto, ...kept } = ref;
    if (Object.values(kept).some((v) => v !== undefined && v !== null)) rest[parent] = kept;
    else delete rest[parent];
  }
  return rest;
}

/** sharedForm as canonical JSON: what the sync compares and stores as the base. */
export const sharedJson = (table: SharedTable, row: Row): string => canonicalJson(sharedForm(table, row));

/**
 * A row from another phone with this phone's own local-only fields put back (spec §2.2 "Receiving merges"). Photo
 * fields in the remote row are ignored: they would point at the other phone's photos.
 */
export function withLocalFields(table: SharedTable, remote: Row, local: Row | undefined): Row {
  if (table === 'vetVisits') return { ...remote, photoIds: Array.isArray(local?.photoIds) ? local.photoIds : [] };
  if (table !== 'pets') return remote;
  const out: Row = { ...remote };
  delete out.photoId;
  if (typeof local?.photoId === 'string') out.photoId = local.photoId;
  for (const parent of ['sire', 'dam'] as const) {
    const ref = isObject(remote[parent]) ? { ...remote[parent] } : undefined;
    if (ref) {
      delete ref.petId;
      delete ref.photoId;
    }
    const localRef = local?.[parent];
    const mine: Row = {};
    for (const key of ['petId', 'photoId']) if (isObject(localRef) && typeof localRef[key] === 'string') mine[key] = localRef[key];
    if (ref || Object.keys(mine).length > 0) out[parent] = { ...ref, ...mine };
    else delete out[parent];
  }
  return keepLocalGenes(out, local);
}

/**
 * A received pet row without a `genes` key comes from an app version that doesn't know genes (it drops them), so it
 * never removes this phone's. An emptied list arrives as [] and does. The same for each parent's genes.
 */
export function keepLocalGenes(remote: Row, local: Row | undefined): Row {
  if (!local) return remote;
  const out: Row = { ...remote };
  if (out.genes == null && Array.isArray(local.genes)) out.genes = local.genes;
  for (const parent of ['sire', 'dam'] as const) {
    const ref = isObject(out[parent]) ? out[parent] : undefined;
    const mine = isObject(local[parent]) ? local[parent].genes : undefined;
    if (ref?.genes == null && Array.isArray(mine)) out[parent] = { ...ref, genes: mine };
  }
  return out;
}

/** Cuts a text to `max` UTF-16 units (the server's measure) with "…", never splitting an emoji. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = text.slice(0, max - 1);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut}…`;
}

export interface ShareNotice {
  title: string;
  body: string;
}

export interface NoticeContext {
  /** This phone's name in the share, e.g. "Alex". */
  who: string;
  petName: string;
  /** This phone's display units. */
  units: Units;
  /** A care task's name, for "Alex did Spot clean for Noodle". */
  taskName: (taskId: string) => string | undefined;
}

const notice = (title: string, body = ''): ShareNotice => ({ title: clip(title, MAX_NOTICE_TITLE), body: clip(body, MAX_NOTICE_BODY) });

/** The notification for one new log entry, e.g. "Alex fed Noodle" / "1 Pinky mouse · Ate it". Undefined for pets and care tasks. */
export function entryNotice(table: SharedTable, row: Row, ctx: NoticeContext): ShareNotice | undefined {
  const { who, petName: pet, units } = ctx;
  switch (table) {
    case 'feedings': {
      const f = row as unknown as Feeding;
      const food = `${f.quantity} ${f.foodItem}`;
      return f.outcome === 'refused' ? notice(`${who} offered ${pet} food`, `${food} · Refused`) : notice(`${who} fed ${pet}`, `${food} · Ate it`);
    }
    case 'regurgitations':
      return notice(`${who} logged a regurgitation for ${pet}`, (row as unknown as Regurgitation).notes ?? '');
    case 'poops':
      return notice(`${who} logged a poop for ${pet}`, poopKindLabel((row as unknown as Poop).kind));
    case 'sheds':
      return notice(`${who} logged a shed for ${pet}`, shedQualityLabel((row as unknown as Shed).quality));
    case 'measurements': {
      const m = row as unknown as Measurement;
      const parts = [m.weightG !== undefined && formatWeight(m.weightG, units.weight), m.lengthMm !== undefined && formatLength(m.lengthMm, units.length)];
      return notice(m.weightG !== undefined ? `${who} weighed ${pet}` : `${who} measured ${pet}`, parts.filter(Boolean).join(' · '));
    }
    case 'habitatReadings': {
      const r = row as unknown as HabitatReading;
      const parts = [
        r.warmC !== undefined && `Warm ${formatTemp(r.warmC, units.temp)}`,
        r.coolC !== undefined && `Cool ${formatTemp(r.coolC, units.temp)}`,
        r.humidityPct !== undefined && formatHumidity(r.humidityPct),
      ];
      return notice(`${who} logged a habitat reading for ${pet}`, parts.filter(Boolean).join(' · '));
    }
    case 'notes':
      return notice(`${who} added a note for ${pet}`, (row as unknown as Note).text);
    case 'vetVisits': {
      const v = row as unknown as VetVisit;
      return notice(`${who} logged a vet visit for ${pet}`, v.reason ?? v.clinic ?? '');
    }
    case 'careCompletions': {
      const name = ctx.taskName(String(row.taskId));
      return notice(name ? `${who} did ${name} for ${pet}` : `${who} ticked off a care task for ${pet}`);
    }
    default:
      return undefined;
  }
}

/** The notifications for one sync's new entries: one each, or one summary when there are more than 3 (spec §2.1). */
export function buildNotices(entries: { table: SharedTable; row: Row }[], ctx: NoticeContext): ShareNotice[] {
  const list = entries.map((e) => entryNotice(e.table, e.row, ctx)).filter((n): n is ShareNotice => n !== undefined);
  if (list.length > 3) return [notice(`${ctx.who} logged ${list.length} things for ${ctx.petName}`)];
  return list;
}
