import type { ShareMember } from '../domain/types';
import { PUSH_SERVER_URL } from './pushApi';

/** A failed call to the share API. `message` can be shown as is; `status` is the HTTP status (none when offline). */
export class ShareApiError extends Error {
  status?: number;
  /** The server's own `error` text from the answer's JSON body, when it sent one (not meant to be shown). */
  serverError?: string;
  constructor(message: string, status?: number, serverError?: string) {
    super(message);
    this.name = 'ShareApiError';
    this.status = status;
    this.serverError = serverError;
  }
}

/** What the server answers with (404) for an unknown share or a token it doesn't know: the share is stopped or this phone left it. */
export const SHARE_NOT_FOUND = 'share not found';

/** True only for the server's own "share not found" 404: any other 404 (a proxy, an older server) is an ordinary failure. */
export const isShareGone = (err: unknown): boolean => err instanceof ShareApiError && err.status === 404 && err.serverError === SHARE_NOT_FOUND;

/** Longer than the push calls: a sync can carry up to 2 MB on a weak connection. */
export const SHARE_CALL_TIMEOUT_MS = 30_000;

export interface Created {
  shareId: string;
  memberId: string;
  token: string;
}

export interface Joined extends Created {
  petName: string;
  species: string;
  ownerName: string;
}

export interface Invite {
  /** "NBK4-H7PQ" */
  code: string;
  expiresAt: string;
}

export interface ShareInfo {
  shareId: string;
  petName: string;
  species: string;
  seq: number;
  members: ShareMember[];
}

/** A change this phone sends: a row in its shared form, or null for a deleted row. */
export interface OutgoingChange {
  table: string;
  id: string;
  row: Record<string, unknown> | null;
}

/** A record as the server holds it: `by` changed it last, `createdBy` logged it first. */
export interface RemoteRecord extends OutgoingChange {
  by: string;
  createdBy: string;
  seq: number;
}

export interface Notice {
  title: string;
  body: string;
}

export interface SyncRequest {
  since: number;
  changes: OutgoingChange[];
  notices?: Notice[];
  /** This phone's push device while notifications are on, null when off. */
  pushDeviceId?: string | null;
}

export interface SyncAnswer {
  seq: number;
  changes: RemoteRecord[];
  more: boolean;
  members: ShareMember[];
}

const HEX32 = /^[0-9a-f]{32}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';

const isMember = (v: unknown): v is ShareMember =>
  isObject(v) && isText(v.id) && isText(v.name) && (v.role === 'owner' || v.role === 'member');
const isCreated = (v: unknown): v is Created =>
  isObject(v) && isText(v.shareId) && HEX32.test(v.shareId) && isText(v.memberId) && HEX32.test(v.memberId) && isText(v.token) && TOKEN.test(v.token);
const isJoined = (v: unknown): v is Joined => isCreated(v) && isText((v as Joined).petName) && isText((v as Joined).species) && isText((v as Joined).ownerName);
const isInvite = (v: unknown): v is Invite => isObject(v) && isText(v.code) && isText(v.expiresAt);
const isInfo = (v: unknown): v is ShareInfo =>
  isObject(v) && isText(v.shareId) && isText(v.petName) && isText(v.species) && Number.isSafeInteger(v.seq) && Array.isArray(v.members) && v.members.every(isMember);
const isRecord = (v: unknown): v is RemoteRecord =>
  isObject(v) && isText(v.table) && isText(v.id) && (v.row === null || isObject(v.row)) && isText(v.by) && isText(v.createdBy) && Number.isSafeInteger(v.seq);
const isAnswer = (v: unknown): v is SyncAnswer =>
  isObject(v) && Number.isSafeInteger(v.seq) && typeof v.more === 'boolean' && Array.isArray(v.changes) && v.changes.every(isRecord) &&
  Array.isArray(v.members) && v.members.every(isMember);

async function call(path: string, init: RequestInit & { token?: string; json?: unknown } = {}): Promise<unknown> {
  const { token, json, ...rest } = init;
  const headers: Record<string, string> = {};
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SHARE_CALL_TIMEOUT_MS);
  const unreachable = () => new ShareApiError("Couldn't reach the RepTender server. Check the internet connection and try again.");
  try {
    let res: Response;
    try {
      res = await fetch(`${PUSH_SERVER_URL}${path}`, {
        ...rest,
        headers,
        ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
        cache: 'no-store',
        signal: abort.signal,
      });
    } catch {
      throw unreachable();
    }
    // The timer keeps running while the body is read: a body that never finishes must not hang the call.
    const timedOut = new Promise<never>((_, reject) => abort.signal.addEventListener('abort', () => reject(unreachable())));
    const readBody = async (): Promise<unknown> => Promise.race([res.json().catch(() => undefined), timedOut]);
    if (!res.ok) {
      const body = await readBody().catch(() => undefined);
      const serverError = isObject(body) && isText(body.error) ? body.error : undefined;
      throw new ShareApiError(`The RepTender server answered with an error (${res.status}). Please try again later.`, res.status, serverError);
    }
    if (res.status === 204) return undefined;
    return await readBody();
  } finally {
    clearTimeout(timer);
  }
}

function checked<T>(value: unknown, guard: (v: unknown) => v is T): T {
  if (!guard(value)) throw new ShareApiError("The RepTender server sent an answer this app doesn't understand.");
  return value;
}

export async function createShare(input: { name: string; petName: string; species: string; pushDeviceId?: string }): Promise<Created> {
  return checked(await call('/api/shares', { method: 'POST', json: input }), isCreated);
}

export async function createInvite(shareId: string, token: string): Promise<Invite> {
  return checked(await call(`/api/shares/${shareId}/invite`, { method: 'POST', token }), isInvite);
}

export async function joinShare(input: { code: string; name: string; pushDeviceId?: string }): Promise<Joined> {
  return checked(await call('/api/join', { method: 'POST', json: input }), isJoined);
}

export async function getShareInfo(shareId: string, token: string): Promise<ShareInfo> {
  return checked(await call(`/api/shares/${shareId}`, { token }), isInfo);
}

export async function syncShareApi(shareId: string, token: string, body: SyncRequest): Promise<SyncAnswer> {
  return checked(await call(`/api/shares/${shareId}/sync`, { method: 'POST', token, json: body }), isAnswer);
}

/** This phone leaves (for the owner: stops sharing for everyone). */
export async function leaveShare(shareId: string, token: string): Promise<void> {
  await call(`/api/shares/${shareId}/members/me`, { method: 'DELETE', token });
}

/** The owner stops sharing for everyone. */
export async function stopShare(shareId: string, token: string): Promise<void> {
  await call(`/api/shares/${shareId}`, { method: 'DELETE', token });
}
