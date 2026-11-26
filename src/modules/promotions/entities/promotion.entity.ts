import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum PromotionType {
  MENU_DISCOUNT = 'MENU_DISCOUNT',
  POINT_REDEMPTION = 'POINT_REDEMPTION',
  ORDER_GIFT = 'ORDER_GIFT',
}

export enum PromotionTarget {
  ALL = 'ALL',
  FOOD = 'FOOD',
  DRINK = 'DRINK',
  COMBO = 'COMBO',
}

@Entity('promotions')
export class Promotion {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ length: 120 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ type: 'enum', enum: PromotionType })
  type!: PromotionType;

  @Column({ type: 'enum', enum: PromotionTarget, nullable: true })
  target?: PromotionTarget | null;

  @Column({ name: 'discount_percent', type: 'int', unsigned: true, nullable: true })
  discountPercent?: number | null;

  @Column({ name: 'points_cost', type: 'int', unsigned: true, nullable: true })
  pointsCost?: number | null;

  @Column({ name: 'reward_discount_percent', type: 'int', unsigned: true, nullable: true })
  rewardDiscountPercent?: number | null;

  @Column({ name: 'minimum_amount', type: 'decimal', precision: 12, scale: 2, nullable: true })
  minimumAmount?: number | null;

  @Column({ name: 'gift_description', type: 'varchar', length: 180, nullable: true })
  giftDescription?: string | null;

  @Column({ name: 'start_at', type: 'datetime' })
  startAt!: Date;

  @Column({ name: 'end_at', type: 'datetime' })
  endAt!: Date;

  @Column({ name: 'is_active', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
