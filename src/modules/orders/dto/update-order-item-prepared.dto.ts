import { IsBoolean } from 'class-validator';

export class UpdateOrderItemPreparedDto {
  @IsBoolean()
  isPrepared!: boolean;
}
