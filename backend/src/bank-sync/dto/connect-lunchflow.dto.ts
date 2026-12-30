import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from "class-validator";

export class ConnectLunchflowDto {
  @ApiProperty({
    description: "Lunch Flow Personal REST API key. Never returned.",
    maxLength: 512,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  apiKey: string;

  @ApiPropertyOptional({
    description:
      "Explicitly confirm replacing the existing Lunch Flow API key.",
  })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsBoolean()
  replaceExisting?: boolean;
}
