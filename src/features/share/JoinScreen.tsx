import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { listShares } from '../../db/shares';
import type { Pet } from '../../domain/types';
import { Card } from '../../ui/Card';
import { Field } from '../../ui/Field';
import { ExportBackupButton } from '../backup/ExportBackupButton';
import { cancelJoin, completeJoin, findSharedPet, type JoinMode, type PendingJoin } from './joinActions';
import { defaultName, MAX_NAME, shareErrorText } from './shareActions';
import './share.css';

const NEW = 'new';

/** The pets the shared pet may replace: the same pet (joined before) if it is here, else every unarchived pet; never a pet this phone shares now. */
async function replaceCandidates(sharedPetId: string): Promise<Pet[]> {
  const shared = new Set((await listShares()).map((s) => s.petId));
  const same = await db.pets.get(sharedPetId);
  if (same) return shared.has(same.id) ? [] : [same];
  const pets = await db.pets.toArray();
  return pets.filter((p) => !shared.has(p.id) && !p.archivedAt).sort((a, b) => a.name.localeCompare(b.name));
}

/** The same pet if it is here, else a pet with the same name (case-insensitive), else a new pet. */
function preselect(pets: Pet[], found: PendingJoin): string {
  if (pets.some((p) => p.id === found.petId)) return found.petId;
  const name = found.petName.trim().toLowerCase();
  return pets.find((p) => p.name.trim().toLowerCase() === name)?.id ?? NEW;
}

/** Pets → Join a shared pet (Plan 6 spec §2.1). */
export default function JoinScreen() {
  const navigate = useNavigate();
  const suggested = useLiveQuery(() => defaultName(), []);
  const [code, setCode] = useState('');
  const [name, setName] = useState<string>();
  const [pending, setPending] = useState<PendingJoin>();
  const [candidates, setCandidates] = useState<Pet[]>([]);
  const [choice, setChoice] = useState(NEW);
  const [mode, setMode] = useState<JoinMode>('combine');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const pendingRef = useRef<PendingJoin>(undefined);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Leaving the screen after Find pet without joining: leave the share on the server again.
      if (pendingRef.current) void cancelJoin(pendingRef.current);
    };
  }, []);

  if (suggested === undefined) return null;

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      if (mounted.current) setError(shareErrorText(err));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const find = () =>
    run(async () => {
      const found = await findSharedPet(code, name ?? suggested);
      const pets = await replaceCandidates(found.petId);
      if (!mounted.current) {
        void cancelJoin(found);
        return;
      }
      pendingRef.current = found;
      setPending(found);
      setCandidates(pets);
      setChoice(preselect(pets, found));
    });

  const join = () =>
    run(async () => {
      if (!pending) return;
      const petId = await completeJoin(pending, choice === NEW ? undefined : choice, mode);
      pendingRef.current = undefined;
      navigate(`/pets/${petId}`, { replace: true });
    });

  const cancel = () =>
    run(async () => {
      if (pending) await cancelJoin(pending);
      pendingRef.current = undefined;
      navigate('/', { replace: true });
    });

  const alert = error && <div role="alert" className="form-error">{error}</div>;
  const replacing = candidates.find((p) => p.id === choice);
  const samePet = pending && candidates.length === 1 && candidates[0]!.id === pending.petId;

  return (
    <>
      <div className="topbar">
        <Link to="/">‹ Pets</Link>
      </div>
      <h1>Join a shared pet</h1>

      {!pending ? (
        <Card>
          <Field label="Invite code">
            <input
              value={code}
              placeholder="NBK4-H7PQ"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={12}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <Field label="Your name">
            <input value={name ?? suggested} maxLength={MAX_NAME} placeholder="Alex" autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </Field>
          <p className="muted setting-note">The other phone sees this name next to what you log.</p>
          {alert}
          <button type="button" className="btn-primary" disabled={busy} onClick={find}>
            {busy ? 'Looking…' : 'Find pet'}
          </button>
        </Card>
      ) : (
        <>
          <Card>
            <p style={{ marginTop: 0 }}>
              <strong>{pending.petName}</strong>
              {`${pending.species ? ` · ${pending.species}` : ''}, shared by ${pending.ownerName}`}
            </p>
            <p className="muted setting-note">Both phones can see and log everything. Photos stay on each phone.</p>
          </Card>

          {candidates.length > 0 && (
            <>
              <div className="label">Is this one of your pets?</div>
              <Card>
                <div className="choice-list" role="radiogroup" aria-label="Is this one of your pets?">
                  {!samePet && (
                    <label>
                      <input type="radio" name="replace" value={NEW} checked={choice === NEW} onChange={() => setChoice(NEW)} />
                      No, add it as a new pet
                    </label>
                  )}
                  {candidates.map((p) => (
                    <label key={p.id}>
                      <input type="radio" name="replace" value={p.id} checked={choice === p.id} onChange={() => setChoice(p.id)} />
                      {`Yes, it's my ${p.name}`}
                    </label>
                  ))}
                </div>
              </Card>
            </>
          )}

          {replacing && (
            <>
              <div className="label">{`What about ${replacing.name}'s records on this phone?`}</div>
              <Card>
                <div className="choice-list" role="radiogroup" aria-label={`What about ${replacing.name}'s records on this phone?`}>
                  <label>
                    <input type="radio" name="mode" value="combine" checked={mode === 'combine'} onChange={() => setMode('combine')} />
                    {`Combine with ${pending.ownerName}'s`}
                  </label>
                  {mode === 'combine' && (
                    <div role="note" className="choice-note">
                      <p className="muted setting-note">
                        {`Your entries and ${pending.ownerName}'s are kept together. ${pending.ownerName}'s pet details are used (name, feeding schedule, habitat targets). Your photos of the pet and its parents stay. Entries you both logged on the same day are kept once. Genes are kept from yours where ${pending.ownerName} has none.`}
                      </p>
                    </div>
                  )}
                  <label>
                    <input type="radio" name="mode" value="replace" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                    {`Use ${pending.ownerName}'s only`}
                  </label>
                  {mode === 'replace' && (
                    <div role="note" className="choice-note">
                      <p style={{ marginTop: 0 }}>
                        {`Your ${replacing.name}'s records on this phone will be replaced by ${pending.ownerName}'s. Your photos of the pet and its parents stay.`}
                      </p>
                      <p className="muted setting-note">Make a backup first if you want to keep a copy.</p>
                      <ExportBackupButton />
                    </div>
                  )}
                </div>
              </Card>
            </>
          )}

          {alert}
          <button type="button" className="btn-primary" disabled={busy} onClick={join}>
            {busy ? 'Joining…' : 'Join'}
          </button>
          <button type="button" className="btn-ghost" style={{ marginTop: 8 }} disabled={busy} onClick={cancel}>
            Cancel
          </button>
        </>
      )}
    </>
  );
}
