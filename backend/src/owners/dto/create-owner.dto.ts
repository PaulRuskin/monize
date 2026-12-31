import {
  IsString,
  IsOptional,
  IsInt,
  Min,
  Max,
  MaxLength,
  Matches,
  ValidateIf,
  MinLength,
} from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { SanitizeHtml } from "../../common/decorators/sanitize-html.decorator";

export class CreateOwnerDto {
  @ApiProperty({ example: "Alice", description: "Display name for the owner" })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @SanitizeHtml()
  name: string;

  @ApiPropertyOptional({
    example: "#3B82F6",
    description: "Optional hex color (#RRGGBB)",
  })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null && v !== "")
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/, {
    message: "color must be a 6-digit hex color such as #3B82F6",
  })
  color?: string | null;

  @ApiPropertyOptional({
    example: "User",
    description: "Optional Lucide icon name",
  })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null && v !== "")
  @IsString()
  @MaxLength(50)
  @SanitizeHtml()
  icon?: string | null;

  @ApiPropertyOptional({
    example: 0,
    description: "Display sort order",
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  sortOrder?: number;
}
