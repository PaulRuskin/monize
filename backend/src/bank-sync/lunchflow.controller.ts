import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Request as ExpressRequest } from "express";
import { DemoRestricted } from "../common/decorators/demo-restricted.decorator";
import { ConnectLunchflowDto } from "./dto/connect-lunchflow.dto";
import {
  LunchflowDiscoveryService,
  type LunchflowDiscoveryView,
} from "./lunchflow-discovery.service";
import { LunchflowSetupService } from "./lunchflow-setup.service";

type AuthedRequest = ExpressRequest & { user: { id: string } };

@ApiTags("Bank sync")
@Controller("bank-sync/lunchflow")
@UseGuards(AuthGuard("jwt"))
@ApiBearerAuth()
export class LunchflowController {
  constructor(
    private readonly setup: LunchflowSetupService,
    private readonly discovery: LunchflowDiscoveryService,
  ) {}

  @Post("connect")
  @DemoRestricted()
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiOperation({
    summary:
      "Validate and save a Lunch Flow REST API key, then discover accounts",
  })
  async connect(
    @Request() req: AuthedRequest,
    @Body() dto: ConnectLunchflowDto,
  ): Promise<{
    credentialSet: true;
    discovery: LunchflowDiscoveryView;
  }> {
    await this.setup.connect(
      req.user.id,
      dto.apiKey,
      dto.replaceExisting ?? false,
    );
    let discovery: LunchflowDiscoveryView;
    try {
      discovery = await this.discovery.discover(req.user.id);
    } catch {
      discovery = {
        ok: false,
        reviewRequired: true,
        errors: ["unavailable"],
        connections: [],
      };
    }
    return { credentialSet: true, discovery };
  }

  @Post("discover")
  @DemoRestricted()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiOperation({
    summary: "Refresh Lunch Flow institutions and accounts using the stored key",
  })
  discover(@Request() req: AuthedRequest): Promise<LunchflowDiscoveryView> {
    return this.discovery.discover(req.user.id);
  }

  @Delete("credentials")
  @DemoRestricted()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      "Remove the local Lunch Flow API key and disable its connections",
  })
  disconnect(@Request() req: AuthedRequest): Promise<void> {
    return this.setup.disconnect(req.user.id);
  }
}
