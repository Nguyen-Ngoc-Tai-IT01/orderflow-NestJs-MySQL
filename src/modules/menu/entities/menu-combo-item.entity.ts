import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { MenuItem } from './menu.entity';

@Entity('menu_combo_items')
@Unique('UQ_menu_combo_component', ['comboMenuId', 'menuItemId'])
@Check('quantity > 0')
export class MenuComboItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ name: 'combo_menu_id', type: 'varchar', length: 36 })
  comboMenuId!: string;

  @ManyToOne(() => MenuItem, (menu) => menu.comboItems, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'combo_menu_id' })
  combo!: Relation<MenuItem>;

  @Column({ name: 'menu_item_id', type: 'varchar', length: 36 })
  menuItemId!: string;

  @ManyToOne(() => MenuItem, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'menu_item_id' })
  item!: Relation<MenuItem>;

  @Column({ type: 'int', unsigned: true, default: 1 })
  quantity!: number;
}
