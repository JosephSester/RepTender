# RepTender: genetics, mom and dad (Plan 8)

Approved by the owner 2026-12-22 from the design board, section 3 (3a profile, 3b add a gene, 3c mom's and dad's details).
Not included, by the owner's choice: ID number, seller's email, asking price.

## Data
- `Gene { name, level: 'visual' | 'het' | 'possible_het', percent? }`. `percent` is a whole number 1–99 and only with `het` ("66% het").
- `Pet.genes?: Gene[]`, `ParentRef.genes?: Gene[]`, `ParentRef.photoId?: string`. No limit on how many genes.
- Gene names: any text, trimmed, inner spaces collapsed, at most 40 characters. A name is on a list once (ignoring case); adding it again changes it.
- An **absent** `genes` key means "never set / the sender doesn't know genes". A list the user emptied is stored as `[]`.
- Existing sire/dam names, morphs and pet links stay as they are. No table changes. Backup files stay at version 2.

## Screens
**Profile (3a).** Under the feeding calendar: a Genetics card (chips, legend, Edit) and a Parents card (♂ Sire, ♀ Dam: photo or species emoji, name · morph, gene chips). The Parents card replaces "Lineage". Each card, and each parent, is hidden while it has nothing to show. Chips are listed visual first, then het, then possible het.
Chip text: "Hypo" (visual), "Sunkissed · het", "Lavender · 66% het", "Motley · poss het". Legend: "Shows (visual)", "Carries (het)", "Might carry".

**Gene editor (3b).** A sheet: Cancel / title / Save; "Add a gene" (name, suggestions, "Does it show the gene, or carry it?" with Visual / Het / % het / Possible het; for % het 50%, 66% and "Other %"); an "Add Lavender · 66% het" button; "On Noodle (9)" with every gene, tap to change, ✕ to remove. A name typed but not yet added is added by Save, never silently lost. Closing with unsaved changes asks first.
Suggestions: a built-in list for the pet's species plus genes already used on this phone. Any other name can be typed.

**Edit pet (3c).** Genetics under Morph (also when adding a pet). Parents becomes two cards, "♂ Sire (dad)" and "♀ Dam (mom)": photo (add, change, remove), name, morph, genetics.

## Sharing
- Genes (the pet's and the parents') are shared like names and morphs. Parents' photos stay on each phone, like all photos.
- **Older app on the other phone.** It drops `genes`, and logging a feeding there can send the pet back without them. So a received pet row (or parent) without a `genes` key never removes this phone's genes, and this phone then sends them again.
- **After updating**, a phone reads each share once from the start, so genes it dropped while on the older version appear.
- **Joining in place of your own pet:** your pet's parents' photos stay, like its own photo. "Combine": if the share has no genes for the pet or a parent, yours are kept (and sent); if it has, the sharer's are used. "Use X's only": the sharer's.
- No server change.

## Deleting, backup
Deleting a pet deletes its parents' photos. Backups hold genes and parents' photos; a missing parent photo or parent pet link is dropped from the export without losing the parent's genes.
