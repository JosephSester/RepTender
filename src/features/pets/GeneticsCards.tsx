import { useState } from 'react';
import { updatePet } from '../../db/pets';
import type { ParentRef, Pet } from '../../domain/types';
import { Card } from '../../ui/Card';
import { PetAvatar } from '../../ui/PetAvatar';
import GeneSheet from '../genetics/GeneSheet';
import { GeneChips, GeneLegend } from '../genetics/GeneChips';

export function GeneticsCard({ pet }: { pet: Pet }) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      {!!pet.genes?.length && (
        <Card role="region" aria-label="Genetics">
          <div className="row card-head">
            <span className="grow card-title"><span aria-hidden="true">🧬 </span>Genetics</span>
            <button type="button" className="text-btn" onClick={() => setEditing(true)}>Edit</button>
          </div>
          <GeneChips genes={pet.genes} label="Genes" />
          <GeneLegend />
        </Card>
      )}
      {/* Outside the card: it stays open even if the genes go while it is up. */}
      <GeneSheet
        open={editing}
        title={`${pet.name}'s genetics`}
        owner={pet.name}
        genes={pet.genes}
        species={pet.species}
        onSave={(genes) => updatePet(pet.id, { genes })}
        onClose={() => setEditing(false)}
      />
    </>
  );
}

const hasSomething = (p?: ParentRef) => !!(p && (p.name || p.morph || p.photoId || p.genes?.length));

export function ParentsCard({ pet }: { pet: Pet }) {
  const sire = hasSomething(pet.sire) ? pet.sire : undefined;
  const dam = hasSomething(pet.dam) ? pet.dam : undefined;
  if (!sire && !dam) return null;
  return (
    <Card role="region" aria-label="Parents">
      <div className="card-head card-title">Parents</div>
      {sire && <Parent parent={sire} species={pet.species} heading="♂ Sire" genesLabel="Sire genes" />}
      {dam && <Parent parent={dam} species={pet.species} heading="♀ Dam" genesLabel="Dam genes" />}
    </Card>
  );
}

function Parent({ parent, species, heading, genesLabel }: {
  parent: ParentRef;
  species: string;
  heading: string;
  genesLabel: string;
}) {
  const text = [parent.name, parent.morph].filter(Boolean).join(' · ');
  return (
    <div className="parent">
      <PetAvatar photoId={parent.photoId} species={species} size={56} />
      <div className="grow">
        <div className="parent-name">
          <b>{heading}</b>
          {text && <> · <span>{text}</span></>}
        </div>
        {!!parent.genes?.length && <GeneChips genes={parent.genes} label={genesLabel} />}
      </div>
    </div>
  );
}
