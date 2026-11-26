import { IsEnum } from 'class-validator';
import { PaymentMethod } from '../entities/order.entity';

export class ConfirmPaymentDto {
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;
}
