import { useLiveQuery } from 'dexie-react-hooks';
import { listActivePets } from '../../db/pets';
import { listVetVisits } from '../../db/vetVisits';
import type { VetSource } from '../../domain/pushReminders';

/** Active pets with their vet visits (for the next appointments). */
export async function loadVetSources(): Promise<VetSource[]> {
  const pets = await listActivePets();
  return Promise.all(pets.map(async (pet) => ({ pet, visits: await listVetVisits(pet.id) })));
}

export function useVetSources(): VetSource[] | undefined {
  return useLiveQuery(loadVetSources, []);
}
