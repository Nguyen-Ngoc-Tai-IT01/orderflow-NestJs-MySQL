import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class MenuComboComponentDto {
  @IsUUID('4')
  menuItemId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateMenuItemDto {
  @IsString()
  @IsNotEmpty({ message: 'Tên món không được để trống' })
  @MaxLength(150)
  name!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0, { message: 'Giá tiền không được nhỏ hơn 0' })
  price!: number;

  @IsIn(['Món ăn', 'Đồ uống'], { message: 'Loại món phải là Món ăn hoặc Đồ uống' })
  @IsNotEmpty({ message: 'Loại món không được để trống' })
  category!: string;

  @IsOptional()
  @IsIn(['Món chính', 'Món ngọt'], {
    message: 'Nhóm món ăn phải là Món chính hoặc Món ngọt',
  })
  foodGroup?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  imageUrl?: string;

  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;

  @IsOptional()
  @IsBoolean()
  isCombo?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Combo cần có ít nhất một món thành phần' })
  @ValidateNested({ each: true })
  @Type(() => MenuComboComponentDto)
  comboItems?: MenuComboComponentDto[];
}
