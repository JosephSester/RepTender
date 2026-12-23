import { GENE_CATALOG, type CatalogGene } from './geneCatalog';
import type { Gene, GeneLevel } from './types';

export const MAX_GENE_NAME = 40;
const MAX_SUGGESTIONS = 8;

export const cleanGeneName = (s: string): string =>
  s.trim().replace(/\s+/g, ' ').slice(0, MAX_GENE_NAME).trim();

/** Names are the same whatever their case. */
const key = (name: string): string => cleanGeneName(name).toLowerCase();

export function geneLabel({ name, level, percent }: Gene): string {
  if (level === 'visual') return name;
  if (level === 'possible_het') return `${name} · poss het`;
  return percent ? `${name} · ${percent}% het` : `${name} · het`;
}

const LEVEL_ORDER: Record<GeneLevel, number> = { visual: 0, het: 1, possible_het: 2 };

/** Visual, then het, then possible het. */
export const sortGenes = (list: readonly Gene[]): Gene[] =>
  [...list].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);

/**
 * Add `gene`, or change the one with its name. With `replacing`, the gene of that name becomes `gene`
 * (a rename). A changed gene keeps its place, and a name is never on the list twice.
 */
export function upsertGene(list: readonly Gene[], gene: Gene, replacing?: string): Gene[] {
  const name = cleanGeneName(gene.name);
  if (!name) return [...list];
  const next: Gene = { name, level: gene.level };
  if (gene.level === 'het' && gene.percent !== undefined) next.percent = gene.percent;

  const names = [key(name), ...(replacing ? [key(replacing)] : [])];
  let at = replacing ? list.findIndex((g) => key(g.name) === key(replacing)) : -1;
  if (at < 0) at = list.findIndex((g) => key(g.name) === key(name));
  if (at < 0) return [...list, next];
  return list.flatMap((g, i) => (i === at ? [next] : names.includes(key(g.name)) ? [] : [g]));
}

export const removeGene = (list: readonly Gene[], name: string): Gene[] =>
  list.filter((g) => key(g.name) !== key(name));

/** "66" or "66%" → 66; undefined unless a whole number from 1 to 99. */
export function parsePercent(s: string): number | undefined {
  const n = Number(/^\s*(\d{1,2})\s*%?\s*$/.exec(s)?.[1]);
  return n >= 1 ? n : undefined;
}

const catalogFor = (species: string): CatalogGene[] =>
  GENE_CATALOG.find((entry) => entry.species.test(species))?.genes ?? [];

/** The species' list, then the genes used on this phone that are not on it. */
function candidates(species: string, used: readonly string[]): CatalogGene[] {
  const all = [...catalogFor(species)];
  const seen = new Set(all.map((g) => key(g.name)));
  for (const name of used) {
    if (seen.has(key(name))) continue;
    seen.add(key(name));
    all.push({ name });
  }
  return all;
}

interface SuggestInput {
  species: string;
  query: string;
  /** Gene names already used on this phone. */
  used: readonly string[];
  /** Names already on the list being edited. */
  taken: readonly string[];
}

/** At most 8 names: those starting with the query (or an alias of them) first, then those containing it. */
export function suggestGenes({ species, query, used, taken }: SuggestInput): string[] {
  const q = key(query);
  const takenKeys = new Set(taken.map(key));
  const starts: string[] = [];
  const contains: string[] = [];
  for (const { name, aka = [] } of candidates(species, used)) {
    const spellings = [name, ...aka].map(key);
    if (spellings.some((s) => takenKeys.has(s))) continue;
    if (spellings.some((s) => s.startsWith(q))) starts.push(name);
    else if (spellings.some((s) => s.includes(q))) contains.push(name);
  }
  return [...starts, ...contains].slice(0, MAX_SUGGESTIONS);
}

/** The typed name, spelled as the species list or an earlier gene spells it. */
export function canonicalName(species: string, name: string, used: readonly string[]): string {
  const typed = key(name);
  return candidates(species, used).find((g) => key(g.name) === typed)?.name ?? cleanGeneName(name);
}
