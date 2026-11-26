import { Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { PromotionTarget, PromotionType } from '../entities/promotion.entity';

export class PromotionInputDto {
  @IsOptional() @IsString() @MaxLength(120)
  name?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;

  @IsOptional() @IsEnum(PromotionType)
  type?: PromotionType;

  @IsOptional() @IsEnum(PromotionTarget)
  target?: PromotionTarget;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  discountPercent?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  pointsCost?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  rewardDiscountPercent?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(1)
  minimumAmount?: number;

  @IsOptional() @IsString() @MaxLength(180)
  giftDescription?: string;

  @IsOptional() @IsString() @MaxLength(32)
  startAt?: string;

  @IsOptional() @IsString() @MaxLength(32)
  endAt?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class RedeemVoucherDto {
  @IsUUID('4')
  customerId!: string;
}
