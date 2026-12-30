import { beforeEach, describe, expect, it, vi } from "vitest";
import apiClient from "./api";
import { clearAllCache, getCached, setCache } from "./apiCache";
import { lunchflowApi } from "./lunchflow";

vi.mock("./api", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

describe("lunchflowApi", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAllCache();
  });

  it("dedupes status reads for lunchflow", async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: { provider: "lunchflow", credentialSet: false },
    });
    await lunchflowApi.getStatus();
    await lunchflowApi.getStatus();
    expect(apiClient.get).toHaveBeenCalledTimes(1);
    expect(apiClient.get).toHaveBeenCalledWith("/bank-sync/status", {
      params: { provider: "lunchflow" },
    });
  });

  it("invalidates bank-sync cache on connect, discover, and remove", async () => {
    setCache("bank-sync:lunchflow:status", { credentialSet: false });
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: {
        credentialSet: true,
        discovery: { ok: true, reviewRequired: false, errors: [], connections: [] },
      },
    });
    await lunchflowApi.connect("lf_test_key", false);
    expect(apiClient.post).toHaveBeenCalledWith(
      "/bank-sync/lunchflow/connect",
      { apiKey: "lf_test_key", replaceExisting: false },
      { timeout: 120_000 },
    );
    expect(getCached("bank-sync:lunchflow:status")).toBeUndefined();

    setCache("bank-sync:lunchflow:status", { credentialSet: true });
    vi.mocked(apiClient.delete).mockResolvedValueOnce({});
    await lunchflowApi.remove();
    expect(apiClient.delete).toHaveBeenCalledWith(
      "/bank-sync/lunchflow/credentials",
    );
    expect(getCached("bank-sync:lunchflow:status")).toBeUndefined();
  });
});
