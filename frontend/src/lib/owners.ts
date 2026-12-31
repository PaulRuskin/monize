import apiClient from './api';
import { dedupe, invalidateBalanceCaches, invalidateCache } from './apiCache';
import type {
  CreateOwnerData,
  DeleteOwnerData,
  Owner,
  UpdateOwnerData,
} from '@/types/owner';

const OWNERS_CACHE_KEY = 'accounts:owners:all';

export const ownersApi = {
  getAll: async (): Promise<Owner[]> =>
    dedupe(
      OWNERS_CACHE_KEY,
      async () => {
        const response = await apiClient.get<Owner[]>('/owners');
        return response.data;
      },
      120_000,
    ),

  create: async (data: CreateOwnerData): Promise<Owner> => {
    const response = await apiClient.post<Owner>('/owners', data);
    invalidateCache(OWNERS_CACHE_KEY);
    return response.data;
  },

  update: async (id: string, data: UpdateOwnerData): Promise<Owner> => {
    const response = await apiClient.patch<Owner>(`/owners/${id}`, data);
    invalidateBalanceCaches();
    return response.data;
  },

  delete: async (id: string, options?: DeleteOwnerData): Promise<void> => {
    const params: Record<string, string> = {};
    if (options?.reassignToOwnerId) {
      params.reassignToOwnerId = options.reassignToOwnerId;
    }
    if (options?.clearUnassigned) {
      params.clearUnassigned = 'true';
    }
    await apiClient.delete(`/owners/${id}`, {
      params: Object.keys(params).length > 0 ? params : undefined,
    });
    invalidateBalanceCaches();
  },
};
