import { db } from './db';

/** Every gene name on this phone (pets' and parents'), once each ignoring case, sorted. */
export async function listUsedGenes(): Promise<string[]> {
  const names = new Map<string, string>();
  for (const pet of await db.pets.toArray()) {
    for (const genes of [pet.genes, pet.sire?.genes, pet.dam?.genes]) {
      for (const { name } of genes ?? []) {
        const k = name.toLowerCase();
        if (!names.has(k)) names.set(k, name);
      }
    }
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}
