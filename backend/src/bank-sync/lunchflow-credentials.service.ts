import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DataSource, Not } from "typeorm";
import { withScopedDb } from "../common/db/scoped-db";
import { EncryptionService } from "../common/encryption/encryption.service";
import { tr } from "../i18n/translate";
import { User } from "../users/entities/user.entity";
import { BankSyncConnection } from "./entities/bank-sync-connection.entity";
import { BankSyncCredential } from "./entities/bank-sync-credential.entity";
import {
  BANK_SYNC_PROVIDER_CAPABILITIES,
  type BankSyncProviderCapabilities,
} from "./providers/bank-sync-capabilities";

export interface LunchflowCredentialStatus {
  provider: "lunchflow";
  credentialSet: boolean;
  encryptionAvailable: boolean;
  capabilities: BankSyncProviderCapabilities;
}

/** Stores encrypted Lunch Flow Personal REST API keys (one per user). */
@Injectable()
export class LunchflowCredentialsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly encryption: EncryptionService,
  ) {}

  async status(userId: string): Promise<LunchflowCredentialStatus> {
    return withScopedDb(this.dataSource, async (m) => {
      const row = await m
        .getRepository(BankSyncCredential)
        .findOne({ where: { userId, provider: "lunchflow" } });
      return {
        provider: "lunchflow",
        credentialSet: !!row?.apiKeyEnc,
        encryptionAvailable: this.encryption.isConfigured(),
        capabilities: BANK_SYNC_PROVIDER_CAPABILITIES.lunchflow,
      };
    });
  }

  async storeApiKey(
    userId: string,
    rawApiKey: string,
    replaceExisting = false,
  ): Promise<void> {
    const apiKey = rawApiKey.trim();
    if (!apiKey || apiKey.length > 512) {
      throw new BadRequestException(
        tr(
          "errors.bankSync.lunchflowApiKeyInvalid",
          "Paste a valid REST API key generated in Lunch Flow.",
        ),
      );
    }
    if (!this.encryption.isConfigured()) {
      throw new BadRequestException(
        tr(
          "errors.bankSync.lunchflowEncryptionRequired",
          "This server cannot store Lunch Flow credentials. Ask an administrator to configure ENCRYPTION_KEY.",
        ),
      );
    }
    const ciphertext = this.encryption.encrypt(apiKey);
    await withScopedDb(this.dataSource, async (m) => {
      const owner = await m.getRepository(User).findOne({
        where: { id: userId },
        lock: { mode: "pessimistic_write" },
      });
      if (!owner) {
        throw new NotFoundException(
          tr(
            "errors.bankSync.lunchflowOwnerMissing",
            "The account for this Lunch Flow connection no longer exists.",
          ),
        );
      }
      const repo = m.getRepository(BankSyncCredential);
      const row = await repo.findOne({
        where: { userId, provider: "lunchflow" },
        lock: { mode: "pessimistic_write" },
      });
      if (row && !replaceExisting) {
        throw new ConflictException(
          tr(
            "errors.bankSync.lunchflowReplaceRequired",
            "Confirm replacement of the existing Lunch Flow API key before connecting again.",
          ),
        );
      }
      if (row) {
        row.apiKeyEnc = ciphertext;
        await repo.save(row);
      } else {
        await repo.save(
          repo.create({
            userId,
            provider: "lunchflow",
            applicationId: null,
            privateKeyEnc: null,
            accessUrlEnc: null,
            apiKeyEnc: ciphertext,
          }),
        );
      }
    });
  }

  async remove(userId: string): Promise<void> {
    await withScopedDb(this.dataSource, async (m) => {
      const repo = m.getRepository(BankSyncCredential);
      const row = await repo.findOne({
        where: { userId, provider: "lunchflow" },
        lock: { mode: "pessimistic_write" },
      });
      if (!row) return;
      await m.getRepository(BankSyncConnection).update(
        { userId, provider: "lunchflow", status: Not("revoked") },
        {
          autoSync: false,
          status: "failed",
          lastError: tr(
            "errors.bankSync.lunchflowDisconnected",
            "Lunch Flow was disconnected in Monize. Reconnect to resume syncing; remove the REST API destination in Lunch Flow to revoke remote access.",
          ),
        },
      );
      await repo.delete({ id: row.id, userId, provider: "lunchflow" });
    });
  }
}
