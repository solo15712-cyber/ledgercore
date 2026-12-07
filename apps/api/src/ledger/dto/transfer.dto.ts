import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, Min, IsIn } from 'class-validator';

export class CreateTransferDto {
  @ApiProperty({ example: 'USER_ALICE' })
  @IsString()
  fromCode!: string;

  @ApiProperty({ example: 'MERCHANT_MAIN' })
  @IsString()
  toCode!: string;

  @ApiProperty({ example: 2500, description: 'Amount in USD cents ($25.00 = 2500)' })
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  amountCents!: number;

  @ApiPropertyOptional({ example: 50, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  feeCents?: number;

  @ApiPropertyOptional({ example: 'Order #4821 settlement' })
  @IsOptional()
  @IsString()
  description?: string;
}

export class ConcurrencyAttackDto {
  @ApiProperty({ enum: ['DOUBLE_SPEND_RACE', 'IDEMPOTENCY_STORM'], default: 'DOUBLE_SPEND_RACE' })
  @IsIn(['DOUBLE_SPEND_RACE', 'IDEMPOTENCY_STORM'])
  mode!: 'DOUBLE_SPEND_RACE' | 'IDEMPOTENCY_STORM';

  @ApiPropertyOptional({ example: 30, default: 30 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(60)
  concurrency?: number;
}
