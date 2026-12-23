import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from './db';
import { listUsedGenes } from './genes';
import { createPet } from './pets';

beforeEach(async () => {
  await resetDb();
});

describe('listUsedGenes', () => {
  it("lists the pets' and parents' gene names once each, sorted", async () => {
    await createPet({
      name: 'Noodle', species: 'Corn Snake', feedingIntervalDays: 5,
      genes: [{ name: 'Lavender', level: 'het' }, { name: 'Hypo', level: 'visual' }],
      sire: { genes: [{ name: 'lavender', level: 'visual' }, { name: 'Zorg', level: 'het' }] },
      dam: { name: 'Mum', genes: [{ name: 'Amel', level: 'het' }] },
    });
    await createPet({ name: 'Rex', species: 'Gecko', feedingIntervalDays: 5 });
    expect(await listUsedGenes()).toEqual(['Amel', 'Hypo', 'Lavender', 'Zorg']);
  });
});
