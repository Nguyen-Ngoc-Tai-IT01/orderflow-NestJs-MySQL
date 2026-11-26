import {
  Body,
  BadRequestException,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import {
  Column,
  CreateDateColumn,
  Entity,
  EntityManager,
  PrimaryGeneratedColumn,
  Repository,
  UpdateDateColumn,
} from 'typeorm';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';

@Entity('customers')
export class Customer {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ length: 150 })
  name!: string;

  @Column({ length: 20, unique: true })
  phone!: string;

  @Column({ name: 'lifetime_points', type: 'int', unsigned: true, default: 0 })
  lifetimePoints!: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}

export class CreateCustomerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(24)
  @Matches(/^[\d\s()+-]+$/, { message: 'Số điện thoại không hợp lệ' })
  phone!: string;
}

export function normalizeCustomerPhone(value: string): string {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.startsWith('84') && digits.length === 11
    ? `0${digits.slice(2)}`
    : digits;
}

export function membershipDetails(pointsValue: number) {
  const points = Math.max(0, Math.floor(Number(pointsValue) || 0));
  if (points >= 25_000) {
    return {
      tier: 'PLATINUM',
      tierLabel: 'Bạch kim',
      nextTier: null,
      pointsToNextTier: 0,
      progressPercent: 100,
    };
  }
  if (points >= 10_000) {
    return {
      tier: 'GOLD',
      tierLabel: 'Vàng',
      nextTier: 'PLATINUM',
      pointsToNextTier: 25_000 - points,
      progressPercent: Math.floor(((points - 10_000) / 15_000) * 100),
    };
  }
  return {
    tier: 'SILVER',
    tierLabel: 'Bạc',
    nextTier: 'GOLD',
    pointsToNextTier: 10_000 - points,
    progressPercent: Math.floor((points / 10_000) * 100),
  };
}

@Injectable()
export class CustomersService {
  constructor(
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
  ) {}

  async create(dto: CreateCustomerDto) {
    const name = dto.name.trim();
    const phone = normalizeCustomerPhone(dto.phone);
    this.assertValidPhone(phone);
    if (await this.customerRepository.findOneBy({ phone })) {
      throw new ConflictException('Số điện thoại đã có hồ sơ thành viên');
    }
    const customer = await this.customerRepository.save(
      this.customerRepository.create({ name, phone, lifetimePoints: 0 }),
    );
    return this.present(customer);
  }

  async findAll(search?: string) {
    const query = this.customerRepository.createQueryBuilder('customer');
    const term = search?.trim();
    if (term) {
      const phoneTerm = normalizeCustomerPhone(term);
      if (phoneTerm) {
        query.where(
          '(LOWER(customer.name) LIKE LOWER(:term) OR customer.phone LIKE :phone)',
          { term: `%${term}%`, phone: `%${phoneTerm}%` },
        );
      } else {
        query.where('LOWER(customer.name) LIKE LOWER(:term)', { term: `%${term}%` });
      }
    }
    return (await query.orderBy('customer.name', 'ASC').getMany()).map((customer) =>
      this.present(customer),
    );
  }

  async findByPhone(phoneValue?: string) {
    if (!phoneValue) return null;
    const phone = normalizeCustomerPhone(phoneValue);
    if (!phone) return null;
    const customer = await this.customerRepository.findOneBy({ phone });
    return customer ? this.present(customer) : null;
  }

  async getOrCreateForOrder(
    manager: EntityManager,
    nameValue: string,
    phoneValue: string,
  ): Promise<Customer> {
    const name = nameValue.trim();
    const phone = normalizeCustomerPhone(phoneValue);
    this.assertValidPhone(phone);
    if (!name) throw new BadRequestException('Vui lòng nhập tên khách hàng thành viên');
    if (name.length > 150) throw new BadRequestException('Tên thành viên tối đa 150 ký tự');
    const repository = manager.getRepository(Customer);
    const existing = await repository.findOne({
      where: { phone },
      lock: { mode: 'pessimistic_write' },
    });
    if (existing) return existing;
    return repository.save(repository.create({ name, phone, lifetimePoints: 0 }));
  }

  async awardPoints(manager: EntityManager, customerId: string | null | undefined, amount: number) {
    if (!customerId) return 0;
    const customer = await manager.findOne(Customer, {
      where: { id: customerId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!customer) return 0;
    const points = Math.floor((Number(amount) || 0) / 100);
    if (points <= 0) return 0;
    customer.lifetimePoints = Number(customer.lifetimePoints || 0) + points;
    await manager.save(Customer, customer);
    return points;
  }

  private assertValidPhone(phone: string) {
    if (phone.length < 9 || phone.length > 15) {
      throw new BadRequestException('Số điện thoại cần có từ 9 đến 15 chữ số');
    }
  }

  private present(customer: Customer) {
    const lifetimePoints = Number(customer.lifetimePoints) || 0;
    return { ...customer, lifetimePoints, ...membershipDetails(lifetimePoints) };
  }
}

@Controller('customers')
@UseGuards(JwtAuthGuard)
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  findAll(@Query('q') search?: string) {
    return this.customersService.findAll(search);
  }

  @Get('lookup')
  findByPhone(@Query('phone') phone?: string) {
    return this.customersService.findByPhone(phone);
  }

  @Post()
  create(@Body() dto: CreateCustomerDto) {
    return this.customersService.create(dto);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Customer])],
  controllers: [CustomersController],
  providers: [CustomersService],
  exports: [CustomersService, TypeOrmModule],
})
export class CustomersModule {}
