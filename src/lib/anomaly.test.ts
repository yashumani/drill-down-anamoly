import { describe, expect, it } from 'vitest';
import type { DataRow } from '../types';
import { applyPredicates, investigate } from './anomaly';

const rows: DataRow[] = [
  { region: 'West', actual: 120, target: 100 },
  { region: 'West', actual: 110, target: 100 },
  { region: 'East', actual: 90, target: 100 },
  { region: null, actual: null, target: 100 },
];

describe('anomaly engine', () => {
  it('retains signed amounts without recommending an unsupported group', () => {
    const result = investigate(rows, ['region'], 'actual', 'target');
    const score = result.dimensionScores[0];
    expect(score.categories.map((item) => item.businessImpact)).toEqual([30, -10]);
    expect(score.topCategory).toBeNull();
    expect(result.interactions).toEqual([]);
  });

  it('reports the amount without treating one row as a measure of variation', () => {
    const result = investigate([{ actual: 296.57, target: 972 }], [], 'actual', 'target');
    expect(result.businessImpact).toBeCloseTo(-675.43);
    expect(result.anomalyScore).toBe(0);
    expect(result.warnings).toContain('One valid row is insufficient to assess row-level variation.');
  });

  it('uses the supported category even if a smaller group has a larger impact', () => {
    const small = Array.from({ length: 19 }, () => ({ region: 'East', actual: 0, target: 100 }));
    const supported = Array.from({ length: 20 }, () => ({ region: 'West', actual: 101, target: 100 }));
    const result = investigate([...small, ...supported], ['region'], 'actual', 'target');
    expect(result.dimensionScores[0].topCategory?.value).toBe('West');
  });

  it('withholds reconciliation and percentages when a drill finds no rows', () => {
    const result = investigate(rows, ['region'], 'actual', 'target', [{ dimension: 'region', value: 'South' }]);
    expect(result.validRowCount).toBe(0);
    expect(result.attributionReconciles).toBe(false);
    expect(result.variancePct).toBeNull();
    expect(result.dimensionScores).toEqual([]);
    expect(result.interactions).toEqual([]);
    expect(result.warnings).toContain('No valid measure rows remain in the current scope.');
  });

  it('excludes invalid measure rows instead of silently converting them to zero', () => {
    const result = investigate(rows, ['region'], 'actual', 'target');
    expect(result.rowCount).toBe(4);
    expect(result.validRowCount).toBe(3);
    expect(result.excludedMeasureRows).toBe(1);
    expect(result.actual).toBe(320);
    expect(result.expected).toBe(300);
    expect(result.variance).toBe(20);
  });

  it('applies metric polarity to business impact', () => {
    const higherIsBetter = investigate(rows, ['region'], 'actual', 'target', [], 'higher_is_better');
    const lowerIsBetter = investigate(rows, ['region'], 'actual', 'target', [], 'lower_is_better');
    expect(higherIsBetter.businessImpact).toBe(20);
    expect(higherIsBetter.impactDirection).toBe('favorable');
    expect(lowerIsBetter.businessImpact).toBe(-20);
    expect(lowerIsBetter.impactDirection).toBe('unfavorable');
  });

  it('uses the same canonical missing label for grouping and drill filters', () => {
    const missingRows = applyPredicates(rows, [{ dimension: 'region', value: '(missing)' }]);
    expect(missingRows).toHaveLength(1);
    expect(missingRows[0]?.region).toBeNull();
  });
});
