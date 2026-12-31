import { IsBoolean, IsOptional, IsUUID, ValidateIf } from "class-validator";
import { ApiPropertyOptional } from "@nestjs/swagger";

export class DeleteOwnerDto {
  @ApiPropertyOptional({
    description:
      "Reassign this owner's account shares to another owner inside the delete transaction",
  })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null && v !== "")
  @IsUUID()
  reassignToOwnerId?: string | null;

  @ApiPropertyOptional({
    description:
      "Clear sole-owned accounts to unassigned before deleting (cannot clear partial joint shares unless reassigning)",
  })
  @IsOptional()
  @IsBoolean()
  clearUnassigned?: boolean;
}
