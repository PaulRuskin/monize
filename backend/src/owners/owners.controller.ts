import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { AllowPat } from "../auth/pat-access/pat-access.decorator";
import { DemoRestricted } from "../common/decorators/demo-restricted.decorator";
import { OwnersService, OwnerWithCount } from "./owners.service";
import { Owner } from "./entities/owner.entity";
import { CreateOwnerDto } from "./dto/create-owner.dto";
import { UpdateOwnerDto } from "./dto/update-owner.dto";
import { DeleteOwnerDto } from "./dto/delete-owner.dto";

@ApiTags("Owners")
@AllowPat()
@Controller("owners")
@UseGuards(AuthGuard("jwt"))
@ApiBearerAuth()
export class OwnersController {
  constructor(private readonly ownersService: OwnersService) {}

  @Get()
  @ApiOperation({ summary: "List all household/account owners for the user" })
  @ApiResponse({ status: 200, description: "List of owners" })
  findAll(@Request() req: { user: { id: string } }): Promise<OwnerWithCount[]> {
    return this.ownersService.findAll(req.user.id);
  }

  @Post()
  @DemoRestricted()
  @ApiOperation({ summary: "Create a new owner" })
  @ApiResponse({ status: 201, description: "Owner created" })
  create(
    @Request() req: { user: { id: string } },
    @Body() dto: CreateOwnerDto,
  ): Promise<Owner> {
    return this.ownersService.create(req.user.id, dto);
  }

  @Patch(":id")
  @DemoRestricted()
  @ApiOperation({ summary: "Update an owner" })
  @ApiParam({ name: "id", description: "Owner UUID" })
  @ApiResponse({ status: 200, description: "Owner updated" })
  update(
    @Request() req: { user: { id: string } },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateOwnerDto,
  ): Promise<Owner> {
    return this.ownersService.update(req.user.id, id, dto);
  }

  @Delete(":id")
  @DemoRestricted()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete an owner" })
  @ApiParam({ name: "id", description: "Owner UUID" })
  @ApiQuery({ name: "reassignToOwnerId", required: false })
  @ApiQuery({ name: "clearUnassigned", required: false })
  @ApiResponse({ status: 204, description: "Owner deleted" })
  @ApiResponse({
    status: 409,
    description: "Owner is still assigned to accounts",
  })
  async remove(
    @Request() req: { user: { id: string } },
    @Param("id", ParseUUIDPipe) id: string,
    @Query("reassignToOwnerId", new ParseUUIDPipe({ optional: true }))
    reassignToOwnerId?: string,
    @Query("clearUnassigned") clearUnassigned?: string,
    @Body() body?: DeleteOwnerDto,
  ): Promise<void> {
    const dto: DeleteOwnerDto = {
      reassignToOwnerId:
        body?.reassignToOwnerId ?? reassignToOwnerId ?? undefined,
      clearUnassigned:
        body?.clearUnassigned ??
        (clearUnassigned === "true" ? true : undefined),
    };
    await this.ownersService.remove(req.user.id, id, dto);
  }
}
