import apiClient from "./api";
import { dedupe, invalidateCache } from "./apiCache";
import type { LunchflowDiscovery, LunchflowStatus } from "@/types/lunchflow";

/** API keys travel in request bodies only and are never cached or returned. */
export const lunchflowApi = {
  getStatus: (): Promise<LunchflowStatus> =>
    dedupe(
      "bank-sync:lunchflow:status",
      async () =>
        (
          await apiClient.get<LunchflowStatus>("/bank-sync/status", {
            params: { provider: "lunchflow" },
          })
        ).data,
      30_000,
    ),
  connect: async (
    apiKey: string,
    replaceExisting: boolean,
  ): Promise<{ credentialSet: true; discovery: LunchflowDiscovery }> => {
    try {
      return (
        await apiClient.post<{
          credentialSet: true;
          discovery: LunchflowDiscovery;
        }>(
          "/bank-sync/lunchflow/connect",
          { apiKey, replaceExisting },
          { timeout: 120_000 },
        )
      ).data;
    } finally {
      invalidateCache("bank-sync:");
    }
  },
  discover: async (): Promise<LunchflowDiscovery> => {
    try {
      return (
        await apiClient.post<LunchflowDiscovery>(
          "/bank-sync/lunchflow/discover",
          undefined,
          { timeout: 60_000 },
        )
      ).data;
    } finally {
      invalidateCache("bank-sync:");
    }
  },
  remove: async (): Promise<void> => {
    try {
      await apiClient.delete("/bank-sync/lunchflow/credentials");
    } finally {
      invalidateCache("bank-sync:");
    }
  },
};
