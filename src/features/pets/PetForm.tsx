import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { archivePet, createPet, deletePet, getPet, parentPhotoIds, updatePet } from '../../db/pets';
import { deletePhoto, savePhoto } from '../../db/photos';
import { listFoodItems } from '../../db/foodItems';
import { ValidationError } from '../../db/ids';
import { MAX_FEEDING_INTERVAL_DAYS } from '../../domain/feeding';
import { photoFromFile } from '../../lib/image';
import { usePhotoUrl } from '../../ui/usePhotoUrl';
import { speciesEmoji } from '../../ui/PetAvatar';
import { EMPTY_FORM, toForm, toInput, type FormState } from './petFormModel';
import { activeShareFor, removeShareLocal, stoppedShareFor } from '../../db/shares';
import { stopOrLeave } from '../share/syncEngine';
import { Field } from '../../ui/Field';
import GeneSheet from '../genetics/GeneSheet';
import { GeneticsRow, ParentFields } from './ParentFields';
import './profile.css';

type PhotoKey = 'photoId' | 'sirePhotoId' | 'damPhotoId';
type GeneTarget = 'pet' | 'sire' | 'dam';

const GENE_KEY = { pet: 'genes', sire: 'sireGenes', dam: 'damGenes' } as const;

/** A photo row that could not be deleted is only wasted space: it must not fail a save or a Cancel. */
const discardPhotos = (ids: string[]) => ids.forEach((id) => void deletePhoto(id).catch(() => {}));

export default function PetForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const foods = useLiveQuery(() => listFoodItems(), []);
  const [form, setForm] = useState<FormState | null>(id ? null : EMPTY_FORM);
  const [geneTarget, setGeneTarget] = useState<GeneTarget | null>(null);
  /** The photo rows this form answers for: the pet's when it opened, and every one saved while it is open. */
  const photos = useRef({ original: [] as string[], picked: [] as string[], saving: false, saved: false, closed: false });
  const [error, setError] = useState<string>();
  const [failures, setFailures] = useState(0);
  const [saving, setSaving] = useState(false);
  const photoUrl = usePhotoUrl(form?.photoId, 'full');
  const alertRef = useRef<HTMLDivElement>(null);

  // The alert sits near the top of a long form but Save is at the bottom: bring it into view.
  // `failures` makes a repeated, identical error scroll and focus again.
  useEffect(() => {
    if (!error) return;
    const el = alertRef.current;
    el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); // missing in jsdom
    el?.focus({ preventScroll: true });
  }, [error, failures]);

  useEffect(() => {
    if (!id) return;
    getPet(id).then((pet) => {
      if (!pet) return navigate('/', { replace: true });
      photos.current.original = [pet.photoId, ...parentPhotoIds(pet)].filter((p): p is string => !!p);
      setForm(toForm(pet));
    });
  }, [id, navigate]);

  // Leaving without saving (Cancel, Back, a tab, Archive): the picked photos were never used.
  useEffect(() => {
    const p = photos.current;
    p.closed = false;
    return () => {
      p.closed = true;
      if (!p.saving && !p.saved) discardPhotos(p.picked);
    };
  }, []);

  if (!form) return null;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => f && { ...f, [key]: value });
  const text = (key: keyof FormState) => ({
    value: form[key] as string,
    onChange: (e: { target: { value: string } }) => set(key, e.target.value as never),
  });

  async function onPhoto(key: PhotoKey, file: File | undefined) {
    if (!file) return;
    try {
      const photoId = await savePhoto(await photoFromFile(file));
      const p = photos.current;
      // Read after the form was saved or left: nothing will use it.
      if (p.saved || (p.closed && !p.saving)) return discardPhotos([photoId]);
      p.picked.push(photoId);
      set(key, photoId);
      setError(undefined);
    } catch {
      setError("Couldn't read that photo.");
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setError(undefined);
    setSaving(true);
    const p = photos.current;
    p.saving = true;
    try {
      const input = toInput(form);
      let petId = id;
      if (id) await updatePet(id, input);
      else petId = (await createPet(input)).id;
      // Only now that the pet no longer points at them.
      p.saved = true;
      const used = new Set([input.photoId, input.sire?.photoId, input.dam?.photoId]);
      discardPhotos([...p.original, ...p.picked].filter((photoId) => !used.has(photoId)));
      navigate(`/pets/${petId}`, { replace: true });
    } catch (err) {
      p.saving = false;
      if (p.closed) discardPhotos(p.picked);
      setError(err instanceof ValidationError ? err.message : 'Could not save. Please try again.');
      setFailures((n) => n + 1);
      setSaving(false);
    }
  }

  async function onArchive() {
    if (!id) return;
    if (!window.confirm(`Archive ${form!.name}? Archived pets are hidden from My Reptiles (their history is kept).`)) return;
    await archivePet(id);
    navigate('/', { replace: true });
  }

  async function onDelete() {
    if (!id) return;
    const name = form!.name;
    const share = await activeShareFor(id);
    const question = !share
      ? `Delete ${name} and all of its records? This can't be undone.`
      : share.role === 'owner'
        ? `Delete ${name} and all of its records from this phone? This also stops sharing ${name}; the other phones keep their copies. This can't be undone.`
        : `Delete ${name} and all of its records from this phone? You leave the shared pet; the other phones keep ${name}. This can't be undone.`;
    if (!window.confirm(question)) return;
    if (share) {
      // Leave first (spec §2.4): deleting here must never send deletes to the other phones.
      try {
        await stopOrLeave(share);
      } catch {
        setError('Connect to the internet to delete a shared pet.');
        setFailures((n) => n + 1);
        return;
      }
    }
    const stopped = await stoppedShareFor(id);
    if (stopped) await removeShareLocal(stopped.id);
    await deletePet(id);
    navigate('/', { replace: true });
  }

  const petName = form.name.trim();
  const geneSheet = {
    pet: { title: petName ? `${petName}'s genetics` : 'Genetics', owner: petName || 'this pet' },
    sire: { title: "Sire's genetics", owner: 'the sire' },
    dam: { title: "Dam's genetics", owner: 'the dam' },
  }[geneTarget ?? 'pet'];
  const parentFields = (side: 'sire' | 'dam') => (
    <ParentFields
      side={side}
      species={form.species}
      name={form[`${side}Name`]}
      morph={form[`${side}Morph`]}
      genes={form[`${side}Genes`]}
      photoId={form[`${side}PhotoId`]}
      onName={(value) => set(`${side}Name`, value)}
      onMorph={(value) => set(`${side}Morph`, value)}
      onPhoto={(file) => onPhoto(`${side}PhotoId`, file)}
      onRemovePhoto={() => set(`${side}PhotoId`, undefined)}
      onEditGenes={() => setGeneTarget(side)}
    />
  );

  // The gene sheet is outside the form, so nothing in it can submit the pet.
  return (
    <>
      <form onSubmit={onSubmit} noValidate>
        <div className="topbar">
          <button type="button" onClick={() => navigate(-1)}>Cancel</button>
          <b>{id ? `Edit ${form.name || 'pet'}` : 'Add reptile'}</b>
          <button type="submit" disabled={saving}>Save</button>
        </div>

        <label className="photo-pick" style={{ display: 'block', textAlign: 'center', margin: '12px 0' }}>
          <div className="pet-avatar" style={{ width: 96, height: 96, fontSize: 52, borderRadius: 28, margin: '0 auto' }}>
            {photoUrl ? <img src={photoUrl} alt="" /> : speciesEmoji(form.species)}
          </div>
          <span style={{ color: 'var(--moss)', fontWeight: 700 }}>{form.photoId ? 'Change photo' : 'Add photo'}</span>
          <input type="file" accept="image/*" aria-label="Choose photo" hidden onChange={(e) => onPhoto('photoId', e.target.files?.[0])} />
        </label>

        {error && <div role="alert" tabIndex={-1} ref={alertRef} className="form-error">{error}</div>}

        <div className="label">Basics</div>
        <Field label="Name"><input {...text('name')} autoComplete="off" /></Field>
        <Field label="Species"><input {...text('species')} placeholder="Corn Snake" /></Field>
        <Field label="Morph / breed"><input {...text('morph')} placeholder="Amel" /></Field>
        <div className="field stack" role="group" aria-label="Genetics">
          <GeneticsRow genes={form.genes} label="Genes" onEdit={() => setGeneTarget('pet')} />
        </div>
        <Field label="Sex">
          <select value={form.sex} onChange={(e) => set('sex', e.target.value as FormState['sex'])}>
            <option value="unknown">Unknown</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
          </select>
        </Field>
        <Field label="Date of birth"><input type="date" {...text('birthDate')} /></Field>
        <Field label="Birth date is approximate">
          <input type="checkbox" className="switch" checked={form.birthDateApprox} onChange={(e) => set('birthDateApprox', e.target.checked)} />
        </Field>
        <label className="field stack">
          <span>Description</span>
          <textarea rows={3} {...text('description')} />
        </label>

        <div className="label">Feeding</div>
        <Field label="Feed every (days)">
          <input type="number" inputMode="numeric" min={1} max={MAX_FEEDING_INTERVAL_DAYS} {...text('feedingIntervalDays')} />
        </Field>
        <Field label="Usual food">
          <select value={form.usualFoodItem} onChange={(e) => set('usualFoodItem', e.target.value)}>
            <option value="">None</option>
            {foods?.map((f) => <option key={f.id} value={f.name}>{f.name}</option>)}
          </select>
        </Field>
        <Field label="Usual quantity"><input type="number" inputMode="numeric" min={1} {...text('usualQuantity')} /></Field>
        <Field label="Usual feeding time"><input type="time" {...text('usualFeedTime')} /></Field>

        <div className="label">Parents</div>
        {parentFields('sire')}
        {parentFields('dam')}

        <div className="label">Where it came from</div>
        <Field label="Origin">
          <select value={form.origin} onChange={(e) => set('origin', e.target.value as FormState['origin'])}>
            <option value="unknown">Unknown</option>
            <option value="captive_bred">Captive bred</option>
            <option value="wild_caught">Wild caught</option>
          </select>
        </Field>
        <Field label="Bought from"><input {...text('acquiredFrom')} /></Field>
        <Field label="Date bought"><input type="date" {...text('acquiredDate')} /></Field>
        <Field label="Price paid ($)"><input type="number" inputMode="decimal" min={0} {...text('pricePaid')} /></Field>

        <button type="submit" className="btn-primary" disabled={saving} style={{ marginTop: 16 }}>Save pet</button>

        {id && (
          <div style={{ marginTop: 24, display: 'grid', gap: 8 }}>
            <button type="button" className="btn-ghost" onClick={onArchive}>Archive pet</button>
            <button type="button" className="btn-ghost btn-danger" onClick={onDelete}>Delete pet</button>
          </div>
        )}
      </form>
      <GeneSheet
        open={geneTarget !== null}
        {...geneSheet}
        genes={form[GENE_KEY[geneTarget ?? 'pet']]}
        species={form.species}
        onSave={(genes) => set(GENE_KEY[geneTarget ?? 'pet'], genes)}
        onClose={() => setGeneTarget(null)}
      />
    </>
  );
}
