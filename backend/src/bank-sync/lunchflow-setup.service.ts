import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { getActiveScopedManager } from "../common/db/scoped-db";
import { tr } from "../i18n/translate";
import { toBankSyncException } from "./bank-sync-errors";
import { LunchflowCredentialsService } from "./lunchflow-credentials.service";
import { LunchflowClient } from "./providers/lunchflow/lunchflow.client";

/** Validates a Lunch Flow API key before persisting it; discovery runs separately. */
@Injectable()
export class LunchflowSetupService {
  constructor(
    private readonly credentials: LunchflowCredentialsService,
    private readonly client: LunchflowClient,
  ) {}

  async connect(
    userId: string,
    rawApiKey: string,
    replaceExisting = false,
  ): Promise<void> {
    if (getActiveScopedManager()) {
      throw new Error(
        "Connect Lunch Flow outside an active database transaction",
      );
    }
    const apiKey = rawApiKey.trim();
    if (!apiKey || apiKey.length > 512) {
      throw new BadRequestException(
        tr(
          "errors.bankSync.lunchflowApiKeyInvalid",
          "Paste a valid REST API key generated in Lunch Flow.",
        ),
      );
    }

    const status = await this.credentials.status(userId);
    if (!status.encryptionAvailable) {
      throw new BadRequestException(
        tr(
          "errors.bankSync.lunchflowEncryptionRequired",
          "This server cannot store Lunch Flow credentials. Ask an administrator to configure ENCRYPTION_KEY.",
        ),
      );
    }
    if (status.credentialSet && !replaceExisting) {
      throw new ConflictException(
        tr(
          "errors.bankSync.lunchflowReplaceRequired",
          "Confirm replacement of the existing Lunch Flow API key before connecting again.",
        ),
      );
    }

    // Validate the API key against Lunch Flow before committing it locally.
    try {
      await this.client.listAccounts(apiKey);
    } catch (error) {
      throw toBankSyncException(error);
    }

    await this.credentials.storeApiKey(userId, apiKey, replaceExisting);
  }

  async disconnect(userId: string): Promise<void> {
    if (getActiveScopedManager()) {
      throw new Error(
        "Disconnect Lunch Flow outside an active database transaction",
      );
    }
    await this.credentials.remove(userId);
  }
}
