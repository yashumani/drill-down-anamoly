import { describe, expect, it } from 'vitest';
import { createSampleData } from '../data/sampleData';
import { investigate } from './anomaly';
import { profileFields } from './profile';
import { filterRowsByTimeWindow } from './timeWindow';
import { createDatasetSession, hashDataRows } from './datasetSession';
import { normalizeFinanceDataRows } from './financeDataContract';
import type { DataRow } from '../types';

describe('dataset session', () => {
  it('keeps the Finance sample on Actual vs Target when reselected in Quick Answer', () => {
    const rows = createSampleData();
    const { defaults, qualityReport, metricDefinition } = createDatasetSession({
      rows, source: { kind: 'embedded', name: 'Finance sample' },
    });
    expect(defaults).toMatchObject({ actualKey: 'actual', expectedKey: 'target' });
    expect(metricDefinition).toMatchObject({ actualField: 'actual', comparisonField: 'target' });
    const numeric = profileFields(rows).filter((field) => field.kind === 'numeric').map((field) => field.name);
    expect(numeric).toEqual(expect.arrayContaining(['actual', 'target']));
    expect(qualityReport.identifierCandidates).toContain('recordId');

    const scope = filterRowsByTimeWindow(rows, 'month', '15m');
    const result = investigate(scope, ['productFamily'], defaults.actualKey, defaults.expectedKey);
    expect(result.validRowCount).toBe(997);
    expect(result.actual).toBeCloseTo(1102312.66);
    expect(result.expected).toBe(1123276);
    expect(result.businessImpact).toBeCloseTo(-20963.34);
    const drivers = result.dimensionScores[0].categories;
    expect(Object.fromEntries(drivers.map((d) => [d.value, Math.round(d.businessImpact * 100)]))).toEqual({
      Device: -3198169, Fiber: 1083917, Accessories: 20633, Wireless: -2715,
    });
    expect(drivers.reduce((sum, d) => sum + d.businessImpact, 0)).toBeCloseTo(result.businessImpact);
  });

  it('keeps unique numeric finance measures while excluding identifiers and nonnumeric fields', () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      actual: i + 0.25, target: i + 1, account_id: i % 10, serial: i, budget: 'code-' + i, plan: 4,
    }));
    const { qualityReport } = createDatasetSession({ rows, source: { kind: 'upload', name: 'synthetic.csv' } });
    expect(qualityReport.measureCandidates.sort()).toEqual(['actual', 'target']);
    const ids = profileFields(rows).filter((field) => field.kind === 'identifier').map((field) => field.name);
    expect(ids.sort()).toEqual(['account_id', 'budget', 'serial']);
    expect(qualityReport.identifierCandidates.sort()).toEqual(ids);
  });

  it('does not treat hyphenated record IDs as partial dates', () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({
      record_id: 'R-' + i, month: '2026-0' + (1 + Math.floor(i / 10)),
      actual: i + 110, target: i + 100, region: i % 2 ? 'West' : 'East', channel: i % 3 ? 'Web' : 'Store',
    }));
    const { qualityReport, timeCandidates } = createDatasetSession({
      rows, source: { kind: 'upload', name: 'synthetic.csv' },
    });
    expect(qualityReport.analysisReady).toBe(true);
    expect(qualityReport.columns.find((column) => column.name === 'record_id')?.date).toBeUndefined();
    expect(timeCandidates.map((item) => item.field)).toEqual(['month']);
  });

  it('preserves finance contract evidence and deterministic content identity', () => {
    const raw: DataRow[] = [{
      period_date: '2025-01-31',
      actual_value: 120,
      plan_value: 100,
      metric_id: 'REV',
      metric_name: 'Revenue',
      metric_definition: 'Recognized revenue.',
      metric_owner: 'FP&A',
      metric_certification: 'certified',
      aggregation_method: 'sum',
      metric_polarity: 'higher_is_better',
      dim_region: 'West',
    }];
    const normalized = normalizeFinanceDataRows(raw);
    const session = createDatasetSession({
      rows: normalized.rows,
      source: { kind: 'upload', name: 'revenue.csv' },
      contractReport: normalized.report,
    });
    expect(session.contractReport.detected).toBe(true);
    expect(session.metricDefinition.metricId).toBe('REV');
    expect(session.contentHash).toBe(hashDataRows(normalized.rows));
    expect(session.sessionId).toContain(session.contentHash);
  });
});
