import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { RestaurantTable } from '../tables/entities/restaurant-table.entity';
import { Customer, CustomersModule } from '../customer.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { CustomerDisplayController } from './customer-display.controller';
import { CustomerDisplayEventsService } from './customer-display-events.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Order, OrderItem, RestaurantTable, Customer]),
    CustomersModule,
    PromotionsModule,
  ],
  controllers: [OrdersController, CustomerDisplayController],
  providers: [OrdersService, CustomerDisplayEventsService],
  exports: [OrdersService],
})
export class OrdersModule {}
