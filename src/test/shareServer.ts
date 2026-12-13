import { vi } from 'vitest';
import { PUSH_SERVER_URL } from '../lib/pushApi';
import type { ShareRole } from '../domain/types';

type Row = Record<string, unknown>;

interface FakeMember {
  name: string;
  token: string;
  role: ShareRole;
  pushDeviceId?: string;
}

interface FakeRecord {
  seq: number;
  row: Row | null;
  by: string;
  createdBy: string;
}

export interface FakeShare {
  id: string;
  petName: string;
  species: string;
  seq: number;
  members: Map<string, FakeMember>;
  code?: string;
  /** "<table>:<id>" → record */
  records: Map<string, FakeRecord>;
}

export interface ShareCall {
  method: string;
  path: string;
  /** Which route: create, invite, join, info, sync, leave, stop. */
  route: string;
  body?: unknown;
  token?: string;
}

export interface FakeChange {
  table: string;
  id: string;
  row: Row | null;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Stubs fetch with an in-memory share API that behaves like server/src/shareRoutes.js: records with seq, by and createdBy,
 * tombstones, paging, single-use codes, 404 for unknown shares and tokens. `fail.<route> = status` makes a route answer
 * with that status (0: the network fails). `addMember` and `remoteSync` play the other phone.
 */
export function mockShareServer({ pageSize = 2000 }: { pageSize?: number } = {}) {
  const shares = new Map<string, FakeShare>();
  const calls: ShareCall[] = [];
  const notices: { shareId: string; from: string; notices: unknown[]; to: string[] }[] = [];
  const fail: Record<string, number | undefined> = {};
  /** `hooks.beforeSyncAnswer` runs after a sync's changes are stored and before the answer is made (a change on the phone meanwhile). */
  const hooks: { beforeSyncAnswer?: () => Promise<void> } = {};
  let n = 0;
  const newHex = () => (++n).toString(16).padStart(32, '0');
  const newToken = () => `t${(++n).toString().padStart(42, '0')}`;
  const newCode = () => `C${(++n).toString().padStart(7, '0')}`.replace(/[01]/g, 'Z').slice(0, 8);

  function addMember(shareId: string, name: string, role: ShareRole = 'member', pushDeviceId?: string) {
    const share = shares.get(shareId)!;
    const memberId = newHex();
    const token = newToken();
    share.members.set(memberId, { name, token, role, ...(pushDeviceId ? { pushDeviceId } : {}) });
    return { memberId, token };
  }

  function apply(share: FakeShare, memberId: string, changes: FakeChange[]) {
    for (const c of changes) {
      const key = `${c.table}:${c.id}`;
      const old = share.records.get(key);
      if (!old && c.row === null) continue;
      share.seq += 1;
      share.records.set(key, { seq: share.seq, row: clone(c.row), by: memberId, createdBy: old?.createdBy ?? memberId });
    }
  }

  const memberList = (share: FakeShare) => [...share.members].map(([id, m]) => ({ id, name: m.name, role: m.role }));

  function answer(share: FakeShare, since: number) {
    const from = since > share.seq ? 0 : since;
    const newer = [...share.records].filter(([, r]) => r.seq > from).sort((a, b) => a[1].seq - b[1].seq);
    const page = newer.slice(0, pageSize);
    const more = newer.length > page.length;
    return {
      seq: more ? page[page.length - 1]![1].seq : share.seq,
      more,
      members: memberList(share),
      changes: page.map(([key, r]) => {
        const at = key.indexOf(':');
        return { table: key.slice(0, at), id: key.slice(at + 1), row: clone(r.row), by: r.by, createdBy: r.createdBy, seq: r.seq };
      }),
    };
  }

  const json = (status: number, body?: unknown) =>
    body === undefined ? new Response(null, { status }) : new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (!url.startsWith(PUSH_SERVER_URL)) throw new TypeError(`unexpected fetch ${url}`);
    const path = url.slice(PUSH_SERVER_URL.length);
    const method = init.method ?? 'GET';
    const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
    const token = auth?.replace(/^Bearer /, '');
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    const m = /^\/api\/shares\/([0-9a-f]{32})(\/invite|\/sync|\/members\/me)?$/.exec(path);
    const route =
      path === '/api/shares' ? 'create'
        : path === '/api/join' ? 'join'
          : m?.[2] === '/invite' ? 'invite'
            : m?.[2] === '/sync' ? 'sync'
              : m?.[2] === '/members/me' ? 'leave'
                : m && method === 'GET' ? 'info'
                  : m ? 'stop' : 'unknown';
    calls.push({ method, path, route, ...(body ? { body } : {}), ...(token ? { token } : {}) });
    const forced = fail[route];
    if (forced === 0) throw new TypeError('Failed to fetch');
    if (forced) return json(forced, { error: 'forced' });

    if (route === 'create') {
      const id = newHex();
      shares.set(id, { id, petName: String(body!.petName), species: String(body!.species), seq: 0, members: new Map(), records: new Map() });
      const owner = addMember(id, String(body!.name), 'owner', body!.pushDeviceId as string | undefined);
      return json(200, { shareId: id, ...owner });
    }
    if (route === 'join') {
      const code = String(body!.code).replace(/[\s-]/g, '').toUpperCase();
      const share = [...shares.values()].find((s) => s.code === code);
      if (!share) return json(404, { error: 'code not found or expired' });
      share.code = undefined;
      const member = addMember(share.id, String(body!.name), 'member', body!.pushDeviceId as string | undefined);
      const ownerName = [...share.members.values()].find((x) => x.role === 'owner')!.name;
      return json(200, { shareId: share.id, ...member, petName: share.petName, species: share.species, ownerName });
    }
    const share = m ? shares.get(m[1]!) : undefined;
    const memberId = share && [...share.members].find(([, x]) => x.token === token)?.[0];
    if (!share || !memberId) return json(404, { error: 'share not found' });
    const member = share.members.get(memberId)!;
    if (route === 'invite') {
      share.code = newCode();
      return json(200, { code: `${share.code.slice(0, 4)}-${share.code.slice(4)}`, expiresAt: '2026-12-13T18:00:00.000Z' });
    }
    if (route === 'info') return json(200, { shareId: share.id, petName: share.petName, species: share.species, seq: share.seq, members: memberList(share) });
    if (route === 'sync') {
      if ('pushDeviceId' in body!) {
        if (body!.pushDeviceId === null) delete member.pushDeviceId;
        else member.pushDeviceId = String(body!.pushDeviceId);
      }
      apply(share, memberId, body!.changes as FakeChange[]);
      const sent = (body!.notices as unknown[] | undefined) ?? [];
      if (sent.length > 0) {
        const to = [...share.members].filter(([id, x]) => id !== memberId && x.pushDeviceId).map(([, x]) => x.pushDeviceId!);
        notices.push({ shareId: share.id, from: memberId, notices: sent, to });
      }
      await hooks.beforeSyncAnswer?.();
      return json(200, answer(share, Number(body!.since)));
    }
    if (route === 'leave') {
      if (member.role === 'owner') shares.delete(share.id);
      else share.members.delete(memberId);
      return json(204);
    }
    if (route === 'stop') {
      if (member.role !== 'owner') return json(403, { error: 'only the owner' });
      shares.delete(share.id);
      return json(204);
    }
    return json(404, { error: 'not found' });
  });
  vi.stubGlobal('fetch', fetchMock);

  return {
    shares,
    calls,
    notices,
    fail,
    hooks,
    fetchMock,
    /** Calls of one route. */
    routeCalls: (route: string) => calls.filter((c) => c.route === route),
    addMember,
    /** Another phone (a member of the share) syncs these changes. */
    remoteSync: (shareId: string, memberId: string, changes: FakeChange[]) => apply(shares.get(shareId)!, memberId, changes),
    /** The row the server holds for a table and id (null for a tombstone, undefined when unknown). */
    row: (shareId: string, table: string, id: string) => shares.get(shareId)?.records.get(`${table}:${id}`)?.row,
    record: (shareId: string, table: string, id: string) => shares.get(shareId)?.records.get(`${table}:${id}`),
    /** A share made directly on the server, as if another phone had started sharing. */
    createRemoteShare(ownerName: string, petName: string, species = 'Corn Snake') {
      const id = newHex();
      shares.set(id, { id, petName, species, seq: 0, members: new Map(), records: new Map() });
      const owner = addMember(id, ownerName, 'owner');
      return { shareId: id, ...owner };
    },
    /** A fresh invite code for a share ("ABCD-EFGH"). */
    makeCode(shareId: string) {
      const share = shares.get(shareId)!;
      share.code = newCode();
      return `${share.code.slice(0, 4)}-${share.code.slice(4)}`;
    },
  };
}

export type ShareServer = ReturnType<typeof mockShareServer>;
