import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum VoucherStatus {
  AVAILABLE = 'AVAILABLE',
  USED = 'USED',
}

@Entity('member_vouchers')
export class MemberVoucher {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ length: 24, unique: true })
  code!: string;

  @Index()
  @Column({ name: 'promotion_id', type: 'varchar', length: 36 })
  promotionId!: string;

  @Index()
  @Column({ name: 'customer_id', type: 'varchar', length: 36 })
  customerId!: string;

  @Column({ name: 'points_spent', type: 'int', unsigned: true })
  pointsSpent!: number;

  @Column({ name: 'discount_percent', type: 'int', unsigned: true })
  discountPercent!: number;

  @Column({ type: 'enum', enum: VoucherStatus, default: VoucherStatus.AVAILABLE })
  status!: VoucherStatus;

  @Column({ name: 'used_order_id', type: 'varchar', length: 36, nullable: true })
  usedOrderId?: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
