import {
  analyzeImpact,
  findProtectedWarnings,
  reconcileContract,
  renderContractMarkdown,
  whatIfToChangedItem,
  type ImpactWhatIfChangeType,
} from '@ripplecite/analyzer';
import type {
  ContractDetailDto,
  ContractSummaryDto,
  CreateContractRequest,
  UpdateContractRequest,
} from '@ripplecite/shared';
import type {
  ContractsRepository,
  StoredContract,
  StoredContractItem,
  StoredContractResult,
} from './repository.js';

function toSummary(c: StoredContract): ContractSummaryDto {
  return {
    id: c.id,
    repositoryId: c.repositoryId,
    version: c.version,
    parentId: c.parentId,
    title: c.title,
    goal: c.goal,
    baseSnapshotId: c.baseSnapshotId,
    status: c.status,
    frozenAt: c.frozenAt ? c.frozenAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

function toDetail(
  c: StoredContract,
  items: StoredContractItem[],
  results: StoredContractResult[],
  protectedWarnings: string[] = [],
  blindSpots: string[] = [],
): ContractDetailDto {
  return {
    ...toSummary(c),
    items: items.map((i) => ({
      id: i.id,
      role: i.role,
      nodeKey: i.nodeKey,
      changeType: i.changeType,
      evidence: i.evidence,
    })),
    results: results.map((r) => ({
      id: r.id,
      contractId: r.contractId,
      headSnapshotId: r.headSnapshotId,
      nodeKey: r.nodeKey,
      status: r.status,
      notes: r.notes,
      evidence: r.evidence,
      reviewedBy: r.reviewedBy,
      reviewNote: r.reviewNote,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
    })),
    protectedWarnings,
    blindSpots,
  };
}

export interface ContractsService {
  listContracts(userId: string, repositoryId: string): Promise<ContractSummaryDto[] | null>;
  createContract(
    userId: string,
    repositoryId: string,
    input: CreateContractRequest,
  ): Promise<ContractDetailDto | { error: 'NOT_FOUND' | 'SNAPSHOT_NOT_FOUND' }>;
  getContract(userId: string, contractId: string): Promise<ContractDetailDto | null>;
  updateContract(
    userId: string,
    contractId: string,
    input: UpdateContractRequest,
  ): Promise<ContractDetailDto | { error: 'NOT_FOUND' | 'CONTRACT_FROZEN' }>;
  deleteContract(userId: string, contractId: string): Promise<boolean>;
  freezeContract(
    userId: string,
    contractId: string,
  ): Promise<ContractDetailDto | { error: 'NOT_FOUND' | 'ALREADY_FROZEN' }>;
  createNewVersion(userId: string, contractId: string): Promise<ContractDetailDto | null>;
  reconcileContract(
    userId: string,
    contractId: string,
    headSnapshotId: string,
  ): Promise<ContractDetailDto | { error: 'NOT_FOUND' | 'NOT_FROZEN' | 'SNAPSHOT_NOT_FOUND' }>;
  reviewResult(
    userId: string,
    resultId: string,
    reviewNote: string,
  ): Promise<ContractDetailDto['results'][number] | null>;
  exportContractMarkdown(userId: string, contractId: string): Promise<string | null>;
}

export function createContractsService(repo: ContractsRepository): ContractsService {
  return {
    async listContracts(userId, repositoryId) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return null;
      const list = await repo.listContracts(userId, repositoryId);
      return list.map(toSummary);
    },

    async createContract(userId, repositoryId, input) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return { error: 'NOT_FOUND' };
      const snap = await repo.getSnapshotMeta(repositoryId, input.baseSnapshotId);
      if (!snap) return { error: 'SNAPSHOT_NOT_FOUND' };

      const created = await repo.createContract({
        repositoryId,
        userId,
        version: 1,
        parentId: null,
        title: input.title,
        goal: input.goal ?? null,
        baseSnapshotId: input.baseSnapshotId,
        items: input.items.map((item) => ({
          role: item.role,
          nodeKey: item.nodeKey,
          changeType: item.changeType ?? null,
          evidence: {},
        })),
      });

      return toDetail(created.contract, created.items, []);
    },

    async getContract(userId, contractId) {
      const found = await repo.getContractForUser(userId, contractId);
      if (!found) return null;
      const protectedKeys = found.items.filter((i) => i.role === 'protected').map((i) => i.nodeKey);
      const predictedKeys = found.items.filter((i) => i.role === 'predicted').map((i) => i.nodeKey);
      const warnings = findProtectedWarnings(protectedKeys, predictedKeys);
      return toDetail(found.contract, found.items, found.results, warnings);
    },

    async updateContract(userId, contractId, input) {
      const found = await repo.getContractForUser(userId, contractId);
      if (!found) return { error: 'NOT_FOUND' };
      if (found.contract.status === 'frozen') return { error: 'CONTRACT_FROZEN' };

      const updated = await repo.updateDraftContract(contractId, {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.goal !== undefined ? { goal: input.goal } : {}),
        ...(input.items
          ? {
              items: input.items.map((item) => ({
                role: item.role,
                nodeKey: item.nodeKey,
                changeType: item.changeType ?? null,
                evidence: {},
              })),
            }
          : {}),
      });

      return toDetail(updated.contract, updated.items, found.results);
    },

    async deleteContract(userId, contractId) {
      const found = await repo.getContractForUser(userId, contractId);
      if (!found) return false;
      await repo.deleteContract(contractId);
      return true;
    },

    async freezeContract(userId, contractId) {
      const found = await repo.getContractForUser(userId, contractId);
      if (!found) return { error: 'NOT_FOUND' };
      if (found.contract.status === 'frozen') return { error: 'ALREADY_FROZEN' };

      const baseGraph = await repo.loadSnapshotGraph(found.contract.baseSnapshotId);
      const planned = found.items.filter((i) => i.role === 'planned');
      const changedItems = planned.map((p) =>
        whatIfToChangedItem(
          baseGraph,
          p.nodeKey,
          (p.changeType ?? 'body') as ImpactWhatIfChangeType,
        ),
      );
      const impact = analyzeImpact({ baseGraph, changedItems, maxDepth: 4 });

      const predicted = impact.impactItems.map((i) => ({
        nodeKey: i.targetNodeKey,
        evidence: {
          findingType: i.findingType,
          confidence: i.confidence,
          depth: i.depth,
          reason: i.reason,
        },
      }));

      await repo.freezeContract(contractId, predicted);
      const refreshed = await repo.getContractForUser(userId, contractId);
      const protectedKeys = found.items.filter((i) => i.role === 'protected').map((i) => i.nodeKey);
      const warnings = findProtectedWarnings(
        protectedKeys,
        predicted.map((p) => p.nodeKey),
      );
      return toDetail(refreshed!.contract, refreshed!.items, refreshed!.results, warnings);
    },

    async createNewVersion(userId, contractId) {
      const found = await repo.getContractForUser(userId, contractId);
      if (!found) return null;
      const created = await repo.createContract({
        repositoryId: found.contract.repositoryId,
        userId,
        version: found.contract.version + 1,
        parentId: found.contract.id,
        title: found.contract.title,
        goal: found.contract.goal,
        baseSnapshotId: found.contract.baseSnapshotId,
        items: found.items
          .filter((i) => i.role === 'planned' || i.role === 'protected')
          .map((i) => ({
            role: i.role,
            nodeKey: i.nodeKey,
            changeType: i.changeType,
            evidence: i.evidence,
          })),
      });
      return toDetail(created.contract, created.items, []);
    },

    async reconcileContract(userId, contractId, headSnapshotId) {
      const found = await repo.getContractForUser(userId, contractId);
      if (!found) return { error: 'NOT_FOUND' };
      if (found.contract.status !== 'frozen') return { error: 'NOT_FROZEN' };

      const headMeta = await repo.getSnapshotMeta(found.contract.repositoryId, headSnapshotId);
      if (!headMeta) return { error: 'SNAPSHOT_NOT_FOUND' };

      const [baseGraph, headGraph] = await Promise.all([
        repo.loadSnapshotGraph(found.contract.baseSnapshotId),
        repo.loadSnapshotGraph(headSnapshotId),
      ]);

      const reconciled = reconcileContract({
        baseGraph,
        headGraph,
        plannedItems: found.items.filter((i) => i.role === 'planned'),
        protectedItems: found.items.filter((i) => i.role === 'protected'),
        predictedItems: found.items.filter((i) => i.role === 'predicted'),
      });

      const savedResults = await repo.replaceResults(
        contractId,
        headSnapshotId,
        reconciled.results,
      );
      return toDetail(
        found.contract,
        found.items,
        savedResults,
        reconciled.protectedWarnings,
        reconciled.blindSpots,
      );
    },

    async reviewResult(userId, resultId, reviewNote) {
      const updated = await repo.reviewResult(userId, resultId, reviewNote);
      if (!updated) return null;
      return {
        id: updated.id,
        contractId: updated.contractId,
        headSnapshotId: updated.headSnapshotId,
        nodeKey: updated.nodeKey,
        status: updated.status,
        notes: updated.notes,
        evidence: updated.evidence,
        reviewedBy: updated.reviewedBy,
        reviewNote: updated.reviewNote,
        reviewedAt: updated.reviewedAt ? updated.reviewedAt.toISOString() : null,
      };
    },

    async exportContractMarkdown(userId, contractId) {
      const detail = await this.getContract(userId, contractId);
      if (!detail) return null;
      return renderContractMarkdown({
        title: detail.title,
        version: detail.version,
        status: detail.status,
        goal: detail.goal,
        items: detail.items,
        results: detail.results.map((r) => ({
          nodeKey: r.nodeKey,
          status: r.status,
          notes: r.notes,
          evidence: r.evidence,
          reviewNote: r.reviewNote,
        })),
        protectedWarnings: detail.protectedWarnings,
        blindSpots: detail.blindSpots,
      });
    },
  };
}
