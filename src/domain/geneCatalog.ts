/** Gene names offered while typing, by species. Suggestions only, never validation: any name can be typed. */
export interface CatalogGene {
  name: string;
  /** Other names it is found by. */
  aka?: string[];
}

export interface CatalogSpecies {
  species: RegExp;
  genes: CatalogGene[];
}

/** "Lavender Albino, Hypo (Ghost/Salmon)" → names, with their other names in brackets. */
const list = (text: string): CatalogGene[] =>
  text.split(', ').map((entry) => {
    const [name, aka] = entry.replace(')', '').split(' (');
    return aka ? { name, aka: aka.split('/') } : { name };
  });

/** First match wins, so put more specific patterns first. */
export const GENE_CATALOG: CatalogSpecies[] = [
  {
    species: /(corn|rat)[\s-]*snake/i,
    genes: list(
      'Amelanistic (Amel/Albino), Anerythristic (Anery), Hypo (Hypomelanistic), Charcoal, Caramel, Lavender, ' +
        'Cinder (Ashy), Diffused (Bloodred), Motley, Stripe, Tessera, Sunkissed, Ultra, Masque, Kastanie, Dilute, ' +
        'Lava, Buf, Strawberry, Red Factor, Palmetto, Scaleless',
    ),
  },
  {
    species: /(ball|royal)[\s-]*python/i,
    genes: list(
      'Albino, Axanthic, Banana (Coral Glow), Black Pastel, Butter, Calico, Champagne, Chocolate, Cinnamon, Clown, ' +
        'Cypress, Desert Ghost, Enchi, Fire, Genetic Stripe, GHI, Gravel, Hypo (Ghost), Lavender Albino, Leopard, ' +
        'Lesser, Mahogany, Microscale, Mojave, Monsoon, Mystic, Orange Dream, Pastel, Phantom, Piebald (Pied), ' +
        'Pinstripe, Puzzle, Redstripe, Scaleless Head, Special, Specter, Spider, Spotnose, Sunset, Tri-Stripe, ' +
        'Ultramel, Vanilla, Woma, Yellow Belly, Acid, Asphalt, Bamboo, Blackhead, Candy, Confusion',
    ),
  },
  {
    species: /leopard[\s-]*gecko/i,
    genes: list(
      'Tremper Albino, Bell Albino, Rainwater Albino, Blizzard, Murphy Patternless, Eclipse, Mack Snow, Gem Snow, ' +
        'TUG Snow, Enigma, White & Yellow, Tangerine, Giant, Marble Eye, Noir Desir, Black Night, Cipher, Lemon Frost',
    ),
  },
  {
    species: /crested[\s-]*gecko/i,
    genes: list(
      'Lilly White, Axanthic, Cappuccino, Sable, Harlequin, Pinstripe, Dalmatian, Tiger, Brindle, Flame, Tricolor, ' +
        'White Wall, Empty Back, Soft Scale, Hypo',
    ),
  },
  { species: /gargoyle[\s-]*gecko/i, genes: list('Striped, Reticulated, Blotched') },
  {
    species: /fat[\s-]*tail(ed)?[\s-]*gecko/i,
    genes: list('Amelanistic (Amel/Albino), Patternless, Oreo, Caramel, White Out, Stinger, Ghost, Zulu, Zero, Granite'),
  },
  {
    species: /bearded[\s-]*dragon/i,
    genes: list(
      'Hypomelanistic (Hypo), Translucent (Trans), Leatherback, Silkback, Zero, Witblits, Dunner, Genetic Stripe, Paradox',
    ),
  },
  {
    species: /hog[\s-]*nose/i,
    genes: list('Albino, Axanthic, Anaconda (Conda), Arctic, Toffeebelly, Lavender, Sable, Hypo, Pink Pastel, Leucistic'),
  },
  {
    species: /retic(ulated)?[\s-]*python/i,
    genes: list(
      'Albino, Tiger, Sunfire, Motley, Platinum, Golden Child, Genetic Stripe, Titanium, Phantom, Cow, Marble, Pied, Anthrax',
    ),
  },
  {
    species: /(carpet|jungle)[\s-]*python/i,
    genes: list('Albino, Axanthic, Jaguar, Zebra, Caramel, Granite, Hypo'),
  },
  {
    species: /(blood|short[\s-]*tail(ed)?)[\s-]*python/i,
    genes: list('Batik, Matrix, T+ Albino, T- Albino, Ivory, Golden Eye, Magpie'),
  },
  {
    species: /boa([\s-]*constrictor)?\b/i,
    genes: list(
      'Kahl Albino, Sharp Albino, VPI Albino, Anerythristic (Anery), Hypomelanistic (Hypo/Salmon), Motley, Jungle, ' +
        'Arabesque, Aztec, Blood, IMG, Leopard, Keltic, Roswell, Labyrinth, Fire',
    ),
  },
  {
    species: /(king|milk)[\s-]*snake/i,
    genes: list('Albino (Amel), Anerythristic (Anery), Axanthic, Lavender Albino, Hypo, Ghost, Blizzard, Tangerine'),
  },
  {
    species: /blue[\s-]*tongued?[\s-]*skink/i,
    genes: list('Albino, Hypomelanistic (Hypo), Axanthic, Melanistic'),
  },
];
