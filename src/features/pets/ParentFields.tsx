import type { Gene } from '../../domain/types';
import { Field } from '../../ui/Field';
import { PetAvatar } from '../../ui/PetAvatar';
import { GeneChips } from '../genetics/GeneChips';

/** The pet form's "Genetics" row: the genes and the button that opens the gene sheet. */
export function GeneticsRow({ genes, label, onEdit }: { genes?: Gene[]; label: string; onEdit: () => void }) {
  const any = !!genes?.length;
  return (
    <div className="genetics-row">
      <div className="row">
        <span className="grow">Genetics</span>
        <button type="button" className="text-btn" onClick={onEdit}>{any ? 'Edit genes' : '+ Add gene'}</button>
      </div>
      {any && <GeneChips genes={genes} label={label} />}
    </div>
  );
}

const SIDES = {
  sire: { heading: '♂ Sire (dad)', word: 'Sire' },
  dam: { heading: '♀ Dam (mom)', word: 'Dam' },
};

interface Props {
  side: 'sire' | 'dam';
  species: string;
  name: string;
  morph: string;
  genes?: Gene[];
  photoId?: string;
  onName: (value: string) => void;
  onMorph: (value: string) => void;
  onPhoto: (file: File | undefined) => void;
  onRemovePhoto: () => void;
  onEditGenes: () => void;
}

/** One parent's card in the pet form. */
export function ParentFields(props: Props) {
  const { side, species, name, morph, genes, photoId } = props;
  const { heading, word } = SIDES[side];
  return (
    <div className="card parent-card" role="group" aria-label={heading}>
      <b>{heading}</b>
      <div className="row">
        <PetAvatar photoId={photoId} species={species} size={64} />
        <div className="grow parent-photo-actions">
          <label className="btn">
            {photoId ? 'Change photo' : 'Add photo'}
            <input
              type="file"
              accept="image/*"
              aria-label={`Choose ${side} photo`}
              hidden
              onChange={(e) => {
                props.onPhoto(e.target.files?.[0]);
                // Or picking the same file again, after "Remove photo", would not be noticed.
                e.target.value = '';
              }}
            />
          </label>
          {photoId && <button type="button" className="text-btn btn-danger" onClick={props.onRemovePhoto}>Remove photo</button>}
        </div>
      </div>
      <Field label={`${word} name`}><input value={name} onChange={(e) => props.onName(e.target.value)} /></Field>
      <Field label={`${word} morph`}><input value={morph} onChange={(e) => props.onMorph(e.target.value)} /></Field>
      <GeneticsRow genes={genes} label={`${word} genes`} onEdit={props.onEditGenes} />
    </div>
  );
}
