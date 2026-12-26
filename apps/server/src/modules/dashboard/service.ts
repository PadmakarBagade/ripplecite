import type { DashboardResponse } from '@ripplecite/shared';
import type { DashboardRepository } from './repository.js';

export interface DashboardService {
  getDashboard(userId: string): Promise<DashboardResponse>;
}

export function createDashboardService(repo: DashboardRepository): DashboardService {
  return {
    getDashboard(userId) {
      return repo.getDashboardForUser(userId);
    },
  };
}
