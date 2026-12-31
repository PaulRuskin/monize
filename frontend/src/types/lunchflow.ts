export interface LunchflowStatus {
  provider: "lunchflow";
  credentialSet: boolean;
  encryptionAvailable: boolean;
  capabilities: {
    setupFlow: "api_key";
    hasConsentExpiry: false;
    supportsRemoteSessionRevocation: false;
  };
}

export type LunchflowReadError =
  | "unauthorized"
  | "payment_required"
  | "rate_limited"
  | "unavailable"
  | "invalid_response"
  | "no_accounts"
  | "partial_data";

export interface LunchflowDiscovery {
  ok: boolean;
  reviewRequired: boolean;
  errors: LunchflowReadError[];
  connections: Array<{
    id: string;
    name: string;
    accounts: Array<{
      id: string;
      name: string | null;
      currencyCode: string | null;
      balance: string | null;
      balanceAt: string | null;
    }>;
  }>;
}
