# Genetics, Mom and Dad Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Record every gene a pet and its parents have, with how each is carried, and give mom and dad a photo.

**Architecture:** Genes are plain arrays on the existing pet row (no new tables). A pure module (`domain/genetics.ts`) holds rules, labels and suggestions; one sheet (`GeneSheet`) edits any gene list and is used by the profile and the pet form. Sharing treats a missing `genes` key as "unknown", so a phone on the older app can't erase genes.

**Tech Stack:** React 19, TypeScript 5.9, Dexie 4, Vitest, Testing Library.

**Spec:** docs/superpowers/specs/2026-12-22-reptender-genetics-design.md

## Global Constraints
- The app is live on two family phones with real data. Never lose or rewrite existing data. No server change.
- `genes` absent = unknown; `[]` = the user emptied it. Never turn one into the other except where this plan says so.
- `ParentRef.photoId` and `ParentRef.petId` are local to the phone: never in a row's shared form.
- Backup format stays version 2; older backups must still import.
- Copy verbatim from the spec. Works at 375 px, in light and dark theme. Text contrast at least 4.5:1.
- Buttons in the pet form are `type="button"`; sheets render outside the `<form>`; Enter in the gene name field adds the gene.
- TDD; `npm test` and `npm run typecheck` pass with pristine output before each commit.
- Commit trailer: `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Never push.

## File Structure
- Create `src/domain/genetics.ts` (+ test), `src/domain/geneCatalog.ts`, `src/db/genes.ts`, `src/features/genetics/GeneChips.tsx`, `GeneSheet.tsx` (+ test), `genetics.css`
- Modify `src/domain/types.ts`, `src/domain/shareRows.ts`, `src/db/{backupSchema,backup,pets,shares,db}.ts`, `src/features/share/joinActions.ts`, `src/features/pets/{petFormModel.ts,PetForm.tsx,PetProfile.tsx}`, `src/theme/tokens.css`, `src/dev/sampleData.ts`, `docs/iphone-checklist.md`

---

### Task 1: Data, sharing and backup

**Interfaces — Produces:**
- `types.ts`: `GeneLevel`, `Gene`, `Pet.genes?`, `ParentRef.genes?`, `ParentRef.photoId?`
- `shareRows.ts`: `keepLocalGenes(remote: Row, local: Row | undefined): Row`
- `pets.ts`: `parentPhotoIds(pet: Pet | undefined): string[]`

- [ ] **Step 1: Failing tests.** Add to the existing test file next to each module:
  - `shareRows.test.ts`: sharedForm drops `sire.photoId` and `dam.photoId` and keeps `genes`; a parent with only petId/photoId disappears from the shared form; withLocalFields puts parent photoId and petId back; a remote pet without `genes` keeps local genes; remote `genes: []` clears them; the same two cases for `sire.genes`; remote without `sire` keeps local `sire.genes`, `photoId` and `petId` but not its name or morph; remote genes win when present.
  - `backup.test.ts`: export → parse → restore round-trips pet genes, parent genes and a parent photo; an export whose dam photo or dam pet is gone keeps the dam's name, morph and genes and passes import; import refuses a parent photoId that isn't in the file, level "super", percent 0, 100 and 12.5, and a blank gene name; a version 2 backup without genes imports.
  - `repos.test.ts`: deletePet deletes both parents' photos; with `keepPhoto` it keeps the pet's and the parents' photos.
  - `shareTables.test.ts` / `syncEngine.test.ts`: applying a remote pet row without `genes` keeps local genes and leaves the pet pending (`pendingSignature()` not ''); the next round sends the pet with genes, no notices, then pendingSignature is '' (no loop).
  - `schema.test.ts`: opening a version 3 database sets every share's `lastSeq` to 0 and changes nothing else (pets, syncBase, tokens identical); update the existing `toBe(3)` assertion to SCHEMA_VERSION.
  - `combineJoin.test.ts`: replace and combine (different id, and rejoin with the same id) keep this phone's sire and dam photos (rows still in `photos`); combine with a share that has no genes keeps this phone's genes and the next round sends them without notices; combine with a share that has genes uses the share's; replace uses the share's (none if it has none).
- [ ] **Step 2: Run them, see them fail.**
- [ ] **Step 3: Implement.**

`types.ts`:
```ts
/** How a gene is carried: shown, carried (optionally a chance like 66%), or maybe carried. */
export type GeneLevel = 'visual' | 'het' | 'possible_het';

export interface Gene {
  name: string;
  level: GeneLevel;
  /** Whole number 1–99, only with level 'het': "66% het". */
  percent?: number;
}
```
`ParentRef` gains `genes?: Gene[]` and `photoId?: string` (comment: this phone only, never shared). `Pet` gains, after `morph`, `genes?: Gene[]` (comment: absent = never set, [] = emptied; see spec Sharing).

`backupSchema.ts`:
```ts
const percent: Check = (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 99;
const GENE = shape({ name: req(text), level: req(oneOf('visual', 'het', 'possible_het')), percent: opt(percent) });
const PARENT = shape({ name: opt(str), morph: opt(str), genes: opt(listOf(GENE)), photoId: opt(str), petId: opt(str) });
```
Add `genes: opt(listOf(GENE))` to pets. `listOf` must also carry `clean` when its element check has one, so a null `percent` is removed inside lists; check that existing listOf users are unaffected. `checkReferences`: `p.sire?.photoId` / `p.dam?.photoId` not in photos → `missing('pets', i, 'sire' | 'dam')`.

`backup.ts` pruneOrphans: the parent helper drops only the dangling link or photo and keeps everything else:
```ts
const parent = (p: Pet['sire']) => p && {
  ...p,
  petId: p.petId && pets.has(p.petId) ? p.petId : undefined,
  photoId: p.photoId && photos.has(p.photoId) ? p.photoId : undefined,
};
```

`shareRows.ts`: sharedForm also strips `photoId` from sire/dam. withLocalFields restores both local parent fields (petId, photoId) and ends with `return keepLocalGenes(out, local)`:
```ts
/**
 * A received pet row without a `genes` key comes from an app version that doesn't know genes (it drops them), so it
 * never removes this phone's. An emptied list arrives as [] and does. The same for each parent's genes.
 */
export function keepLocalGenes(remote: Row, local: Row | undefined): Row {
  if (!local) return remote;
  const out: Row = { ...remote };
  if (out.genes === undefined && Array.isArray(local.genes)) out.genes = local.genes;
  for (const parent of ['sire', 'dam'] as const) {
    const ref = isObject(out[parent]) ? out[parent] : undefined;
    const mine = isObject(local[parent]) ? local[parent].genes : undefined;
    if (ref?.genes === undefined && Array.isArray(mine)) out[parent] = { ...ref, genes: mine };
  }
  return out;
}
```
Treat a null remote `genes` like an absent one.

`shares.ts` applyRecords: the base must be what the server has, not the merged row, so kept genes are sent again:
```ts
await store.put(row);
// The base is what the share has. When this phone kept genes the sender didn't know (keepLocalGenes), the row differs from it and is sent next round.
const agreed = validRow(table, withLocalFields(table, rec.row, undefined)) ?? row;
await db.syncBase.put({ ...base, json: sharedJson(table, agreed) });
```

`db.ts`: `SCHEMA_VERSION = 4`:
```ts
// Plan 8: no table changes. A phone that ran the older version dropped the genes it received, so read each share once from the start.
this.version(4).stores({}).upgrade((tx) => tx.table('shares').toCollection().modify({ lastSeq: 0 }));
```

`pets.ts`: `parentPhotoIds(pet)` returns the set parent photo ids; deletePet deletes them unless `keepPhoto` (update its doc comment).

`joinActions.ts` completeJoin: read the replaced pet once as `mine`. After the received records are applied, in both modes, one helper puts this phone's things on the shared pet (inside the same transaction):
```ts
/** What stays from this phone's own pet after joining in its place: its photo, its parents' photos and, when combining, genes the share doesn't have. */
async function keepFromMine(petId: string, mine: Pet | undefined, mode: JoinMode): Promise<void> {
  const pet = await db.pets.get(petId);
  if (!pet || !mine) return;
  const next = (mode === 'combine' ? keepLocalGenes(pet as unknown as Row, mine as unknown as Row) : { ...pet }) as unknown as Pet;
  if (mine.photoId) next.photoId = mine.photoId;
  for (const parent of ['sire', 'dam'] as const) {
    const photoId = mine[parent]?.photoId;
    if (photoId) next[parent] = { ...next[parent], photoId };
  }
  await db.pets.put(next);
}
```
It replaces both existing `if (photoId && …) update` lines. If the pet didn't come in, the behaviour stays as today.

- [ ] **Step 4: Tests pass; full `npm test` and typecheck.**
- [ ] **Step 5: Commit** `feat(genetics): store and share genes and parents' photos; an older app can't erase them`

---

### Task 2: Gene rules and the gene editor

**Interfaces — Consumes:** `Gene`, `GeneLevel`. **Produces:**
- `genetics.ts`: `MAX_GENE_NAME = 40`, `cleanGeneName(s)`, `geneLabel(g)`, `sortGenes(list)`, `upsertGene(list, gene, replacing?: string)`, `removeGene(list, name)`, `parsePercent(s): number | undefined`, `suggestGenes({ species, query, used, taken }): string[]`, `canonicalName(species, name, used)`
- `genes.ts`: `listUsedGenes(): Promise<string[]>`
- `GeneChips({ genes, label })`, `GeneLegend()`, `GeneSheet({ open, title, owner, genes, species, onSave, onClose })`

- [ ] **Step 1: Failing domain tests** (`genetics.test.ts`): labels exactly "Hypo", "Sunkissed · het", "Lavender · 66% het", "Motley · poss het"; sort visual → het → possible, stable, input not mutated; upsert is case-insensitive, keeps position, changes level, and with `replacing` renames without leaving a duplicate; percent dropped unless level is het; parsePercent accepts "66", " 66% ", refuses "", "0", "100", "12.5", "abc"; suggestions: "lav" for "Corn Snake" → Lavender first; alias "amel" → Amelanistic; case and "cornsnake"/"Royal python" spellings work; prefix matches before inner ones; at most 8; taken names left out; used genes included; unknown species → used genes only; empty query → first 8 for the species; canonicalName("lavender") → "Lavender".
- [ ] **Step 2: See them fail, then implement** `genetics.ts` and `geneCatalog.ts`.

`geneCatalog.ts`: `{ species: RegExp; genes: { name: string; aka?: string[] }[] }[]`, first match wins (put more specific patterns first). Suggestions only, never validation. Lists:
  - corn / rat snake: Amelanistic (Amel, Albino), Anerythristic (Anery), Hypo (Hypomelanistic), Charcoal, Caramel, Lavender, Cinder (Ashy), Diffused (Bloodred), Motley, Stripe, Tessera, Sunkissed, Ultra, Masque, Kastanie, Dilute, Lava, Buf, Strawberry, Red Factor, Palmetto, Scaleless
  - ball / royal python: Albino, Axanthic, Banana (Coral Glow), Black Pastel, Butter, Calico, Champagne, Chocolate, Cinnamon, Clown, Cypress, Desert Ghost, Enchi, Fire, Genetic Stripe, GHI, Gravel, Hypo (Ghost), Lavender Albino, Leopard, Lesser, Mahogany, Microscale, Mojave, Monsoon, Mystic, Orange Dream, Pastel, Phantom, Piebald (Pied), Pinstripe, Puzzle, Redstripe, Scaleless Head, Special, Specter, Spider, Spotnose, Sunset, Tri-Stripe, Ultramel, Vanilla, Woma, Yellow Belly, Acid, Asphalt, Bamboo, Blackhead, Candy, Confusion
  - leopard gecko: Tremper Albino, Bell Albino, Rainwater Albino, Blizzard, Murphy Patternless, Eclipse, Mack Snow, Gem Snow, TUG Snow, Enigma, White & Yellow, Tangerine, Giant, Marble Eye, Noir Desir, Black Night, Cipher, Lemon Frost
  - crested gecko: Lilly White, Axanthic, Cappuccino, Sable, Harlequin, Pinstripe, Dalmatian, Tiger, Brindle, Flame, Tricolor, White Wall, Empty Back, Soft Scale, Hypo
  - gargoyle gecko: Striped, Reticulated, Blotched
  - fat-tailed gecko: Amelanistic (Amel, Albino), Patternless, Oreo, Caramel, White Out, Stinger, Ghost, Zulu, Zero, Granite
  - bearded dragon: Hypomelanistic (Hypo), Translucent (Trans), Leatherback, Silkback, Zero, Witblits, Dunner, Genetic Stripe, Paradox
  - hognose: Albino, Axanthic, Anaconda (Conda), Arctic, Toffeebelly, Lavender, Sable, Hypo, Pink Pastel, Leucistic
  - reticulated python: Albino, Tiger, Sunfire, Motley, Platinum, Golden Child, Genetic Stripe, Titanium, Phantom, Cow, Marble, Pied, Anthrax
  - carpet / jungle python: Albino, Axanthic, Jaguar, Zebra, Caramel, Granite, Hypo
  - blood / short-tailed python: Batik, Matrix, T+ Albino, T- Albino, Ivory, Golden Eye, Magpie
  - boa: Kahl Albino, Sharp Albino, VPI Albino, Anerythristic (Anery), Hypomelanistic (Hypo, Salmon), Motley, Jungle, Arabesque, Aztec, Blood, IMG, Leopard, Keltic, Roswell, Labyrinth, Fire
  - king / milk snake: Albino (Amel), Anerythristic (Anery), Axanthic, Lavender Albino, Hypo, Ghost, Blizzard, Tangerine
  - blue-tongue skink: Albino, Hypomelanistic (Hypo), Axanthic, Melanistic

  Species patterns tolerate missing spaces and hyphens ("cornsnake", "blue tongued skink"). A bare "python" or "gecko" matches nothing.

- [ ] **Step 3: Failing `GeneSheet.test.tsx`:** adding "Lavender" at 66% het by typing "Lav" and tapping the suggestion, then Save calls onSave with `[{ name: 'Lavender', level: 'het', percent: 66 }]`; a custom name via `Use "Zorg"`; "Other %" 25; Enter in the name field adds and does not submit an outer form; Save with a name typed but not added includes it; Save with a typed name and a bad percent shows "Enter a whole number from 1 to 99." (role alert) and doesn't save; tap a chip → the editor holds its values and the button reads "Change to Lavender · het"; ✕ removes; adding an existing name changes it (count stays); Cancel after a change asks `Discard your gene changes?` and stays when refused, no question when nothing changed; onSave rejecting shows the error and keeps the sheet open; more than 30 genes can be added.
- [ ] **Step 4: Implement.**
  - `GeneChips`: `<ul className="gene-chips" aria-label={label}>` of `<li className="gene gene-visual | gene-het | gene-possible">`, in sortGenes order. `GeneLegend`: the three spec texts, each with a small swatch (aria-hidden).
  - `GeneSheet` uses `Sheet`; the inner form is a component mounted only while open (same pattern as LogPoopSheet) so state starts fresh. Header is a `.topbar` with Cancel, `<b>{title}</b>`, Save. Level buttons: a 2×2 `role="radiogroup"` labelled "Does it show the gene, or carry it?". Default level: Het. Percent row only for % het, default 66. Name input has `maxLength={40}`, `autoCapitalize="words"`, `autoComplete="off"`, font-size 16px (no iOS zoom). The Add button is disabled without a name and always shows the resulting label. After adding, clear the name, keep the level, refocus the name field. Section title `On {owner} (n)`, hint "Tap a gene to change it, ✕ to remove it. No limit on how many." Each chip: a button named by its label with `aria-label="Change Lavender · 66% het"` and one with `aria-label="Remove Lavender"`, both at least 40 px high.
  - Always call onSave with an array (`[]` when emptied).
  - `tokens.css`: `--het-bg` / `--het-text`: light `#f6dfb8` / `#7a4b0e`, dark `#3b2c18` / `#f2b66b`. Visual uses `--moss` / `--on-moss`; possible het uses `--card`, `--het-text` and a 1.5px dashed `--amber` border.
  - `listUsedGenes`: distinct (ignoring case) names over all pets' genes and parents' genes, sorted.
- [ ] **Step 5: Tests, typecheck, commit** `feat(genetics): gene editor with suggestions for common species`

---

### Task 3: Profile, pet form, checklist

**Interfaces — Consumes:** everything above.

- [ ] **Step 1: Failing tests.**
  - `petFormModel.test.ts`: genes, parent genes, parent photoId and petId survive toForm → toInput; a never-set list stays undefined, an emptied one is `[]`; a parent with nothing set is undefined; `{ genes: [] }` is kept for a parent whose genes were emptied and who has no name or morph.
  - `PetForm.test.tsx`: add a pet with a gene; edit a sire's genes and photo; removing a dam photo and saving deletes that photo row and clears `dam.photoId`; replacing a parent photo deletes the old row; a photo picked and then replaced or cancelled leaves no extra row in `photos`; an edit that touches nothing keeps genes and photos.
  - `PetProfile.test.tsx`: both cards show under the calendar with the spec's chip texts and legend; hidden when empty (including `genes: []` and `sire: { genes: [] }`); one parent only → only that row; Edit on the Genetics card changes genes and saves only that field; "Apollo · Amel" still shows.
- [ ] **Step 2: Implement.**
  - `petFormModel.ts`: FormState gains `genes?`, `sireGenes?`, `sirePhotoId?`, `damGenes?`, `damPhotoId?`. `parent()` takes all of them and returns undefined only when name, morph, petId, photoId are all empty and genes is undefined.
  - `PetForm.tsx`: a "Genetics" row under Morph (chips and a button: "+ Add gene" when empty, "Edit genes" otherwise). Parents: two cards headed "♂ Sire (dad)" and "♀ Dam (mom)", extracted as a `ParentFields` component in its own file, with a 64 px photo or species emoji, "Add photo" / "Change photo" (file inputs labelled "Choose sire photo" / "Choose dam photo"), "Remove photo" when there is one, fields labelled "Sire name", "Sire morph", "Dam name", "Dam morph" (labels unchanged), and the genetics row. Sheet titles "{name}'s genetics" (or "Genetics" without a name), "Sire's genetics", "Dam's genetics"; owners "{name}" / "this pet", "the sire", "the dam". Render the GeneSheet outside the `<form>`.
  - Photos: remember every photo saved while the form is open. After a successful save delete the original and picked photos that are no longer used by the pet, sire or dam; on Cancel delete the picked ones. Update the pet before deleting photos.
  - `PetProfile.tsx`: `GeneticsCard` and `ParentsCard` (own file `src/features/pets/GeneticsCards.tsx`) directly after the calendar card; remove `Lineage`. Edit opens GeneSheet and saves `updatePet(pet.id, { genes })`.
  - `sampleData.ts`: give Noodle and both parents the board's genes (3a).
- [ ] **Step 3: Checklist.** Append to `docs/iphone-checklist.md` "**Genetics, mom and dad (Plan 8).** Update both phones before running 57–58." and items: 54 add genes (suggestion, 66%, a made-up name, change, remove) on the iPhone; 55 dad and mom: photo, name, morph, genes; the Parents card; 56 dark mode and a pet with no genetics shows neither card; 57 shared Noodle: genes, parents' names and morphs show on the other phone, parents' photos don't, no notification is sent; 58 export and import a backup: genes and parents' photos are still there.
- [ ] **Step 4: Tests, typecheck, `npm run build`; commits** `feat(genetics): genetics and parents on the profile and in Edit pet`, `docs: phone checks for genetics`
