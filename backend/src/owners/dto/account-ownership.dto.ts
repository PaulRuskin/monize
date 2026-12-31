import { IsNumber, IsUUID, Max, Min } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export class AccountOwnershipInputDto {
  @ApiProperty({ description: "Owner ID" })
  @IsUUID()
  ownerId: string;

  @ApiProperty({
    example: 50,
    description: "Ownership share percentage (> 0 and <= 100)",
  })
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  @Max(100)
  sharePercent: number;
}

export interface AccountOwnershipView {
  ownerId: string;
  ownerName: string;
  ownerColor: string | null;
  ownerIcon: string | null;
  sharePercent: number;
}
