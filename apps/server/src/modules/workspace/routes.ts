import { Router, type Request, type RequestHandler, type Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import {
  analyzeCodeInsights,
  generateDocumentFromGraph,
  type GeneratedDocType,
  type ImpactGraphSnapshot,
  type InsightsInputFile,
} from '@ripplecite/analyzer';
import {
  createDocumentRequestSchema,
  dismissFindingRequestSchema,
  updateDocumentRequestSchema,
  type ApiErrorResponse,
  type DocumentDetail,
  type DocumentSummary,
  type InsightsSummary,
} from '@ripplecite/shared';
import type { Database } from '../../db/client.js';
import {
  blobs,
  documents,
  documentVersions,
  files,
  findings,
  graphEdges,
  graphNodes,
  repositories,
} from '../../db/schema/index.js';

export interface WorkspaceService {
  listDocuments(userId: string, repositoryId: string): Promise<DocumentSummary[] | null>;
  generateDocument(
    userId: string,
    repositoryId: string,
    type: GeneratedDocType,
    title?: string,
    confirmOverwrite?: boolean,
  ): Promise<DocumentDetail | { error: 'NOT_FOUND' | 'NO_SNAPSHOT' | 'DOC_EDITED_BY_USER' }>;
  getDocument(userId: string, documentId: string): Promise<DocumentDetail | null>;
  updateDocument(
    userId: string,
    documentId: string,
    content: string,
    title?: string,
  ): Promise<DocumentDetail | null>;
  deleteDocument(userId: string, documentId: string): Promise<boolean>;
  getInsights(userId: string, repositoryId: string): Promise<InsightsSummary | null>;
  setFindingDismissed(
    userId: string,
    findingId: string,
    dismissed: boolean,
  ): Promise<{ id: string; dismissedAt: string | null } | null>;
}

async function loadSnapshotFilesAndGraph(
  db: Database,
  snapshotId: string,
): Promise<{ files: InsightsInputFile[]; graph: ImpactGraphSnapshot }> {
  const fileRows = await db
    .select({
      id: files.id,
      path: files.path,
      language: files.language,
      lines: files.lines,
      content: blobs.content,
    })
    .from(files)
    .leftJoin(blobs, eq(blobs.id, files.blobId))
    .where(eq(files.snapshotId, snapshotId));

  const pathByFileId = new Map(fileRows.map((f) => [f.id, f.path]));
  const nodeRows = await db.select().from(graphNodes).where(eq(graphNodes.snapshotId, snapshotId));
  const keyById = new Map(nodeRows.map((n) => [n.id, n.stableKey]));
  const edgeRows = await db.select().from(graphEdges).where(eq(graphEdges.snapshotId, snapshotId));

  return {
    files: fileRows.map((f) => ({
      path: f.path,
      language: f.language,
      lines: f.lines,
      content: f.content ?? '',
    })),
    graph: {
      nodes: nodeRows.map((n) => ({
        stableKey: n.stableKey,
        kind: n.kind,
        label: n.label,
        layer: n.layer,
        filePath: n.fileId ? (pathByFileId.get(n.fileId) ?? null) : null,
      })),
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
    },
  };
}

export function createDrizzleWorkspaceService(db: Database): WorkspaceService {
  return {
    async listDocuments(userId, repositoryId) {
      const [repo] = await db
        .select({ id: repositories.id })
        .from(repositories)
        .where(and(eq(repositories.id, repositoryId), eq(repositories.userId, userId)))
        .limit(1);
      if (!repo) return null;

      const rows = await db
        .select()
        .from(documents)
        .where(eq(documents.repositoryId, repositoryId))
        .orderBy(desc(documents.updatedAt));
      return rows.map((r) => ({
        id: r.id,
        repositoryId: r.repositoryId,
        type: r.type as GeneratedDocType,
        title: r.title,
        snapshotId: r.snapshotId,
        editedByUser: r.editedByUser,
        updatedAt: r.updatedAt.toISOString(),
      }));
    },

    async generateDocument(userId, repositoryId, type, title, confirmOverwrite) {
      const [repo] = await db
        .select()
        .from(repositories)
        .where(and(eq(repositories.id, repositoryId), eq(repositories.userId, userId)))
        .limit(1);
      if (!repo) return { error: 'NOT_FOUND' };
      if (!repo.currentSnapshotId) return { error: 'NO_SNAPSHOT' };

      const [existing] = await db
        .select()
        .from(documents)
        .where(and(eq(documents.repositoryId, repositoryId), eq(documents.type, type)))
        .limit(1);
      if (existing?.editedByUser && !confirmOverwrite) {
        return { error: 'DOC_EDITED_BY_USER' };
      }

      const { files: inputFiles, graph } = await loadSnapshotFilesAndGraph(
        db,
        repo.currentSnapshotId,
      );
      const insights = analyzeCodeInsights(inputFiles, graph);
      const content = generateDocumentFromGraph({
        type,
        repositoryName: repo.fullName,
        files: inputFiles,
        graph,
        insights,
      });

      const docTitle = title ?? type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

      let docId: string;
      let nextVersion = 1;
      if (existing) {
        docId = existing.id;
        const versions = await db
          .select({ version: documentVersions.version })
          .from(documentVersions)
          .where(eq(documentVersions.documentId, existing.id))
          .orderBy(desc(documentVersions.version))
          .limit(1);
        nextVersion = (versions[0]?.version ?? 0) + 1;
        await db
          .update(documents)
          .set({
            title: docTitle,
            content,
            snapshotId: repo.currentSnapshotId,
            editedByUser: false,
            updatedAt: new Date(),
          })
          .where(eq(documents.id, existing.id));
      } else {
        const [inserted] = await db
          .insert(documents)
          .values({
            repositoryId,
            type,
            title: docTitle,
            snapshotId: repo.currentSnapshotId,
            content,
            editedByUser: false,
          })
          .returning();
        docId = inserted!.id;
      }

      await db.insert(documentVersions).values({
        documentId: docId,
        version: nextVersion,
        content,
        editedByUser: false,
      });

      const detail = await this.getDocument(userId, docId);
      return detail!;
    },

    async getDocument(userId, documentId) {
      const [row] = await db
        .select({ doc: documents })
        .from(documents)
        .innerJoin(repositories, eq(repositories.id, documents.repositoryId))
        .where(and(eq(documents.id, documentId), eq(repositories.userId, userId)))
        .limit(1);
      if (!row) return null;

      const versions = await db
        .select()
        .from(documentVersions)
        .where(eq(documentVersions.documentId, documentId))
        .orderBy(desc(documentVersions.version));

      return {
        id: row.doc.id,
        repositoryId: row.doc.repositoryId,
        type: row.doc.type as GeneratedDocType,
        title: row.doc.title,
        snapshotId: row.doc.snapshotId,
        editedByUser: row.doc.editedByUser,
        updatedAt: row.doc.updatedAt.toISOString(),
        content: row.doc.content,
        versions: versions.map((v) => ({
          id: v.id,
          version: v.version,
          content: v.content,
          editedByUser: v.editedByUser,
          createdAt: v.createdAt.toISOString(),
        })),
      };
    },

    async updateDocument(userId, documentId, content, title) {
      const existing = await this.getDocument(userId, documentId);
      if (!existing) return null;

      const nextVersion = (existing.versions[0]?.version ?? 0) + 1;
      await db
        .update(documents)
        .set({
          ...(title !== undefined ? { title } : {}),
          content,
          editedByUser: true,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, documentId));
      await db.insert(documentVersions).values({
        documentId,
        version: nextVersion,
        content,
        editedByUser: true,
      });

      return this.getDocument(userId, documentId);
    },

    async deleteDocument(userId, documentId) {
      const existing = await this.getDocument(userId, documentId);
      if (!existing) return false;
      await db.delete(documents).where(eq(documents.id, documentId));
      return true;
    },

    async getInsights(userId, repositoryId) {
      const [repo] = await db
        .select({ currentSnapshotId: repositories.currentSnapshotId })
        .from(repositories)
        .where(and(eq(repositories.id, repositoryId), eq(repositories.userId, userId)))
        .limit(1);
      if (!repo) return null;
      if (!repo.currentSnapshotId) {
        return {
          snapshotId: null,
          languages: [],
          frameworks: [],
          circularDependencies: [],
          mostDependedOn: [],
          todoCount: 0,
          duplicateBlockCount: 0,
          healthFormula:
            'health = clamp(0, 100, 100 - 8×mediumHeuristicFindings - 2×lowHeuristicFindings). Heuristic indicator only.',
          healthScore: 100,
          findings: [],
        };
      }

      const { files: inputFiles, graph } = await loadSnapshotFilesAndGraph(
        db,
        repo.currentSnapshotId,
      );
      const analysis = analyzeCodeInsights(inputFiles, graph);

      let storedFindings = await db
        .select()
        .from(findings)
        .where(eq(findings.snapshotId, repo.currentSnapshotId));

      if (storedFindings.length === 0 && analysis.findings.length > 0) {
        storedFindings = await db
          .insert(findings)
          .values(
            analysis.findings.map((f) => ({
              snapshotId: repo.currentSnapshotId!,
              rule: f.rule,
              severity: f.severity,
              path: f.path,
              startLine: f.startLine,
              endLine: f.endLine,
              message: f.message,
              rationale: f.rationale,
            })),
          )
          .returning();
      }

      return {
        snapshotId: repo.currentSnapshotId,
        languages: analysis.languages,
        frameworks: analysis.frameworks,
        circularDependencies: analysis.circularDependencies,
        mostDependedOn: analysis.mostDependedOn,
        todoCount: analysis.todoCount,
        duplicateBlockCount: analysis.duplicateBlockCount,
        healthFormula: analysis.healthFormula,
        healthScore: analysis.healthScore,
        findings: storedFindings.map((f) => ({
          id: f.id,
          rule: f.rule,
          severity: f.severity as 'info' | 'low' | 'medium' | 'high',
          path: f.path,
          startLine: f.startLine,
          endLine: f.endLine,
          message: f.message,
          rationale: f.rationale,
          heuristic: true,
          dismissedAt: f.dismissedAt ? f.dismissedAt.toISOString() : null,
        })),
      };
    },

    async setFindingDismissed(userId, findingId, dismissed) {
      const [owned] = await db
        .select({ id: findings.id })
        .from(findings)
        .innerJoin(repositories, eq(repositories.currentSnapshotId, findings.snapshotId))
        .where(and(eq(findings.id, findingId), eq(repositories.userId, userId)))
        .limit(1);
      if (!owned) return null;

      const [updated] = await db
        .update(findings)
        .set({ dismissedAt: dismissed ? new Date() : null })
        .where(eq(findings.id, findingId))
        .returning({ id: findings.id, dismissedAt: findings.dismissedAt });
      if (!updated) return null;
      return {
        id: updated.id,
        dismissedAt: updated.dismissedAt ? updated.dismissedAt.toISOString() : null,
      };
    },
  };
}

function sendError(res: Response, req: Request, status: number, code: string, message: string) {
  const body: ApiErrorResponse = { error: { code, message, requestId: req.requestId } };
  res.status(status).json(body);
}

export function createWorkspaceRoutes({
  workspaceService,
  requireAuth,
}: {
  workspaceService: WorkspaceService | null;
  requireAuth: RequestHandler;
}) {
  const router = Router();

  router.get('/repositories/:id/documents', requireAuth, async (req, res, next) => {
    try {
      if (!workspaceService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const docs = await workspaceService.listDocuments(req.authUser!.id, String(req.params.id));
      if (!docs) {
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(200).json({ documents: docs });
    } catch (err) {
      next(err);
    }
  });

  router.post('/repositories/:id/documents', requireAuth, async (req, res, next) => {
    try {
      if (!workspaceService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const parsed = createDocumentRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(
          res,
          req,
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid input',
        );
        return;
      }
      const result = await workspaceService.generateDocument(
        req.authUser!.id,
        String(req.params.id),
        parsed.data.type,
        parsed.data.title,
        parsed.data.confirmOverwrite,
      );
      if ('error' in result) {
        if (result.error === 'DOC_EDITED_BY_USER') {
          sendError(
            res,
            req,
            409,
            'DOC_EDITED_BY_USER',
            'This document has user edits. Pass confirmOverwrite=true to regenerate.',
          );
          return;
        }
        if (result.error === 'NO_SNAPSHOT') {
          sendError(res, req, 409, 'NO_SNAPSHOT', 'Repository has no published snapshot yet.');
          return;
        }
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/documents/:id', requireAuth, async (req, res, next) => {
    try {
      if (!workspaceService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const doc = await workspaceService.getDocument(req.authUser!.id, String(req.params.id));
      if (!doc) {
        sendError(res, req, 404, 'NOT_FOUND', 'Document not found');
        return;
      }
      res.status(200).json(doc);
    } catch (err) {
      next(err);
    }
  });

  router.put('/documents/:id', requireAuth, async (req, res, next) => {
    try {
      if (!workspaceService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const parsed = updateDocumentRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(
          res,
          req,
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid input',
        );
        return;
      }
      const updated = await workspaceService.updateDocument(
        req.authUser!.id,
        String(req.params.id),
        parsed.data.content,
        parsed.data.title,
      );
      if (!updated) {
        sendError(res, req, 404, 'NOT_FOUND', 'Document not found');
        return;
      }
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/documents/:id', requireAuth, async (req, res, next) => {
    try {
      if (!workspaceService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const ok = await workspaceService.deleteDocument(req.authUser!.id, String(req.params.id));
      if (!ok) {
        sendError(res, req, 404, 'NOT_FOUND', 'Document not found');
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.get('/documents/:id/export', requireAuth, async (req, res, next) => {
    try {
      if (!workspaceService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const doc = await workspaceService.getDocument(req.authUser!.id, String(req.params.id));
      if (!doc) {
        sendError(res, req, 404, 'NOT_FOUND', 'Document not found');
        return;
      }
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="ripplecite-${doc.type}.md"`);
      res.status(200).send(doc.content);
    } catch (err) {
      next(err);
    }
  });

  router.get('/repositories/:id/insights', requireAuth, async (req, res, next) => {
    try {
      if (!workspaceService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const insights = await workspaceService.getInsights(req.authUser!.id, String(req.params.id));
      if (!insights) {
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(200).json(insights);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/findings/:id', requireAuth, async (req, res, next) => {
    try {
      if (!workspaceService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const parsed = dismissFindingRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(
          res,
          req,
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid input',
        );
        return;
      }
      const updated = await workspaceService.setFindingDismissed(
        req.authUser!.id,
        String(req.params.id),
        parsed.data.dismissed,
      );
      if (!updated) {
        sendError(res, req, 404, 'NOT_FOUND', 'Finding not found');
        return;
      }
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
