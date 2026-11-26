import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { decimalTransformer } from '../../../common/transformers';
import { OrderType } from '../../../common/enums/order.enum';
import { OrderItem } from './order-item.entity';

export enum PaymentStatus {
  UNPAID = 'UNPAID',
  PAID = 'PAID',
}

export enum PaymentMethod {
  CASH = 'CASH',
  TRANSFER = 'TRANSFER',
  CARD = 'CARD',
}

export enum OrderStatus {
  PENDING = 'PENDING',
  PREPARING = 'PREPARING',
  READY = 'READY',
  SERVED = 'SERVED',
  CANCELLED = 'CANCELLED',
}

@Entity('orders')
@Check('total_amount >= 0')
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  code!: string;

  @Column({ name: 'table_number' })
  tableNumber!: string;

  @Column({ type: 'enum', enum: OrderType, default: OrderType.DINE_IN })
  orderType!: OrderType;

  @Column({ type: 'enum', enum: PaymentStatus, default: PaymentStatus.UNPAID })
  paymentStatus!: PaymentStatus;

  @Column({ type: 'enum', enum: PaymentMethod, nullable: true })
  paymentMethod?: PaymentMethod | null;

  @Column({ name: 'customer_name', nullable: true })
  customerName?: string;

  @Index()
  @Column({ name: 'customer_id', type: 'varchar', length: 36, nullable: true })
  customerId?: string | null;

  @Column({ type: 'enum', enum: OrderStatus, default: OrderStatus.PENDING })
  @Index()
  status!: OrderStatus;

  @Column({
    name: 'total_amount',
    type: 'decimal',
    precision: 12,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  totalAmount!: number;

  @Column({ name: 'subtotal_amount', type: 'decimal', precision: 12, scale: 2, default: 0, transformer: decimalTransformer })
  subtotalAmount!: number;

  @Column({ name: 'discount_amount', type: 'decimal', precision: 12, scale: 2, default: 0, transformer: decimalTransformer })
  discountAmount!: number;

  @Column({ name: 'promotion_summary', type: 'text', nullable: true })
  promotionSummary?: string | null;

  @Column({ name: 'gift_description', type: 'text', nullable: true })
  giftDescription?: string | null;

  @Column({ name: 'voucher_code', type: 'varchar', length: 24, nullable: true })
  voucherCode?: string | null;

  @Column({ nullable: true })
  note?: string;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: ['insert'] })
  items!: Relation<OrderItem[]>;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
