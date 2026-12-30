import { ProviderHealthService } from "../../../provider-health/provider-health.service";
import { BankSyncProviderError } from "../bank-sync-provider.errors";
import {
  LUNCHFLOW_BASE_URL,
  LunchflowClient,
  LUNCHFLOW_PROVIDER,
} from "./lunchflow.client";
import { redactLunchflowSecret } from "./lunchflow.errors";

describe("LunchflowClient", () => {
  const health = {
    assertAvailable: jest.fn().mockReturnValue("open-gate"),
    recordSuccess: jest.fn(),
    recordFailure: jest.fn().mockReturnValue(true),
    releaseProbe: jest.fn(),
    logFailure: jest.fn(),
  } as unknown as ProviderHealthService;

  const client = new LunchflowClient(health);
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("calls canonical www.lunchflow.app host with x-api-key and redirect: error", async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          accounts: [
            {
              id: 101,
              connection_id: 202,
              name: "Main Checking",
              institution_name: "Demo Bank",
              status: "ACTIVE",
              last_synced_at: "2026-12-30T16:00:00.000Z",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const accounts = await client.listAccounts("lf_secret_test_key_123456");

    expect(accounts).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `${LUNCHFLOW_BASE_URL}/accounts`,
      expect.objectContaining({
        method: "GET",
        redirect: "error",
        headers: {
          "x-api-key": "lf_secret_test_key_123456",
          Accept: "application/json",
        },
      }),
    );
    expect(health.recordSuccess).toHaveBeenCalledWith(LUNCHFLOW_PROVIDER);
  });

  it("maps HTTP 401 to unauthorized and redacts the API key from error text", async () => {
    const secret = "lf_super_secret_api_key_987654";
    global.fetch = jest.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            code: "UNAUTHORIZED",
            message: `Invalid key ${secret}`,
          }),
          { status: 401 },
        ),
      ),
    ) as unknown as typeof fetch;

    await expect(client.listAccounts(secret)).rejects.toMatchObject({
      kind: "unauthorized",
      status: 401,
    });
    try {
      await client.listAccounts(secret);
    } catch (err) {
      expect(err).toBeInstanceOf(BankSyncProviderError);
      expect((err as Error).message).not.toContain(secret);
      expect((err as Error).message).toContain("[redacted]");
    }
  });

  it("maps HTTP 429 with Retry-After to rate_limited", async () => {
    global.fetch = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: "RATE_LIMITED" }), {
        status: 429,
        headers: { "retry-after": "120" },
      }),
    ) as unknown as typeof fetch;

    await expect(client.listAccounts("lf_key_12345678")).rejects.toMatchObject({
      kind: "rate_limited",
      status: 429,
    });
  });

  it("redacts truncated secret suffixes", () => {
    const secret = "lf_live_1234567890abcdef";
    expect(redactLunchflowSecret("Error near lf_live_1234", secret)).toBe(
      "Error near [redacted]",
    );
  });
});
