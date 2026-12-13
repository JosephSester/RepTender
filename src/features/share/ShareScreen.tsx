import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { format, isValid, parseISO } from 'date-fns';
import { activeShareFor } from '../../db/shares';
import type { Invite } from '../../lib/shareApi';
import { Card } from '../../ui/Card';
import { Field } from '../../ui/Field';
import { PetNotFound, useRoutePet } from '../pets/subScreen';
import { defaultName, inviteText, MAX_NAME, newInvite, shareErrorText, startSharing } from './shareActions';
import { stopOrLeave, syncShare } from './syncEngine';
import './share.css';

/** Pet profile → Share (Plan 6 spec §2.1): start sharing, invite codes, who cares for the pet, stop or leave. */
export default function ShareScreen() {
  const pet = useRoutePet();
  const navigate = useNavigate();
  const petId = pet?.id;
  const share = useLiveQuery(async () => (petId ? ((await activeShareFor(petId)) ?? null) : undefined), [petId]);
  const suggested = useLiveQuery(() => defaultName(), []);
  const [name, setName] = useState<string>();
  const [invite, setInvite] = useState<Invite>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  const inFlight = useRef(false); // double-tap guard (state updates land a render later)
  const mounted = useRef(true);
  const shareId = share?.id;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Opening the screen fetches the latest members (someone may just have joined).
  useEffect(() => {
    if (shareId) void syncShare(shareId);
  }, [shareId]);

  if (pet === null) return <PetNotFound />; // before the loading check: with no pet the live queries stay undefined
  if (pet === undefined || share === undefined || suggested === undefined) return null;

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    setNote(undefined);
    try {
      await action();
    } catch (err) {
      if (mounted.current) setError(shareErrorText(err));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const start = () =>
    run(async () => {
      const made = await startSharing(pet.id, name ?? suggested);
      if (mounted.current) setInvite(made);
    });

  const makeCode = () =>
    run(async () => {
      if (!share) return;
      const made = await newInvite(share.id);
      if (mounted.current) setInvite(made);
    });

  const copy = (text: string, done: string) =>
    run(async () => {
      try {
        await navigator.clipboard.writeText(text);
        if (mounted.current) setNote(done);
      } catch {
        if (mounted.current) setError(`Couldn't copy. The code is ${invite?.code ?? ''}.`);
      }
    });

  const send = async () => {
    if (!invite) return;
    const text = inviteText(pet.name, invite.code);
    if (typeof navigator.share !== 'function') {
      await copy(text, 'Invite copied. Paste it into a message.');
      return;
    }
    try {
      await navigator.share({ text }); // first thing in the tap: iOS only opens the share sheet then
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return; // closed the share sheet
      await copy(text, 'Invite copied. Paste it into a message.');
    }
  };

  const end = () => {
    if (!share) return;
    const question =
      share.role === 'owner'
        ? `Stop sharing ${pet.name}? The other phones keep their own copy as a normal pet.`
        : `Leave ${pet.name}? This phone keeps its copy as a normal pet.`;
    if (!window.confirm(question)) return;
    void run(async () => {
      await stopOrLeave(share);
      navigate(`/pets/${pet.id}`, { replace: true });
    });
  };

  const expires = invite && isValid(parseISO(invite.expiresAt)) ? format(parseISO(invite.expiresAt), "EEE 'at' h:mm a") : '';
  const alert = error && <div role="alert" className="form-error">{error}</div>;

  return (
    <>
      <div className="topbar">
        <Link to={`/pets/${pet.id}`}>{`‹ ${pet.name}`}</Link>
      </div>
      <h1>{`Share ${pet.name}`}</h1>

      {!share ? (
        <Card>
          <p style={{ marginTop: 0 }}>
            {`Share ${pet.name} with another phone. Both phones can see and log everything for ${pet.name}. Photos stay on each phone.`}
          </p>
          <Field label="Your name">
            <input value={name ?? suggested} maxLength={MAX_NAME} placeholder="Dad" autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </Field>
          <p className="muted setting-note">The other phone sees this name next to what you log.</p>
          {alert}
          <button type="button" className="btn-primary" disabled={busy} onClick={start}>
            {busy ? 'Starting…' : 'Start sharing'}
          </button>
        </Card>
      ) : (
        <>
          <div className="label">Invite code</div>
          <Card>
            {invite ? (
              <>
                <div className="share-code" aria-label="Invite code">{invite.code}</div>
                <p className="muted setting-note">{`Works once, for one phone, until ${expires}.`}</p>
                <div className="data-actions">
                  <button type="button" className="btn-primary" disabled={busy} onClick={send}>Send invite</button>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => copy(invite.code, 'Code copied.')}>Copy code</button>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={makeCode}>New code</button>
                </div>
              </>
            ) : (
              <>
                <p className="muted" style={{ marginTop: 0 }}>Make a code for the other phone. It works once, for 24 hours.</p>
                <button type="button" className="btn-primary" disabled={busy} onClick={makeCode}>Make an invite code</button>
              </>
            )}
            {alert}
            {note && <p role="status" className="muted setting-note">{note}</p>}
          </Card>

          <div className="label">{`Caring for ${pet.name}`}</div>
          <Card>
            <ul className="member-list" aria-label="Members">
              {share.members.map((m) => (
                <li key={m.id}>{`${m.id === share.memberId ? 'You' : m.name}${m.role === 'owner' ? ' · started sharing' : ''}`}</li>
              ))}
            </ul>
            {share.error && <p role="status" className="muted setting-note">{`Couldn't sync: ${share.error} It tries again every minute.`}</p>}
          </Card>

          <button type="button" className="btn-ghost btn-danger" style={{ marginTop: 12 }} disabled={busy} onClick={end}>
            {share.role === 'owner' ? 'Stop sharing' : 'Leave'}
          </button>
        </>
      )}
    </>
  );
}
