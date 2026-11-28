import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Optional,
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
import { CustomerDisplayEventsService } from './customer-display-events.service';

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    @Optional() private readonly customerDisplay?: CustomerDisplayEventsService,
  ) {}

  private async notifyCustomerDisplay(order: Awaited<ReturnType<OrdersService['create']>>) {
    if (!this.customerDisplay) return;
    if (order.paymentStatus !== 'UNPAID' || order.paymentMethod !== 'TRANSFER') return;
    const payment = await this.ordersService.getPaymentQr(order.id);
    this.customerDisplay?.showPayment({
      code: order.code,
      amount: Number(payment.amount),
      imageUrl: payment.imageUrl,
      configured: payment.configured,
      accountName: payment.accountName,
      accountNumber: payment.accountNumber,
      addInfo: payment.addInfo,
      orderLabel: order.orderType === 'Takeaway' ? 'Mang về' : `Bàn ${order.tableNumber}`,
    });
  }

  // POST /orders
  // Tạo đơn hàng mới
  @Post()
  async create(@Body() createOrderDto: CreateOrderDto) {
    const order = await this.ordersService.create(createOrderDto);
    await this.notifyCustomerDisplay(order);
    return order;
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

  @Post(':id/customer-display')
  async showPaymentToCustomer(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    const order = await this.ordersService.findOne(id);
    if (order.paymentStatus !== 'UNPAID' || order.paymentMethod !== 'TRANSFER') {
      throw new BadRequestException('Chỉ có thể hiển thị đơn chuyển khoản chưa thanh toán.');
    }
    await this.notifyCustomerDisplay(order);
    return { message: 'Đã gửi thông tin thanh toán đến màn hình khách hàng.' };
  }

  @Delete(':id/customer-display')
  async hidePaymentFromCustomer(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    const order = await this.ordersService.findOne(id);
    this.customerDisplay?.dismissPayment(order.code);
    return { message: 'Đã ẩn cửa sổ thanh toán trên màn hình khách hàng.' };
  }

  @Patch(':id/payment-method')
  updatePaymentMethod(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ConfirmPaymentDto,
  ) {
    return this.ordersService.updatePaymentMethod(id, dto.paymentMethod).then(async (order) => {
      if (order.paymentMethod === 'TRANSFER' && order.paymentStatus === 'UNPAID') {
        await this.notifyCustomerDisplay(order);
      } else {
        this.customerDisplay?.dismissPayment(order.code);
      }
      return order;
    });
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
    return this.ordersService.markPaid(id, dto.paymentMethod).then((order) => {
      this.customerDisplay?.paymentReceived(order.code);
      return order;
    });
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
    return this.ordersService.updateStatus(id, updateOrderDto.status).then((order) => {
      if (order.status === OrderStatus.CANCELLED) this.customerDisplay?.dismissPayment(order.code);
      return order;
    });
  }
}
