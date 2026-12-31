import { Test } from "@nestjs/testing";
import type { Request } from "express";
import { LunchflowController } from "./lunchflow.controller";
import { LunchflowDiscoveryService } from "./lunchflow-discovery.service";
import { LunchflowSetupService } from "./lunchflow-setup.service";
import { USER_ID } from "./bank-sync-testing";

describe("LunchflowController", () => {
  const setup = {
    connect: jest.fn(),
    disconnect: jest.fn(),
  };
  const discovery = {
    discover: jest.fn(),
  };
  let controller: LunchflowController;
  const req = { user: { id: USER_ID } } as unknown as Request & {
    user: { id: string };
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const mod = await Test.createTestingModule({
      controllers: [LunchflowController],
      providers: [
        { provide: LunchflowSetupService, useValue: setup },
        { provide: LunchflowDiscoveryService, useValue: discovery },
      ],
    }).compile();
    controller = mod.get(LunchflowController);
  });

  it("connects and returns discovery output", async () => {
    setup.connect.mockResolvedValue(undefined);
    discovery.discover.mockResolvedValue({
      ok: true,
      reviewRequired: false,
      errors: [],
      connections: [],
    });

    await expect(
      controller.connect(req, { apiKey: "lf_test_key", replaceExisting: true }),
    ).resolves.toEqual({
      credentialSet: true,
      discovery: {
        ok: true,
        reviewRequired: false,
        errors: [],
        connections: [],
      },
    });
    expect(setup.connect).toHaveBeenCalledWith(USER_ID, "lf_test_key", true);
    expect(discovery.discover).toHaveBeenCalledWith(USER_ID);
  });

  it("keeps credentialSet true if discovery fails after connect commits", async () => {
    setup.connect.mockResolvedValue(undefined);
    discovery.discover.mockRejectedValue(new Error("network"));

    await expect(
      controller.connect(req, { apiKey: "lf_test_key" }),
    ).resolves.toEqual({
      credentialSet: true,
      discovery: {
        ok: false,
        reviewRequired: true,
        errors: ["unavailable"],
        connections: [],
      },
    });
  });

  it("delegates discover and disconnect", async () => {
    discovery.discover.mockResolvedValue({
      ok: true,
      reviewRequired: false,
      errors: [],
      connections: [],
    });
    await controller.discover(req);
    expect(discovery.discover).toHaveBeenCalledWith(USER_ID);

    setup.disconnect.mockResolvedValue(undefined);
    await controller.disconnect(req);
    expect(setup.disconnect).toHaveBeenCalledWith(USER_ID);
  });
});
