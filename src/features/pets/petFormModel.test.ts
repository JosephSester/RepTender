import { describe, expect, it } from 'vitest';
import type { Pet } from '../../domain/types';
import { EMPTY_FORM, toForm, toInput } from './petFormModel';

const pet: Pet = {
  id: 'p1', name: 'Noodle', species: 'Corn Snake', sex: 'female', origin: 'captive_bred', birthDateApprox: false,
  feedingIntervalDays: 5, usualQuantity: 1, usualFeedTime: '18:00', habitatTargets: {},
  sire: { name: 'Apollo', petId: 'p-apollo' }, dam: { petId: 'p-juniper' },
  createdAt: '', updatedAt: '',
};

describe('petFormModel', () => {
  it('keeps sire and dam links to other pets through an edit', () => {
    const input = toInput(toForm(pet));
    expect(input.sire).toEqual({ name: 'Apollo', morph: undefined, petId: 'p-apollo' });
    expect(input.dam).toEqual({ name: undefined, morph: undefined, petId: 'p-juniper' });
  });

  it('drops a parent with no name, morph or link', () => {
    const input = toInput({ ...EMPTY_FORM, name: 'Ziggy', species: 'Leopard Gecko' });
    expect(input.sire).toBeUndefined();
    expect(input.dam).toBeUndefined();
  });

  it('keeps genes, parents\' genes, photos and links through an edit', () => {
    const full: Pet = {
      ...pet,
      genes: [{ name: 'Amel', level: 'visual' }],
      sire: { name: 'Apollo', petId: 'p-apollo', photoId: 'ph-s', genes: [{ name: 'Anery', level: 'het', percent: 66 }] },
      dam: { photoId: 'ph-d' },
    };
    const input = toInput(toForm(full));
    expect(input.genes).toStrictEqual(full.genes);
    expect(input.sire).toStrictEqual(full.sire);
    expect(input.dam).toStrictEqual(full.dam);
  });

  it('leaves a never-set list absent and keeps an emptied one as []', () => {
    const never = toInput(toForm(pet));
    expect('genes' in never).toBe(false);
    expect('genes' in never.sire!).toBe(false);
    const emptied = toInput(toForm({ ...pet, genes: [], sire: { name: 'Apollo', genes: [] } }));
    expect(emptied.genes).toStrictEqual([]);
    expect(emptied.sire).toStrictEqual({ name: 'Apollo', genes: [] });
  });

  it('keeps a parent whose genes were emptied and who has no name or morph', () => {
    const input = toInput(toForm({ ...pet, sire: { genes: [] }, dam: {} }));
    expect(input.sire).toStrictEqual({ genes: [] });
    expect(input.dam).toBeUndefined();
  });
});
