import { BadRequestException, NotFoundException } from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import { AccountOwnershipService } from "./account-ownership.service";
import { Account } from "../accounts/entities/account.entity";
import { Owner } from "./entities/owner.entity";
import { AccountOwnership } from "./entities/account-ownership.entity";

jest.mock("../common/db/locks", () => ({
  lockAccountsForBalanceWrite: jest.fn().mockResolvedValue(undefined),
}));

import { lockAccountsForBalanceWrite } from "../common/db/locks";

describe("AccountOwnershipService", () => {
  const userId = "user-1";
  const aliceId = "11111111-1111-4111-8111-111111111111";
  const bobId = "22222222-2222-4222-8222-222222222222";
  const acctId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const linkedAcctId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  let service: AccountOwnershipService;
  const mockDataSource = {} as unknown as DataSource;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AccountOwnershipService(mockDataSource);
  });

  describe("validateEntries (OWN-001)", () => {
    it("accepts empty array (unassigned)", () => {
      expect(() => service.validateEntries([])).not.toThrow();
    });

    it("accepts single 100% owner and joint splits summing to 100%", () => {
      expect(() =>
        service.validateEntries([{ ownerId: aliceId, sharePercent: 100 }]),
      ).not.toThrow();
      expect(() =>
        service.validateEntries([
          { ownerId: aliceId, sharePercent: 60 },
          { ownerId: bobId, sharePercent: 40 },
        ]),
      ).not.toThrow();
      expect(() =>
        service.validateEntries([
          { ownerId: aliceId, sharePercent: 33.3333 },
          { ownerId: bobId, sharePercent: 66.6667 },
        ]),
      ).not.toThrow();
    });

    it("rejects shares not summing to 100%", () => {
      expect(() =>
        service.validateEntries([
          { ownerId: aliceId, sharePercent: 50 },
          { ownerId: bobId, sharePercent: 40 },
        ]),
      ).toThrow(BadRequestException);
      expect(() =>
        service.validateEntries([
          { ownerId: aliceId, sharePercent: 60 },
          { ownerId: bobId, sharePercent: 50 },
        ]),
      ).toThrow(BadRequestException);
    });

    it("rejects duplicate owners or non-positive shares", () => {
      expect(() =>
        service.validateEntries([
          { ownerId: aliceId, sharePercent: 50 },
          { ownerId: aliceId, sharePercent: 50 },
        ]),
      ).toThrow(BadRequestException);
      expect(() =>
        service.validateEntries([
          { ownerId: aliceId, sharePercent: 0 },
          { ownerId: bobId, sharePercent: 100 },
        ]),
      ).toThrow(BadRequestException);
    });
  });

  describe("setAccountOwnerships (OWN-002, OWN-004)", () => {
    it("locks both halves of a linked investment pair and mirrors ownership rows", async () => {
      const accountRepo = {
        findOne: jest.fn().mockResolvedValue({
          id: acctId,
          userId,
          linkedAccountId: linkedAcctId,
        }),
      };
      const ownerRepo = {
        find: jest.fn().mockResolvedValue([
          { id: aliceId, name: "Alice", color: "#3B82F6", icon: null },
          { id: bobId, name: "Bob", color: "#10B981", icon: null },
        ]),
      };
      const ownershipRepo = {
        delete: jest.fn().mockResolvedValue({ affected: 0 }),
        create: jest.fn((x) => x),
        save: jest.fn().mockResolvedValue([]),
      };
      const manager = {
        getRepository: jest.fn((entity) => {
          if (entity === Account) return accountRepo;
          if (entity === Owner) return ownerRepo;
          if (entity === AccountOwnership) return ownershipRepo;
          throw new Error("Unexpected entity");
        }),
      } as unknown as EntityManager;

      const views = await service.setAccountOwnerships(manager, userId, acctId, [
        { ownerId: bobId, sharePercent: 40 },
        { ownerId: aliceId, sharePercent: 60 },
      ]);

      expect(lockAccountsForBalanceWrite).toHaveBeenCalledWith(manager, [
        acctId,
        linkedAcctId,
      ]);
      expect(ownershipRepo.delete).toHaveBeenCalledTimes(2);
      expect(ownershipRepo.save).toHaveBeenCalledTimes(2);
      expect(views).toEqual([
        {
          ownerId: aliceId,
          ownerName: "Alice",
          ownerColor: "#3B82F6",
          ownerIcon: null,
          sharePercent: 60,
        },
        {
          ownerId: bobId,
          ownerName: "Bob",
          ownerColor: "#10B981",
          ownerIcon: null,
          sharePercent: 40,
        },
      ]);
    });

    it("refuses before any write if an ownerId does not belong to the user", async () => {
      const accountRepo = {
        findOne: jest.fn().mockResolvedValue({
          id: acctId,
          userId,
          linkedAccountId: null,
        }),
      };
      const ownerRepo = {
        find: jest.fn().mockResolvedValue([]),
      };
      const ownershipRepo = {
        delete: jest.fn(),
        save: jest.fn(),
      };
      const manager = {
        getRepository: jest.fn((entity) => {
          if (entity === Account) return accountRepo;
          if (entity === Owner) return ownerRepo;
          if (entity === AccountOwnership) return ownershipRepo;
          throw new Error("Unexpected entity");
        }),
      } as unknown as EntityManager;

      await expect(
        service.setAccountOwnerships(manager, userId, acctId, [
          { ownerId: aliceId, sharePercent: 100 },
        ]),
      ).rejects.toThrow(NotFoundException);

      expect(ownershipRepo.delete).not.toHaveBeenCalled();
      expect(ownershipRepo.save).not.toHaveBeenCalled();
    });
  });

  describe("resolveAccountWeights", () => {
    it("computes fractional weights for selected owners and 1 for unassigned", async () => {
      const manager = {
        query: jest
          .fn()
          .mockResolvedValueOnce([
            { account_id: acctId, total_share: "50.0000" },
          ])
          .mockResolvedValueOnce([{ id: linkedAcctId }]),
      } as unknown as EntityManager;

      const weights = await service.resolveAccountWeights(
        userId,
        { ownerIds: [aliceId], includeUnassigned: true },
        manager,
      );

      expect(weights.get(acctId)).toBe(0.5);
      expect(weights.get(linkedAcctId)).toBe(1);
    });
  });
});
