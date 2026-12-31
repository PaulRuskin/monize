import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { DataSource } from "typeorm";
import { OwnersService } from "./owners.service";
import { Owner } from "./entities/owner.entity";
import { AccountOwnership } from "./entities/account-ownership.entity";

jest.mock("../common/db/scoped-db", () => ({
  withScopedDb: jest.fn((_ds, fn) => fn(mockManager)),
}));

let mockManager: Record<string, unknown>;

describe("OwnersService", () => {
  const userId = "user-1";
  const aliceId = "11111111-1111-4111-8111-111111111111";
  const bobId = "22222222-2222-4222-8222-222222222222";
  const acctId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

  let service: OwnersService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OwnersService({} as unknown as DataSource);
  });

  it("refuses deleting an owner still assigned to accounts without reassignment", async () => {
    const ownerRepo = {
      findOne: jest.fn().mockResolvedValue({ id: aliceId, userId, name: "Alice" }),
      delete: jest.fn(),
    };
    const ownershipRepo = {
      find: jest.fn().mockResolvedValue([
        { id: "row-1", userId, accountId: acctId, ownerId: aliceId, sharePercent: 50 },
      ]),
    };
    mockManager = {
      getRepository: jest.fn((entity) =>
        entity === Owner ? ownerRepo : ownershipRepo,
      ),
    };

    await expect(service.remove(userId, aliceId)).rejects.toThrow(
      ConflictException,
    );
    expect(ownerRepo.delete).not.toHaveBeenCalled();
  });

  it("merges shares when reassigning a joint owner to another co-owner on the same account", async () => {
    const ownerRepo = {
      findOne: jest
        .fn()
        .mockResolvedValueOnce({ id: aliceId, userId, name: "Alice" })
        .mockResolvedValueOnce({ id: bobId, userId, name: "Bob" }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const ownershipRepo = {
      find: jest.fn().mockResolvedValue([
        { id: "row-a", userId, accountId: acctId, ownerId: aliceId, sharePercent: 60 },
      ]),
      findOne: jest.fn().mockResolvedValue({
        id: "row-b",
        userId,
        accountId: acctId,
        ownerId: bobId,
        sharePercent: 40,
      }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    mockManager = {
      getRepository: jest.fn((entity) =>
        entity === Owner ? ownerRepo : ownershipRepo,
      ),
    };

    await service.remove(userId, aliceId, { reassignToOwnerId: bobId });

    expect(ownershipRepo.update).toHaveBeenCalledWith(
      { id: "row-b", userId },
      { sharePercent: 100 },
    );
    expect(ownershipRepo.delete).toHaveBeenCalledWith({ id: "row-a", userId });
    expect(ownerRepo.delete).toHaveBeenCalledWith({ id: aliceId, userId });
  });

  it("refuses clearing partial joint shares with clearUnassigned", async () => {
    const ownerRepo = {
      findOne: jest.fn().mockResolvedValue({ id: aliceId, userId, name: "Alice" }),
      delete: jest.fn(),
    };
    const ownershipRepo = {
      find: jest.fn().mockResolvedValue([
        { id: "row-a", userId, accountId: acctId, ownerId: aliceId, sharePercent: 50 },
      ]),
      delete: jest.fn(),
    };
    mockManager = {
      getRepository: jest.fn((entity) =>
        entity === Owner ? ownerRepo : ownershipRepo,
      ),
    };

    await expect(
      service.remove(userId, aliceId, { clearUnassigned: true }),
    ).rejects.toThrow(ConflictException);
    expect(ownershipRepo.delete).not.toHaveBeenCalled();
    expect(ownerRepo.delete).not.toHaveBeenCalled();
  });

  it("rejects self-reassignment and missing owners", async () => {
    const ownerRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };
    mockManager = {
      getRepository: jest.fn(() => ownerRepo),
    };
    await expect(service.remove(userId, aliceId)).rejects.toThrow(
      NotFoundException,
    );

    ownerRepo.findOne.mockResolvedValue({ id: aliceId, userId, name: "Alice" });
    const ownershipRepo = {
      find: jest.fn().mockResolvedValue([
        { id: "row-a", userId, accountId: acctId, ownerId: aliceId, sharePercent: 100 },
      ]),
    };
    mockManager = {
      getRepository: jest.fn((entity) =>
        entity === Owner ? ownerRepo : ownershipRepo,
      ),
    };
    await expect(
      service.remove(userId, aliceId, { reassignToOwnerId: aliceId }),
    ).rejects.toThrow(BadRequestException);
  });
});
