import { Module } from "@nestjs/common";
import { OwnersController } from "./owners.controller";
import { OwnersService } from "./owners.service";
import { AccountOwnershipService } from "./account-ownership.service";

@Module({
  controllers: [OwnersController],
  providers: [OwnersService, AccountOwnershipService],
  exports: [OwnersService, AccountOwnershipService],
})
export class OwnersModule {}
