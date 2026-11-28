import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { decimalTransformer } from '../../../common/transformers';
import type { Relation } from 'typeorm';
import { MenuComboItem } from './menu-combo-item.entity';

@Entity('menu_items')
export class MenuItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ length: 150, unique: true })
  name!: string;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  price!: number;

  @Column({ length: 50, default: 'Món ăn' })
  @Index()
  category!: string;

  @Column({ type: 'varchar', name: 'food_group', length: 20, nullable: true })
  foodGroup?: string | null;

  @Column({ name: 'image_url', nullable: true })
  imageUrl?: string;

  @Column({ name: 'is_available', default: true })
  @Index()
  isAvailable!: boolean;

  @Column({ name: 'is_combo', default: false })
  isCombo!: boolean;

  @OneToMany(() => MenuComboItem, (component) => component.combo)
  comboItems?: Relation<MenuComboItem[]>;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}

export { MenuItem as Menu };
