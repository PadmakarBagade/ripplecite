import { and, desc, eq } from 'drizzle-orm';
import type { ContractResultStatus, ContractStatus } from '@ripplecite/shared';
import type { ImpactGraphSnapshot } from '@ripplecite/analyzer';
import type { Database } from '../../db/client.js';
import {
  blobs,
  changeContracts,
  contractItems,
  contractResults,
  files,
  graphEdges,
  graphNodes,
  repositories,
  snapshots,
  symbols,
} from '../../db/schema/index.js';

export interface StoredContract {
  id: string;
  repositoryId: string;
  userId: string;
  version: number;
  parentId: string | null;
  title: string;
  goal: string | null;
  baseSnapshotId: string;
  status: ContractStatus;
  frozenAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredContractItem {
  id: string;
  contractId: string;
  role: 'planned' | 'protected' | 'predicted';
  nodeKey: string;
  changeType: string | null;
  evidence: Record<string, unknown>;
}

export interface StoredContractResult {
  id: string;
  contractId: string;
  headSnapshotId: string;
  nodeKey: string;
  status: ContractResultStatus;
  notes: string[];
  evidence: Record<string, unknown>;
  reviewedBy: string | null;
  reviewNote: string | null;
  reviewedAt: Date | null;
}

export interface ContractsRepository {
  getRepositoryForUser(userId: string, repositoryId: string): Promise<{ id: string } | null>;
  getSnapshotMeta(repositoryId: string, snapshotId: string): Promise<{ id: string } | null>;
  loadSnapshotGraph(snapshotId: string): Promise<ImpactGraphSnapshot>;
  createContract(input: {
    repositoryId: string;
    userId: string;
    version: number;
    parentId: string | null;
    title: string;
    goal: string | null;
    baseSnapshotId: string;
    items: Array<{
      role: 'planned' | 'protected' | 'predicted';
      nodeKey: string;
      changeType: string | null;
      evidence: Record<string, unknown>;
    }>;
  }): Promise<{ contract: StoredContract; items: StoredContractItem[] }>;
  listContracts(userId: string, repositoryId: string): Promise<StoredContract[]>;
  getContractForUser(
    userId: string,
    contractId: string,
  ): Promise<{
    contract: StoredContract;
    items: StoredContractItem[];
    results: StoredContractResult[];
  } | null>;
  updateDraftContract(
    contractId: string,
    input: {
      title?: string;
      goal?: string | null;
      items?: Array<{
        role: 'planned' | 'protected';
        nodeKey: string;
        changeType: string | null;
        evidence: Record<string, unknown>;
      }>;
    },
  ): Promise<{ contract: StoredContract; items: StoredContractItem[] }>;
  deleteContract(contractId: string): Promise<void>;
  freezeContract(
    contractId: string,
    predictedItems: Array<{
      nodeKey: string;
      evidence: Record<string, unknown>;
    }>,
  ): Promise<StoredContract>;
  replaceResults(
    contractId: string,
    headSnapshotId: string,
    results: Array<{
      nodeKey: string;
      status: ContractResultStatus;
      notes: string[];
      evidence: Record<string, unknown>;
    }>,
  ): Promise<StoredContractResult[]>;
  reviewResult(
    userId: string,
    resultId: string,
    reviewNote: string,
  ): Promise<StoredContractResult | null>;
}

export function createDrizzleContractsRepository(db: Database): ContractsRepository {
  return {
    async getRepositoryForUser(userId, repositoryId) {
      const [row] = await db
        .select({ id: repositories.id })
        .from(repositories)
        .where(and(eq(repositories.id, repositoryId), eq(repositories.userId, userId)))
        .limit(1);
      return row ?? null;
    },

    async getSnapshotMeta(repositoryId, snapshotId) {
      const [row] = await db
        .select({ id: snapshots.id })
        .from(snapshots)
        .where(and(eq(snapshots.id, snapshotId), eq(snapshots.repositoryId, repositoryId)))
        .limit(1);
      return row ?? null;
    },

    async loadSnapshotGraph(snapshotId) {
      const fileRows = await db
        .select({ id: files.id, path: files.path, content: blobs.content })
        .from(files)
        .leftJoin(blobs, eq(blobs.id, files.blobId))
        .where(eq(files.snapshotId, snapshotId));
      const pathByFileId = new Map(fileRows.map((f) => [f.id, f.path]));
      const fileContents: Record<string, string> = {};
      for (const f of fileRows) {
        if (f.content !== null) fileContents[f.path] = f.content;
      }

      const symRows = await db.select().from(symbols).where(eq(symbols.snapshotId, snapshotId));
      const symById = new Map(symRows.map((s) => [s.id, s]));

      const nodeRows = await db
        .select()
        .from(graphNodes)
        .where(eq(graphNodes.snapshotId, snapshotId));
      const keyById = new Map(nodeRows.map((n) => [n.id, n.stableKey]));

      const edgeRows = await db
        .select()
        .from(graphEdges)
        .where(eq(graphEdges.snapshotId, snapshotId));

      return {
        nodes: nodeRows.map((n) => {
          const sym = n.symbolId ? symById.get(n.symbolId) : undefined;
          return {
            stableKey: n.stableKey,
            kind: n.kind,
            label: n.label,
            layer: n.layer,
            filePath: n.fileId ? (pathByFileId.get(n.fileId) ?? null) : null,
            symbolName: sym?.name ?? n.label,
            signature: sym?.signature ?? null,
            exported: sym?.exported ?? false,
            startLine: sym?.startLine ?? null,
            endLine: sym?.endLine ?? null,
          };
        }),
        edges: edgeRows
          .map((e) => {
            const sourceKey = keyById.get(e.sourceId);
            const targetKey = keyById.get(e.targetId);
            if (!sourceKey || !targetKey) return null;
            return {
              sourceKey,
              targetKey,
              kind: e.kind,
              confidence: e.confidence as ImpactGraphSnapshot['edges'][number]['confidence'],
              evidenceFilePath: e.evidenceFileId
                ? (pathByFileId.get(e.evidenceFileId) ?? null)
                : null,
              startLine: e.startLine,
              endLine: e.endLine,
            };
          })
          .filter((e): e is NonNullable<typeof e> => e !== null),
        fileContents,
      };
    },

    async createContract(input) {
      const [row] = await db
        .insert(changeContracts)
        .values({
          repositoryId: input.repositoryId,
          userId: input.userId,
          version: input.version,
          parentId: input.parentId,
          title: input.title,
          goal: input.goal,
          baseSnapshotId: input.baseSnapshotId,
          status: 'draft',
        })
        .returning();

      const insertedItems =
        input.items.length > 0
          ? await db
              .insert(contractItems)
              .values(
                input.items.map((item) => ({
                  contractId: row!.id,
                  role: item.role,
                  nodeKey: item.nodeKey,
                  changeType: item.changeType,
                  evidence: item.evidence,
                })),
              )
              .returning()
          : [];

      return {
        contract: {
          ...row!,
          status: row!.status as ContractStatus,
        },
        items: insertedItems.map((i) => ({
          id: i.id,
          contractId: i.contractId,
          role: i.role as StoredContractItem['role'],
          nodeKey: i.nodeKey,
          changeType: i.changeType,
          evidence: i.evidence,
        })),
      };
    },

    async listContracts(userId, repositoryId) {
      const rows = await db
        .select()
        .from(changeContracts)
        .where(
          and(eq(changeContracts.repositoryId, repositoryId), eq(changeContracts.userId, userId)),
        )
        .orderBy(desc(changeContracts.createdAt));
      return rows.map((r) => ({ ...r, status: r.status as ContractStatus }));
    },

    async getContractForUser(userId, contractId) {
      const [row] = await db
        .select()
        .from(changeContracts)
        .where(and(eq(changeContracts.id, contractId), eq(changeContracts.userId, userId)))
        .limit(1);
      if (!row) return null;

      const items = await db
        .select()
        .from(contractItems)
        .where(eq(contractItems.contractId, contractId));
      const results = await db
        .select()
        .from(contractResults)
        .where(eq(contractResults.contractId, contractId));

      return {
        contract: { ...row, status: row.status as ContractStatus },
        items: items.map((i) => ({
          id: i.id,
          contractId: i.contractId,
          role: i.role as StoredContractItem['role'],
          nodeKey: i.nodeKey,
          changeType: i.changeType,
          evidence: i.evidence,
        })),
        results: results.map((r) => ({
          id: r.id,
          contractId: r.contractId,
          headSnapshotId: r.headSnapshotId,
          nodeKey: r.nodeKey,
          status: r.status as ContractResultStatus,
          notes: r.notes,
          evidence: r.evidence,
          reviewedBy: r.reviewedBy,
          reviewNote: r.reviewNote,
          reviewedAt: r.reviewedAt,
        })),
      };
    },

    async updateDraftContract(contractId, input) {
      const [row] = await db
        .update(changeContracts)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.goal !== undefined ? { goal: input.goal } : {}),
          updatedAt: new Date(),
        })
        .where(eq(changeContracts.id, contractId))
        .returning();

      if (input.items) {
        await db.delete(contractItems).where(eq(contractItems.contractId, contractId));
        if (input.items.length > 0) {
          await db.insert(contractItems).values(
            input.items.map((item) => ({
              contractId,
              role: item.role,
              nodeKey: item.nodeKey,
              changeType: item.changeType,
              evidence: item.evidence,
            })),
          );
        }
      }

      const items = await db
        .select()
        .from(contractItems)
        .where(eq(contractItems.contractId, contractId));

      return {
        contract: { ...row!, status: row!.status as ContractStatus },
        items: items.map((i) => ({
          id: i.id,
          contractId: i.contractId,
          role: i.role as StoredContractItem['role'],
          nodeKey: i.nodeKey,
          changeType: i.changeType,
          evidence: i.evidence,
        })),
      };
    },

    async deleteContract(contractId) {
      await db.delete(changeContracts).where(eq(changeContracts.id, contractId));
    },

    async freezeContract(contractId, predictedItems) {
      const now = new Date();
      const [row] = await db
        .update(changeContracts)
        .set({ status: 'frozen', frozenAt: now, updatedAt: now })
        .where(eq(changeContracts.id, contractId))
        .returning();

      if (predictedItems.length > 0) {
        await db.insert(contractItems).values(
          predictedItems.map((p) => ({
            contractId,
            role: 'predicted',
            nodeKey: p.nodeKey,
            changeType: null,
            evidence: p.evidence,
          })),
        );
      }

      return { ...row!, status: row!.status as ContractStatus };
    },

    async replaceResults(contractId, headSnapshotId, results) {
      await db.delete(contractResults).where(eq(contractResults.contractId, contractId));
      if (results.length === 0) return [];
      const rows = await db
        .insert(contractResults)
        .values(
          results.map((r) => ({
            contractId,
            headSnapshotId,
            nodeKey: r.nodeKey,
            status: r.status,
            notes: r.notes,
            evidence: r.evidence,
          })),
        )
        .returning();

      return rows.map((r) => ({
        id: r.id,
        contractId: r.contractId,
        headSnapshotId: r.headSnapshotId,
        nodeKey: r.nodeKey,
        status: r.status as ContractResultStatus,
        notes: r.notes,
        evidence: r.evidence,
        reviewedBy: r.reviewedBy,
        reviewNote: r.reviewNote,
        reviewedAt: r.reviewedAt,
      }));
    },

    async reviewResult(userId, resultId, reviewNote) {
      const [owned] = await db
        .select({ id: contractResults.id })
        .from(contractResults)
        .innerJoin(changeContracts, eq(changeContracts.id, contractResults.contractId))
        .where(and(eq(contractResults.id, resultId), eq(changeContracts.userId, userId)))
        .limit(1);
      if (!owned) return null;

      const [updated] = await db
        .update(contractResults)
        .set({ reviewedBy: userId, reviewNote, reviewedAt: new Date() })
        .where(eq(contractResults.id, resultId))
        .returning();

      return {
        id: updated!.id,
        contractId: updated!.contractId,
        headSnapshotId: updated!.headSnapshotId,
        nodeKey: updated!.nodeKey,
        status: updated!.status as ContractResultStatus,
        notes: updated!.notes,
        evidence: updated!.evidence,
        reviewedBy: updated!.reviewedBy,
        reviewNote: updated!.reviewNote,
        reviewedAt: updated!.reviewedAt,
      };
    },
  };
}

