import { geneLabel, sortGenes } from '../../domain/genetics';
import type { Gene, GeneLevel } from '../../domain/types';
import './genetics.css';

export const GENE_CLASS: Record<GeneLevel, string> = {
  visual: 'gene-visual',
  het: 'gene-het',
  possible_het: 'gene-possible',
};

export function GeneChips({ genes, label }: { genes: readonly Gene[]; label: string }) {
  return (
    <ul className="gene-chips" aria-label={label}>
      {sortGenes(genes).map((g) => (
        <li key={g.name} className={`gene ${GENE_CLASS[g.level]}`}>
          {geneLabel(g)}
        </li>
      ))}
    </ul>
  );
}

const LEGEND: [GeneLevel, string][] = [
  ['visual', 'Shows (visual)'],
  ['het', 'Carries (het)'],
  ['possible_het', 'Might carry'],
];

export function GeneLegend() {
  return (
    <div className="gene-legend">
      {LEGEND.map(([level, text]) => (
        <span key={level}>
          <i className={`gene-swatch ${GENE_CLASS[level]}`} aria-hidden="true" />
          {text}
        </span>
      ))}
    </div>
  );
}
