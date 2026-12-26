import type { MeResponse, UpdateMeRequest } from '@ripplecite/shared';
import type { AuthRepository, UserProfileRecord } from './repository.js';

function toMeResponse(record: UserProfileRecord): MeResponse {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    emailVerified: record.emailVerified,
    image: record.image,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    providers: record.providers,
  };
}

export interface AuthService {
  getProfile(userId: string): Promise<MeResponse | null>;
  updateProfile(
    userId: string,
    patch: UpdateMeRequest,
    requestId: string,
  ): Promise<MeResponse | null>;
  deleteAccount(userId: string, requestId: string): Promise<boolean>;
}

export function createAuthService(repo: AuthRepository): AuthService {
  return {
    async getProfile(userId) {
      const record = await repo.findUserById(userId);
      return record ? toMeResponse(record) : null;
    },

    async updateProfile(userId, patch, requestId) {
      const updatePatch: { name?: string; image?: string | null } = {};
      if (patch.name !== undefined) updatePatch.name = patch.name;
      if (patch.image !== undefined) updatePatch.image = patch.image;

      const updated = await repo.updateUserById(userId, updatePatch);
      if (!updated) return null;
      await repo.recordAuditEvent({
        userId,
        action: 'profile.updated',
        targetType: 'user',
        targetId: userId,
        requestId,
        metadata: { fields: Object.keys(updatePatch) },
      });
      return toMeResponse(updated);
    },

    async deleteAccount(userId, requestId) {
      await repo.recordAuditEvent({
        userId: null,
        action: 'account.deleted',
        targetType: 'user',
        targetId: userId,
        requestId,
      });
      return repo.deleteUserById(userId);
    },
  };
}
