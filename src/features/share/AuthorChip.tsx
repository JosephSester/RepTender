import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { activeShareFor } from '../../db/shares';
import type { SharedTable } from '../../domain/shareRows';
import './share.css';

/** Looks up who logged a row of a shared pet; undefined for this phone's own rows and for pets that aren't shared. */
export type CreatorLookup = (table: SharedTable, id: string) => string | undefined;

/**
 * The names of the other phones' members, by row (Plan 6 spec §2.2). Reads the share's sync bases, which remember who
 * first wrote each row; a member who left keeps their name (Share.names).
 */
export function useCreatorNames(petId: string | undefined): CreatorLookup {
  const names = useLiveQuery(async () => {
    if (!petId) return undefined;
    const share = await activeShareFor(petId);
    if (!share) return undefined;
    const byRow = new Map<string, string>();
    const prefix = share.id.length + 1;
    await db.syncBase.where('shareId').equals(share.id).each((base) => {
      if (!base.createdBy || base.createdBy === share.memberId) return;
      const name = share.names[base.createdBy] ?? share.members.find((m) => m.id === base.createdBy)?.name;
      if (name) byRow.set(base.key.slice(prefix), name);
    });
    return byRow;
  }, [petId]);
  return (table, id) => names?.get(`${table}|${id}`);
}

/** "Alex" next to an entry another phone logged. Renders nothing for this phone's own entries. */
export function AuthorChip({ name }: { name: string | undefined }) {
  if (!name) return null;
  return <span className="chip author-chip" title={`Logged by ${name}`}>{name}</span>;
}
