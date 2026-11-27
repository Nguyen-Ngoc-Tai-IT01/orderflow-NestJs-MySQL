import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import { Role } from '../../common/enums/role.enum';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { QueryOrderDto } from './dto/query-order.dto';
import { ConfirmPaymentDto } from './dto/confirm-payment.dto';
import { UpdateOrderItemPreparedDto } from './dto/update-order-item-prepared.dto';
import { UpdateOrderCustomerDto } from './dto/update-order-customer.dto';
import { OrderStatus } from './entities/order.entity';

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  // POST /orders
  // Tạo đơn hàng mới
  @Post()
  create(@Body() createOrderDto: CreateOrderDto) {
    return this.ordersService.create(createOrderDto);
  }

  // GET /orders
  // Lấy danh sách, tìm kiếm, lọc và phân trang
  @Get()
  findAll(@Query() queryDto: QueryOrderDto) {
    return this.ordersService.findAll(queryDto);
  }

  // GET /orders/:id
  // Lấy chi tiết đơn hàng
  @Get(':id')
  findOne(
    @Param('id', new ParseUUIDPipe({ version: '4' }))
    id: string,
  ) {
    return this.ordersService.findOne(id);
  }

  @Patch(':id/items/:itemId/prepared')
  updateItemPrepared(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('itemId', new ParseUUIDPipe({ version: '4' })) itemId: string,
    @Body() dto: UpdateOrderItemPreparedDto,
  ) {
    return this.ordersService.updateItemPrepared(id, itemId, dto.isPrepared);
  }

  @Get(':id/payment-qr')
  getPaymentQr(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.ordersService.getPaymentQr(id);
  }

  @Patch(':id/payment-method')
  updatePaymentMethod(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ConfirmPaymentDto,
  ) {
    return this.ordersService.updatePaymentMethod(id, dto.paymentMethod);
  }

  @Patch(':id/customer')
  updateCustomer(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateOrderCustomerDto,
  ) {
    return this.ordersService.updateCustomer(id, dto.customerName, dto.customerPhone);
  }

  @Patch(':id/payment')
  confirmPayment(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ConfirmPaymentDto,
  ) {
    return this.ordersService.markPaid(id, dto.paymentMethod);
  }

  // PATCH /orders/:id/status
  // Cập nhật trạng thái đơn hàng
  @Patch(':id/status')
  updateStatus(
    @Req() request: { user: { role: Role } },
    @Param('id', new ParseUUIDPipe({ version: '4' }))
    id: string,

    @Body() updateOrderDto: UpdateOrderDto,
  ) {
    if (request.user.role === Role.EMPLOYEE && updateOrderDto.status === OrderStatus.CANCELLED) {
      throw new ForbiddenException('Nhân viên không có quyền hủy đơn hàng');
    }
    return this.ordersService.updateStatus(id, updateOrderDto.status);
  }
}
