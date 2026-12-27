import { Router, type Request, type RequestHandler, type Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import {
  aiStatusResponseSchema,
  createConversationRequestSchema,
  postMessageRequestSchema,
  renameConversationRequestSchema,
  type ApiErrorResponse,
} from '@ripplecite/shared';
import type { Database } from '../../db/client.js';
import { conversations, messages, repositories } from '../../db/schema/index.js';

export interface AiConfig {
  configured: boolean;
  dataPolicy: 'free' | 'paid';
  chatModel: string | null;
  embeddingModel: string | null;
  embeddingDimensions: number;
  tokenCapPerUser: number;
}

export interface AssistantService {
  getStatus(): ReturnType<typeof aiStatusResponseSchema.parse>;
  listConversations(
    userId: string,
    repositoryId?: string,
  ): Promise<
    Array<{
      id: string;
      repositoryId: string;
      title: string;
      createdAt: string;
      updatedAt: string;
    }>
  >;
  createConversation(
    userId: string,
    repositoryId: string,
    title: string,
  ): Promise<{
    id: string;
    repositoryId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
  } | null>;
  getConversation(
    userId: string,
    conversationId: string,
  ): Promise<{
    id: string;
    repositoryId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    messages: Array<{
      id: string;
      conversationId: string;
      role: 'user' | 'assistant';
      content: string;
      citations: unknown[];
      snapshotId: string | null;
      inputTokens: number;
      outputTokens: number;
      createdAt: string;
    }>;
  } | null>;
  renameConversation(
    userId: string,
    conversationId: string,
    title: string,
  ): Promise<{
    id: string;
    repositoryId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
  } | null>;
  deleteConversation(userId: string, conversationId: string): Promise<boolean>;
  isPrivateRepoWithoutConsent(userId: string, conversationId: string): Promise<boolean | null>;
  recordConsent(userId: string, conversationId: string): Promise<void>;
}

export function createDrizzleAssistantService(db: Database, config: AiConfig): AssistantService {
  return {
    getStatus() {
      return aiStatusResponseSchema.parse({
        configured: config.configured,
        dataPolicy: config.dataPolicy,
        chatModel: config.chatModel,
        embeddingModel: config.embeddingModel,
        embeddingDimensions: config.embeddingDimensions,
        requiresConsentForPrivate: config.dataPolicy === 'free',
        tokenCapPerUser: config.tokenCapPerUser,
      });
    },

    async listConversations(userId, repositoryId) {
      const rows = await db
        .select()
        .from(conversations)
        .where(
          repositoryId
            ? and(eq(conversations.userId, userId), eq(conversations.repositoryId, repositoryId))
            : eq(conversations.userId, userId),
        )
        .orderBy(desc(conversations.updatedAt));
      return rows.map((r) => ({
        id: r.id,
        repositoryId: r.repositoryId,
        title: r.title,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }));
    },

    async createConversation(userId, repositoryId, title) {
      const [repo] = await db
        .select({ id: repositories.id })
        .from(repositories)
        .where(and(eq(repositories.id, repositoryId), eq(repositories.userId, userId)))
        .limit(1);
      if (!repo) return null;

      const [row] = await db
        .insert(conversations)
        .values({ userId, repositoryId, title })
        .returning();
      return {
        id: row!.id,
        repositoryId: row!.repositoryId,
        title: row!.title,
        createdAt: row!.createdAt.toISOString(),
        updatedAt: row!.updatedAt.toISOString(),
      };
    },

    async getConversation(userId, conversationId) {
      const [row] = await db
        .select()
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .limit(1);
      if (!row) return null;

      const msgRows = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(messages.createdAt);

      return {
        id: row.id,
        repositoryId: row.repositoryId,
        title: row.title,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        messages: msgRows.map((m) => ({
          id: m.id,
          conversationId: m.conversationId,
          role: m.role as 'user' | 'assistant',
          content: m.content,
          citations: m.citations,
          snapshotId: m.snapshotId,
          inputTokens: m.inputTokens,
          outputTokens: m.outputTokens,
          createdAt: m.createdAt.toISOString(),
        })),
      };
    },

    async renameConversation(userId, conversationId, title) {
      const [row] = await db
        .update(conversations)
        .set({ title, updatedAt: new Date() })
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .returning();
      if (!row) return null;
      return {
        id: row.id,
        repositoryId: row.repositoryId,
        title: row.title,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    },

    async deleteConversation(userId, conversationId) {
      const deleted = await db
        .delete(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .returning({ id: conversations.id });
      return deleted.length > 0;
    },

    async isPrivateRepoWithoutConsent(userId, conversationId) {
      const [row] = await db
        .select({
          isPrivate: repositories.isPrivate,
          aiConsentAt: repositories.aiConsentAt,
        })
        .from(conversations)
        .innerJoin(repositories, eq(repositories.id, conversations.repositoryId))
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .limit(1);
      if (!row) return null;
      return config.dataPolicy === 'free' && row.isPrivate && !row.aiConsentAt;
    },

    async recordConsent(userId, conversationId) {
      const [row] = await db
        .select({ repositoryId: conversations.repositoryId })
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .limit(1);
      if (!row) return;
      await db
        .update(repositories)
        .set({ aiConsentAt: new Date() })
        .where(and(eq(repositories.id, row.repositoryId), eq(repositories.userId, userId)));
    },
  };
}

function sendError(res: Response, req: Request, status: number, code: string, message: string) {
  const body: ApiErrorResponse = { error: { code, message, requestId: req.requestId } };
  res.status(status).json(body);
}

export function createAssistantRoutes({
  assistantService,
  aiConfig,
  requireAuth,
}: {
  assistantService: AssistantService | null;
  aiConfig: AiConfig;
  requireAuth: RequestHandler;
}) {
  const router = Router();

  router.get('/ai/status', (_req, res) => {
    const payload = aiStatusResponseSchema.parse({
      configured: aiConfig.configured,
      dataPolicy: aiConfig.dataPolicy,
      chatModel: aiConfig.chatModel,
      embeddingModel: aiConfig.embeddingModel,
      embeddingDimensions: aiConfig.embeddingDimensions,
      requiresConsentForPrivate: aiConfig.dataPolicy === 'free',
      tokenCapPerUser: aiConfig.tokenCapPerUser,
    });
    res.status(200).json(payload);
  });

  router.get('/conversations', requireAuth, async (req, res, next) => {
    try {
      if (!assistantService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const repositoryId =
        typeof req.query.repositoryId === 'string' ? req.query.repositoryId : undefined;
      const list = await assistantService.listConversations(req.authUser!.id, repositoryId);
      res.status(200).json({ conversations: list });
    } catch (err) {
      next(err);
    }
  });

  router.post('/conversations', requireAuth, async (req, res, next) => {
    try {
      if (!assistantService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const parsed = createConversationRequestSchema.safeParse(req.body);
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
      const created = await assistantService.createConversation(
        req.authUser!.id,
        parsed.data.repositoryId,
        parsed.data.title,
      );
      if (!created) {
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  router.get('/conversations/:id', requireAuth, async (req, res, next) => {
    try {
      if (!assistantService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const conv = await assistantService.getConversation(req.authUser!.id, String(req.params.id));
      if (!conv) {
        sendError(res, req, 404, 'NOT_FOUND', 'Conversation not found');
        return;
      }
      res.status(200).json(conv);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/conversations/:id', requireAuth, async (req, res, next) => {
    try {
      if (!assistantService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const parsed = renameConversationRequestSchema.safeParse(req.body);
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
      const updated = await assistantService.renameConversation(
        req.authUser!.id,
        String(req.params.id),
        parsed.data.title,
      );
      if (!updated) {
        sendError(res, req, 404, 'NOT_FOUND', 'Conversation not found');
        return;
      }
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/conversations/:id', requireAuth, async (req, res, next) => {
    try {
      if (!assistantService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const ok = await assistantService.deleteConversation(req.authUser!.id, String(req.params.id));
      if (!ok) {
        sendError(res, req, 404, 'NOT_FOUND', 'Conversation not found');
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.post('/conversations/:id/messages', requireAuth, async (req, res, next) => {
    try {
      if (!assistantService) {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database is not configured.');
        return;
      }
      const parsed = postMessageRequestSchema.safeParse(req.body);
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
      const needsConsent = await assistantService.isPrivateRepoWithoutConsent(
        req.authUser!.id,
        String(req.params.id),
      );
      if (needsConsent === null) {
        sendError(res, req, 404, 'NOT_FOUND', 'Conversation not found');
        return;
      }
      if (needsConsent) {
        if (!parsed.data.acceptFreeTierConsent) {
          sendError(
            res,
            req,
            403,
            'AI_CONSENT_REQUIRED',
            'AI_DATA_POLICY is set to free. Explicit owner consent is required before sending private repository content to Gemini.',
          );
          return;
        }
        await assistantService.recordConsent(req.authUser!.id, String(req.params.id));
      }
      if (!aiConfig.configured) {
        sendError(
          res,
          req,
          503,
          'AI_NOT_CONFIGURED',
          'Gemini API key is not configured (set GEMINI_API_KEY, GEMINI_CHAT_MODEL, and GEMINI_EMBEDDING_MODEL). Indexing, Brain Map, Impact, and Change Contracts still work without AI.',
        );
        return;
      }
      sendError(
        res,
        req,
        503,
        'AI_PROVIDER_PENDING_LIVE_KEY',
        'Streaming Gemini responses require a live GEMINI_API_KEY verification.',
      );
    } catch (err) {
      next(err);
    }
  });

  return router;
}
