import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomersModule, Customer } from '../customer.module';
import { RolesGuard } from '../auth/guards/roles.guard';
import { MemberVoucher } from './entities/member-voucher.entity';
import { Promotion } from './entities/promotion.entity';
import { PromotionsController } from './promotions.controller';
import { PromotionsService } from './promotions.service';

@Module({
  imports: [TypeOrmModule.forFeature([Promotion, MemberVoucher, Customer]), CustomersModule],
  controllers: [PromotionsController],
  providers: [PromotionsService, RolesGuard],
  exports: [PromotionsService],
})
export class PromotionsModule {}
