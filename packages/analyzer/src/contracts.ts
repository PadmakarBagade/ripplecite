import { analyzeImpact, type ImpactGraphSnapshot, type ImpactWhatIfChangeType } from './impact.js';

export type ContractPrimaryStatus =
  | 'protected_item_touched'
  | 'planned_not_found'
  | 'unplanned_change'
  | 'possibly_missed'
  | 'handled';

export interface ContractItemSpec {
  role: 'planned' | 'protected' | 'predicted';
  nodeKey: string;
  changeType?: ImpactWhatIfChangeType | string | null | undefined;
}

export interface ContractReconcileResultItem {
  nodeKey: string;
  status: ContractPrimaryStatus;
  notes: string[];
  evidence: Record<string, unknown>;
}

export interface ContractReconcileOutput {
  results: ContractReconcileResultItem[];
  protectedWarnings: string[];
  blindSpots: string[];
}

export function findProtectedWarnings(
  protectedKeys: readonly string[],
  predictedKeys: readonly string[],
): string[] {
  const predictedSet = new Set(predictedKeys);
  const warnings: string[] = [];
  for (const key of protectedKeys) {
    if (predictedSet.has(key)) {
      warnings.push(
        `Protected item "${key}" is already in the predicted impact list before freezing.`,
      );
    }
  }
  return warnings;
}

/**
 * Reconciles a frozen Change Contract against base and head snapshots using
 * the exact 5-status precedence table from SPEC.md §9A:
 *   1. protected_item_touched
 *   2. planned_not_found
 *   3. unplanned_change
 *   4. possibly_missed
 *   5. handled
 *
 * Never calls a contract "safe" or "passed".
 */
export function reconcileContract(params: {
  baseGraph: ImpactGraphSnapshot;
  headGraph: ImpactGraphSnapshot;
  plannedItems: readonly ContractItemSpec[];
  protectedItems: readonly ContractItemSpec[];
  predictedItems: readonly ContractItemSpec[];
}): ContractReconcileOutput {
  const impact = analyzeImpact({
    baseGraph: params.baseGraph,
    headGraph: params.headGraph,
    maxDepth: 4,
  });

  const nonCosmeticChanged = new Set(
    impact.changedItems.filter((c) => c.changeType !== 'cosmetic_only').map((c) => c.nodeKey),
  );
  const changeByKey = new Map(impact.changedItems.map((c) => [c.nodeKey, c]));
  const behavioralTargets = new Set(
    impact.impactItems
      .filter((i) => i.findingType === 'potential_behavioral')
      .map((i) => i.targetNodeKey),
  );
  const impactedByKey = new Map(impact.impactItems.map((i) => [i.targetNodeKey, i]));

  const plannedSet = new Set(params.plannedItems.map((i) => i.nodeKey));
  const protectedSet = new Set(params.protectedItems.map((i) => i.nodeKey));
  const predictedSet = new Set(params.predictedItems.map((i) => i.nodeKey));

  const universe = new Set<string>([
    ...plannedSet,
    ...protectedSet,
    ...predictedSet,
    ...nonCosmeticChanged,
  ]);

  const results: ContractReconcileResultItem[] = [];
  const protectedWarnings: string[] = [];

  for (const key of Array.from(universe).sort()) {
    const isProtected = protectedSet.has(key);
    const isPlanned = plannedSet.has(key);
    const isPredicted = predictedSet.has(key);
    const didChange = nonCosmeticChanged.has(key);
    const hasBehavioral = behavioralTargets.has(key);
    const impactedInfo = impactedByKey.get(key);

    // Collect every applicable status in strict precedence order
    const matched: ContractPrimaryStatus[] = [];
    const notes: string[] = [];

    if (isProtected && didChange) {
      matched.push('protected_item_touched');
      notes.push(`Protected item changed (${changeByKey.get(key)?.changeType ?? 'modified'}).`);
    } else if (isProtected && impactedInfo) {
      protectedWarnings.push(
        `Protected item may be affected: ${key} (path depth ${impactedInfo.depth}, via ${impactedInfo.edgeKinds.join(' → ')}).`,
      );
      notes.push(
        `Protected item may be affected via dependency (${impactedInfo.edgeKinds.join(' → ')}).`,
      );
    }

    if (isPlanned && !didChange) {
      matched.push('planned_not_found');
      notes.push('Planned change did not appear in the diff between base and head.');
    }

    if (didChange && !isPlanned && !isPredicted) {
      matched.push('unplanned_change');
      notes.push(
        `Non-cosmetic change (${changeByKey.get(key)?.changeType ?? 'modified'}) was neither planned nor predicted.`,
      );
    }

    if (isPredicted && (!didChange || hasBehavioral)) {
      matched.push('possibly_missed');
      notes.push(
        !didChange
          ? 'Predicted item was not edited in head.'
          : 'Predicted item was edited, but a behavioral rule still matches.',
      );
    }

    if ((isPlanned || isPredicted) && didChange && !hasBehavioral) {
      matched.push('handled');
      notes.push(
        'Item was edited and no behavioral rule still matches. This does not mean the edit is correct.',
      );
    }

    if (matched.length === 0) {
      // Protected item with neither direct change nor impact — skip cluttering reconciliation table
      continue;
    }

    const primary = matched[0]!;
    if (matched.length > 1) {
      notes.push(`Additional matched statuses: ${matched.slice(1).join(', ')}.`);
    }

    results.push({
      nodeKey: key,
      status: primary,
      notes,
      evidence: {
        changeType: changeByKey.get(key)?.changeType ?? null,
        isPlanned,
        isProtected,
        isPredicted,
        behavioralMatch: hasBehavioral,
        impactPathDepth: impactedInfo?.depth ?? null,
      },
    });
  }

  const blindSpots: string[] = [...impact.limits.unresolvedItems];
  if (impact.limits.truncatedByDepth) {
    blindSpots.push(
      `Impact traversal stopped at depth ${impact.limits.maxDepth} (${impact.limits.truncatedCount} edges truncated).`,
    );
  }
  blindSpots.push('Dynamic runtime dispatch and external package internals are not analyzed.');

  return { results, protectedWarnings, blindSpots };
}

export function renderContractMarkdown(params: {
  title: string;
  version: number;
  status: string;
  goal: string | null;
  items: readonly ContractItemSpec[];
  results: readonly (ContractReconcileResultItem & { reviewNote?: string | null })[];
  protectedWarnings: readonly string[];
  blindSpots: readonly string[];
}): string {
  const lines: string[] = [
    `# Change Contract: ${params.title} (v${params.version})`,
    '',
    `**Status:** \`${params.status}\``,
    ...(params.goal ? [`**Goal:** ${params.goal}`] : []),
    '',
    '> Note: Reconciliation does not prove a change is safe or passed; it highlights differences against the frozen prediction.',
    '',
    '## Contract Items',
    '',
  ];

  for (const item of params.items) {
    lines.push(
      `- **${item.role}** \`${item.nodeKey}\`${item.changeType ? ` (${item.changeType})` : ''}`,
    );
  }

  if (params.protectedWarnings.length > 0) {
    lines.push('', '## Protected Item Warnings', '');
    for (const w of params.protectedWarnings) {
      lines.push(`- ${w}`);
    }
  }

  lines.push('', '## Reconciliation Results', '');
  if (params.results.length === 0) {
    lines.push('_Not reconciled yet._');
  } else {
    for (const r of params.results) {
      lines.push(`- **[${r.status}]** \`${r.nodeKey}\``);
      for (const n of r.notes) {
        lines.push(`  - ${n}`);
      }
      if (r.reviewNote) {
        lines.push(`  - *Reviewed, no change needed:* ${r.reviewNote}`);
      }
    }
  }

  lines.push('', '## Blind Spots', '');
  for (const b of params.blindSpots) {
    lines.push(`- ${b}`);
  }

  return lines.join('\n');
}

