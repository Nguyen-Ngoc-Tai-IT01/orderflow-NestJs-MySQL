import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

export class UpdateOrderCustomerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  customerName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(24)
  @Matches(/^[\d\s()+-]+$/, { message: 'Số điện thoại không hợp lệ' })
  customerPhone!: string;
}
