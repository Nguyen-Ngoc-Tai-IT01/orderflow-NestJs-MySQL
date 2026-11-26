import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { OrderType } from '../../../common/enums/order.enum';
import { PaymentMethod } from '../entities/order.entity';

export class CreateOrderItemDto {
  @IsUUID('4')
  menuItemId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string;
}

export class CreateOrderDto {
  @IsOptional()
  @IsIn([OrderType.DINE_IN, OrderType.TAKEAWAY])
  orderType?: OrderType;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  tableNumber?: string;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @IsOptional()
  @IsBoolean()
  deferPayment?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  customerName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  customerPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  promotionCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string;

  @IsArray()
  @ArrayMinSize(1, {
    message: 'Đơn hàng phải có ít nhất một món',
  })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}
