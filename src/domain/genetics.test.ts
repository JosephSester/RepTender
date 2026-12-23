import { describe, expect, it } from 'vitest';
import {
  canonicalName, cleanGeneName, geneLabel, MAX_GENE_NAME, parsePercent, removeGene, sortGenes, suggestGenes, upsertGene,
} from './genetics';
import type { Gene } from './types';

const suggest = (species: string, query = '', used: string[] = [], taken: string[] = []) =>
  suggestGenes({ species, query, used, taken });

describe('cleanGeneName', () => {
  it('trims, collapses inner spaces and keeps at most 40 characters', () => {
    expect(cleanGeneName('  Lavender \t  Albino ')).toBe('Lavender Albino');
    expect(MAX_GENE_NAME).toBe(40);
    expect(cleanGeneName('x'.repeat(50))).toBe('x'.repeat(40));
    expect(cleanGeneName(`${'x'.repeat(39)} y`)).toBe('x'.repeat(39));
    expect(cleanGeneName('   ')).toBe('');
  });
});

describe('geneLabel', () => {
  it('uses the spec chip texts', () => {
    expect(geneLabel({ name: 'Hypo', level: 'visual' })).toBe('Hypo');
    expect(geneLabel({ name: 'Sunkissed', level: 'het' })).toBe('Sunkissed · het');
    expect(geneLabel({ name: 'Lavender', level: 'het', percent: 66 })).toBe('Lavender · 66% het');
    expect(geneLabel({ name: 'Motley', level: 'possible_het' })).toBe('Motley · poss het');
  });
});

describe('sortGenes', () => {
  it('lists visual, then het, then possible het, keeping order within each, without mutating', () => {
    const list: Gene[] = [
      { name: 'P1', level: 'possible_het' },
      { name: 'H1', level: 'het' },
      { name: 'V1', level: 'visual' },
      { name: 'H2', level: 'het', percent: 50 },
      { name: 'V2', level: 'visual' },
    ];
    const before = structuredClone(list);
    expect(sortGenes(list).map((g) => g.name)).toEqual(['V1', 'V2', 'H1', 'H2', 'P1']);
    expect(list).toEqual(before);
  });
});

describe('upsertGene and removeGene', () => {
  const list: Gene[] = [
    { name: 'Hypo', level: 'visual' },
    { name: 'Lavender', level: 'het', percent: 66 },
    { name: 'Motley', level: 'het' },
  ];

  it('adds a new gene at the end', () => {
    expect(upsertGene(list, { name: ' Tessera ', level: 'visual' }).at(-1)).toEqual({ name: 'Tessera', level: 'visual' });
    expect(upsertGene(list, { name: 'Tessera', level: 'visual' })).toHaveLength(4);
    expect(list).toHaveLength(3);
  });

  it('changes a gene of the same name (any case) in place', () => {
    expect(upsertGene(list, { name: 'lavender', level: 'visual' })).toEqual([
      list[0], { name: 'lavender', level: 'visual' }, list[2],
    ]);
  });

  it('renames with `replacing`, without leaving a duplicate', () => {
    expect(upsertGene(list, { name: 'Stripe', level: 'het' }, 'lavender')).toEqual([
      list[0], { name: 'Stripe', level: 'het' }, list[2],
    ]);
    expect(upsertGene(list, { name: 'motley', level: 'visual' }, 'Hypo')).toEqual([
      { name: 'motley', level: 'visual' }, list[1],
    ]);
  });

  it('drops the percent unless the level is het', () => {
    expect(upsertGene([], { name: 'A', level: 'visual', percent: 66 })).toEqual([{ name: 'A', level: 'visual' }]);
    expect(upsertGene([], { name: 'A', level: 'possible_het', percent: 66 })).toEqual([{ name: 'A', level: 'possible_het' }]);
    expect(upsertGene([], { name: 'A', level: 'het', percent: 66 })).toEqual([{ name: 'A', level: 'het', percent: 66 }]);
  });

  it('ignores a blank name and removes by name in any case', () => {
    expect(upsertGene(list, { name: '  ', level: 'het' })).toEqual(list);
    expect(removeGene(list, 'LAVENDER').map((g) => g.name)).toEqual(['Hypo', 'Motley']);
  });
});

describe('parsePercent', () => {
  it('accepts whole numbers 1 to 99, with or without %', () => {
    expect(parsePercent('66')).toBe(66);
    expect(parsePercent(' 66% ')).toBe(66);
    expect(parsePercent('1')).toBe(1);
    expect(parsePercent('99')).toBe(99);
  });

  it('refuses everything else', () => {
    for (const bad of ['', '0', '100', '12.5', 'abc', '-5', '%']) expect(parsePercent(bad)).toBeUndefined();
  });
});

describe('suggestGenes', () => {
  it('matches the species list by prefix, and by alias', () => {
    expect(suggest('Corn Snake', 'lav')[0]).toBe('Lavender');
    expect(suggest('Corn Snake', 'amel')[0]).toBe('Amelanistic');
    expect(suggest('Corn Snake', ' ALBINO ')[0]).toBe('Amelanistic');
  });

  it('tolerates case, missing spaces and other spellings of the species', () => {
    expect(suggest('cornsnake', 'lav')[0]).toBe('Lavender');
    expect(suggest('Black Rat Snake', 'lav')[0]).toBe('Lavender');
    expect(suggest('Royal python', 'pied')[0]).toBe('Piebald');
    expect(suggest('ballpython', 'clown')[0]).toBe('Clown');
    expect(suggest('blue tongued skink', 'melan')).toContain('Melanistic');
    expect(suggest('Blue-Tongue Skink', 'melan')).toContain('Melanistic');
  });

  it('picks the right list for each species', () => {
    const cases: [string, string][] = [
      ['Leopard Gecko', 'Tremper Albino'],
      ['Crested Gecko', 'Lilly White'],
      ['Gargoyle Gecko', 'Striped'],
      ['African Fat-Tailed Gecko', 'Amelanistic'],
      ['Bearded Dragon', 'Hypomelanistic'],
      ['Western Hognose', 'Albino'],
      ['Reticulated Python', 'Albino'],
      ['Jungle Carpet Python', 'Albino'],
      ['Blood Python', 'Batik'],
      ['Short-tailed Python', 'Batik'],
      ['Boa Constrictor', 'Kahl Albino'],
      ['California Kingsnake', 'Albino'],
      ['Honduran Milk Snake', 'Albino'],
    ];
    for (const [species, first] of cases) expect([species, suggest(species)[0]]).toEqual([species, first]);
  });

  it('puts prefix matches before inner ones', () => {
    // "Albino" starts Amelanistic's alias; "Lavender Albino" only contains it.
    expect(suggest('King Snake', 'al')).toEqual(['Albino', 'Lavender Albino']);
  });

  it('gives at most 8, and the first 8 for an empty query', () => {
    expect(suggest('Ball Python', 'a')).toHaveLength(8);
    expect(suggest('Corn Snake')).toEqual([
      'Amelanistic', 'Anerythristic', 'Hypo', 'Charcoal', 'Caramel', 'Lavender', 'Cinder', 'Diffused',
    ]);
  });

  it('leaves out taken names, in any case and by alias', () => {
    expect(suggest('Corn Snake', 'lav', [], ['lavender'])).toEqual(['Lava']);
    expect(suggest('Corn Snake', 'amel', [], ['Amel'])).toEqual(['Caramel']);
    expect(suggest('Corn Snake')).toHaveLength(8);
  });

  it('includes genes used on this phone, once', () => {
    expect(suggest('Corn Snake', 'zor', ['Zorg'])).toEqual(['Zorg']);
    expect(suggest('Corn Snake', 'lav', ['lavender'])).toEqual(['Lavender', 'Lava']);
  });

  it('offers only used genes for an unknown species', () => {
    for (const species of ['', 'Python', 'Gecko', 'Tarantula']) {
      expect(suggest(species, '', ['Zorg'])).toEqual(['Zorg']);
    }
  });
});

describe('canonicalName', () => {
  it("uses the list's or an earlier spelling, else the typed name", () => {
    expect(canonicalName('Corn Snake', ' lavender ', [])).toBe('Lavender');
    expect(canonicalName('Tarantula', 'zorg', ['Zorg'])).toBe('Zorg');
    expect(canonicalName('Corn Snake', 'my  gene', [])).toBe('my gene');
  });
});
