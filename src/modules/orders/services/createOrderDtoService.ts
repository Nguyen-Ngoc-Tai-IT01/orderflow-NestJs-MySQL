import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';
import { randomInt } from 'crypto';

import { DataSource, EntityManager, In, Repository } from 'typeorm';

import { Menu } from '../../menu/entities/menu.entity';
import { MenuComboItem } from '../../menu/entities/menu-combo-item.entity';
import { OrderType } from '../../../common/enums/order.enum';
import {
  RestaurantTable,
  TableStatus,
} from '../../tables/entities/restaurant-table.entity';

import { CreateOrderDto } from '../dto/create-order.dto';
import { QueryOrderDto } from '../dto/query-order.dto';

import {
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '../entities/order.entity';
import { OrderItem } from '../entities/order-item.entity';
import { CustomersService } from '../../customer.module';
import { PromotionsService } from '../../promotions/promotions.service';

import { assertCanTransition } from './order-state-machine';

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,

    private readonly dataSource: DataSource,

    private readonly customersService: CustomersService,

    private readonly promotionsService: PromotionsService,
  ) {}

  private async generateOrderCode(
    manager: EntityManager,
    orderType: OrderType,
  ): Promise<string> {
    const prefix = orderType === OrderType.TAKEAWAY ? 'mv' : 'tb';
    const pattern = `${prefix}-%`;
    const rows = await manager
      .getRepository(Order)
      .createQueryBuilder('order')
      .select('order.code', 'code')
      .where('order.code LIKE :pattern', { pattern })
      .getRawMany<{ code: string }>();
    const used = new Set(
      rows
        .map(({ code }) => code.match(new RegExp(`^${prefix}-(\\d{4})$`, 'i'))?.[1])
        .filter((suffix): suffix is string => Boolean(suffix)),
    );
    const start = randomInt(0, 10_000);

    for (let offset = 0; offset < 10_000; offset += 1) {
      const suffix = String((start + offset) % 10_000).padStart(4, '0');
      if (!used.has(suffix)) return `${prefix}-${suffix}`;
    }

    throw new BadRequestException(`Đã hết mã đơn dạng ${prefix}-0000 đến ${prefix}-9999`);
  }

  // =====================================================
  // 1. TẠO ĐƠN HÀNG
  // =====================================================

  async create(dto: CreateOrderDto): Promise<Order> {
    const orderType = dto.orderType ?? OrderType.DINE_IN;

    // Kiểm tra dữ liệu cơ bản ngay cả khi service
    // được gọi trực tiếp mà không thông qua Controller.
    if (
      orderType !== OrderType.DINE_IN &&
      orderType !== OrderType.TAKEAWAY
    ) {
      throw new BadRequestException('Loại đơn hàng không hợp lệ');
    }

    if (
      dto.paymentMethod !== undefined &&
      !Object.values(PaymentMethod).includes(dto.paymentMethod)
    ) {
      throw new BadRequestException('Phương thức thanh toán không hợp lệ');
    }

    if (orderType === OrderType.DINE_IN && !dto.tableNumber?.trim()) {
      throw new BadRequestException('Vui lòng chọn bàn ăn');
    }

    if (!Array.isArray(dto.items) || dto.items.length === 0) {
      throw new BadRequestException('Đơn hàng phải có ít nhất một món');
    }

    for (const item of dto.items) {
      if (
        !item.menuItemId ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1
      ) {
        throw new BadRequestException(
          'Thông tin món ăn hoặc số lượng không hợp lệ',
        );
      }
    }

    return this.dataSource.transaction(async (manager) => {
      let diningTable: RestaurantTable | null = null;
      if (orderType === OrderType.DINE_IN) {
        diningTable = await manager.findOne(RestaurantTable, {
          where: { tableNumber: dto.tableNumber!.trim() },
          lock: { mode: 'pessimistic_write' },
        });
        if (!diningTable) {
          throw new NotFoundException('Không tìm thấy bàn đã chọn');
        }
        if (
          diningTable.status !== TableStatus.AVAILABLE &&
          diningTable.status !== TableStatus.RESERVED
        ) {
          throw new BadRequestException('Bàn đã chọn đang có đơn phục vụ');
        }
      }

      // Lấy danh sách ID món ăn không trùng lặp.
      const menuIds = [...new Set(dto.items.map((item) => item.menuItemId))];

      // Kiểm tra món ăn có tồn tại không.
      const menuItems = await manager.find(Menu, {
        where: {
          id: In(menuIds),
        },
      });

      if (menuItems.length !== menuIds.length) {
        throw new NotFoundException('Có món ăn không tồn tại');
      }

      const menuById = new Map(menuItems.map((item) => [item.id, item]));

      // Kiểm tra trạng thái kinh doanh của món.
      for (const menuItem of menuItems) {
        if (!menuItem.isAvailable) {
          throw new BadRequestException(
            `Món "${menuItem.name}" hiện đang tạm hết`,
          );
        }

        if (
          !Number.isFinite(Number(menuItem.price)) ||
          Number(menuItem.price) < 0
        ) {
          throw new BadRequestException(
            `Giá món "${menuItem.name}" không hợp lệ`,
          );
        }
      }

      // Tạo các món trong đơn hàng.
      const items = dto.items.map((item) => {
        const menuItem = menuById.get(item.menuItemId)!;

        return manager.create(OrderItem, {
          menuItemId: menuItem.id,
          name: menuItem.name,
          unitPrice: Number(menuItem.price),
          quantity: item.quantity,
          note: item.note?.trim() || undefined,
          imageUrl: menuItem.imageUrl || undefined,
        });
      });

      // Tính tổng tiền theo đơn vị đồng nhỏ nhất
      // (nhân 100) để tránh sai số khi cộng số thực.
      const subtotalAmount =
        items.reduce(
          (sum, item) => sum + Math.round(item.unitPrice * 100) * item.quantity,
          0,
        ) / 100;

      if (!Number.isFinite(subtotalAmount) || subtotalAmount < 0) {
        throw new BadRequestException('Tổng tiền đơn hàng không hợp lệ');
      }

      const memberCustomer = dto.customerPhone
        ? await this.customersService.getOrCreateForOrder(
            manager,
            dto.customerName || '',
            dto.customerPhone,
          )
        : null;

      const benefits = await this.promotionsService.calculateOrderBenefits(
        manager,
        items.map((item) => {
          const menuItem = menuById.get(item.menuItemId)!;
          return { category: menuItem.category, isCombo: menuItem.isCombo, unitPrice: item.unitPrice, quantity: item.quantity };
        }),
        subtotalAmount,
        memberCustomer?.id,
        dto.promotionCode,
      );

      // Tạo đơn hàng.
      const order = manager.create(Order, {
        code: await this.generateOrderCode(manager, orderType),

        tableNumber:
          orderType === OrderType.TAKEAWAY
            ? 'Mang về'
            : dto.tableNumber!.trim(),

        orderType,

        paymentStatus: dto.paymentMethod && !dto.deferPayment
          ? PaymentStatus.PAID
          : PaymentStatus.UNPAID,

        paymentMethod: dto.paymentMethod ?? null,

        customerName: memberCustomer?.name || dto.customerName?.trim() || undefined,

        customerId: memberCustomer?.id || null,

        note: dto.note?.trim() || undefined,

        status: OrderStatus.PENDING,

        totalAmount: benefits.totalAmount,

        subtotalAmount,

        discountAmount: benefits.discountAmount,

        promotionSummary: benefits.promotionSummary,

        giftDescription: benefits.giftDescription,

        voucherCode: dto.promotionCode?.trim().toUpperCase() || null,

        items,
      });

      const savedOrder = await manager.save(order);

      if (savedOrder.paymentStatus === PaymentStatus.PAID) {
        await this.promotionsService.consumeVoucher(manager, savedOrder.voucherCode || '', savedOrder.customerId, savedOrder.id);
        await this.customersService.awardPoints(
          manager,
          memberCustomer?.id,
          subtotalAmount,
        );
      }

      if (diningTable) {
        diningTable.status = TableStatus.OCCUPIED;
        diningTable.customerName = memberCustomer?.name || dto.customerName?.trim() || null;
        diningTable.customerPhone = null;
        diningTable.reservationAt = null;
        diningTable.partySize = null;
        diningTable.note = null;
        await manager.save(diningTable);
      }

      // Nếu bất kỳ bước nào phía trên lỗi, transaction sẽ rollback cả đơn.
      return savedOrder;
    });
  }

  // =====================================================
  // 2. LẤY DANH SÁCH ĐƠN HÀNG
  // =====================================================

  async findAll(query: QueryOrderDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw new BadRequestException('Thông tin phân trang không hợp lệ');
    }

    // Chỉ cho phép sắp xếp theo các trường đã định nghĩa.
    const sortColumns = {
      createdAt: 'order.createdAt',
      totalAmount: 'order.totalAmount',
    } as const;

    const sortColumn = sortColumns[query.sortBy ?? 'createdAt'];

    if (!sortColumn) {
      throw new BadRequestException('Trường sắp xếp không hợp lệ');
    }

    const sortOrder = query.order ?? 'DESC';

    if (!['ASC', 'DESC'].includes(sortOrder)) {
      throw new BadRequestException('Thứ tự sắp xếp không hợp lệ');
    }

    const queryBuilder = this.orderRepository
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.items', 'item');

    // Lọc theo trạng thái.
    if (query.status) {
      if (!Object.values(OrderStatus).includes(query.status)) {
        throw new BadRequestException('Trạng thái lọc không hợp lệ');
      }

      queryBuilder.andWhere('order.status = :status', {
        status: query.status,
      });
    } else {
      queryBuilder.andWhere('order.status != :cancelledStatus', {
        cancelledStatus: OrderStatus.CANCELLED,
      });
    }

    if (query.excludeServed === 'true' && !query.status) {
      queryBuilder.andWhere('order.status != :servedStatus', {
        servedStatus: OrderStatus.SERVED,
      });
    }

    // Hide new orders awaiting payment; preserve historical orders without payment data.
    if (query.includeUnpaid !== 'true') {
      queryBuilder.andWhere(
        '(order.paymentStatus = :paidStatus OR order.paymentMethod IS NULL)',
        { paidStatus: PaymentStatus.PAID },
      );
    }

    // Tìm theo mã đơn, số bàn hoặc tên khách.
    const search = query.search?.trim();

    if (search) {
      queryBuilder.andWhere(
        `(
          order.code LIKE :search
          OR order.tableNumber LIKE :search
          OR order.customerName LIKE :search
        )`,
        {
          search: `%${search}%`,
        },
      );
    }

    // Phân trang và sắp xếp.
    queryBuilder
      .orderBy(sortColumn, sortOrder)
      .addOrderBy('order.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await queryBuilder.getManyAndCount();

    const menuItemIds = [...new Set(data.flatMap((order) => (order.items || []).map((item) => item.menuItemId)))];
    if (menuItemIds.length) {
      const comboMenus = await this.dataSource.getRepository(Menu).find({
        where: { id: In(menuItemIds), isCombo: true },
        select: { id: true },
      });
      const comboIds = comboMenus.map((combo) => combo.id);
      if (comboIds.length) {
        const components = await this.dataSource.getRepository(MenuComboItem).find({
          where: { comboMenuId: In(comboIds) },
          relations: { item: true },
        });
        const componentsByCombo = new Map<string, Array<{ name: string; quantity: number }>>();
        components.forEach((component) => {
          const list = componentsByCombo.get(component.comboMenuId) || [];
          list.push({ name: component.item.name, quantity: component.quantity });
          componentsByCombo.set(component.comboMenuId, list);
        });
        data.forEach((order) => (order.items || []).forEach((item) => {
          const comboComponents = componentsByCombo.get(item.menuItemId);
          if (comboComponents) item.comboComponents = comboComponents;
        }));
      }
    }

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // =====================================================
  // 3. LẤY CHI TIẾT ĐƠN HÀNG
  // =====================================================

  async findOne(id: string): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: {
        id,
      },
      relations: {
        items: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Không tìm thấy đơn hàng');
    }

    return order;
  }

  async getPaymentQr(id: string) {
    const order = await this.findOne(id);
    if (order.paymentStatus === PaymentStatus.PAID) {
      throw new BadRequestException('Đơn hàng này đã được thanh toán');
    }

    const configuredPath = process.env.PAYMENT_QR_IMAGE_PATH?.trim() || '/payment-qr.png';
    const isLocalImage =
      configuredPath.startsWith('/') &&
      !configuredPath.startsWith('//') &&
      !configuredPath.includes('..');
    return {
      configured: isLocalImage,
      imageUrl: isLocalImage ? configuredPath : undefined,
      accountName: process.env.PAYMENT_ACCOUNT_NAME?.trim() || undefined,
      accountNumber: process.env.PAYMENT_ACCOUNT_NUMBER?.trim() || undefined,
      amount: order.totalAmount,
      addInfo: order.code,
    };
  }

  async markPaid(id: string, paymentMethod: PaymentMethod): Promise<Order> {
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.findOne(Order, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.status === OrderStatus.CANCELLED) {
        throw new BadRequestException('Không thể thanh toán đơn đã hủy');
      }
      if (order.paymentStatus === PaymentStatus.PAID) return order;
      if (order.paymentMethod !== paymentMethod) {
        throw new BadRequestException('Phương thức thanh toán không khớp đơn hàng');
      }

      order.paymentStatus = PaymentStatus.PAID;
      const savedOrder = await manager.save(order);
      await this.promotionsService.consumeVoucher(manager, order.voucherCode || '', order.customerId, order.id);
      await this.customersService.awardPoints(
        manager,
        order.customerId,
        Number(order.subtotalAmount),
      );
      return savedOrder;
    });
  }

  async updatePaymentMethod(id: string, paymentMethod: PaymentMethod): Promise<Order> {
    if (!Object.values(PaymentMethod).includes(paymentMethod)) {
      throw new BadRequestException('Phương thức thanh toán không hợp lệ');
    }

    return this.dataSource.transaction(async (manager) => {
      const order = await manager.findOne(Order, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.status === OrderStatus.CANCELLED) {
        throw new BadRequestException('Không thể đổi phương thức cho đơn đã hủy');
      }
      if (order.paymentStatus === PaymentStatus.PAID) {
        throw new BadRequestException('Đơn hàng đã thanh toán, không thể đổi phương thức');
      }

      order.paymentMethod = paymentMethod;
      return manager.save(order);
    });
  }

  async updateCustomer(id: string, customerName: string, customerPhone: string): Promise<Order> {
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.findOne(Order, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.status === OrderStatus.CANCELLED) {
        throw new BadRequestException('Không thể cập nhật khách cho đơn đã hủy');
      }
      if (order.paymentStatus === PaymentStatus.PAID) {
        throw new BadRequestException('Đơn hàng đã thanh toán, không thể cập nhật khách');
      }

      const customer = await this.customersService.getOrCreateForOrder(
        manager,
        customerName,
        customerPhone,
      );
      order.customerName = customer.name;
      order.customerId = customer.id;
      return manager.save(order);
    });
  }

  async updateItemPrepared(
    orderId: string,
    itemId: string,
    isPrepared: boolean,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.findOne(Order, {
        where: { id: orderId },
        relations: { items: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.status !== OrderStatus.PREPARING) {
        throw new BadRequestException('Chỉ cập nhật món khi đơn đang chế biến');
      }

      const item = order.items.find((orderItem) => orderItem.id === itemId);
      if (!item) throw new NotFoundException('Món không thuộc đơn hàng này');

      item.isPrepared = isPrepared;
      await manager.save(OrderItem, item);
      return { id: item.id, isPrepared: item.isPrepared };
    });
  }

  // =====================================================
  // 4. CẬP NHẬT TRẠNG THÁI ĐƠN HÀNG
  // =====================================================

  async updateStatus(id: string, status: OrderStatus): Promise<Order> {
    if (!Object.values(OrderStatus).includes(status)) {
      throw new BadRequestException('Trạng thái đơn hàng không hợp lệ');
    }

    return this.dataSource.transaction(async (manager) => {
      // Khóa đơn hàng để tránh hai yêu cầu cập nhật trạng thái đồng thời.
      const order = await manager.findOne(Order, {
        where: {
          id,
        },
        relations: {
          items: true,
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (!order) {
        throw new NotFoundException('Không tìm thấy đơn hàng');
      }

      // Kiểm tra quy tắc chuyển trạng thái.
      assertCanTransition(order.status, status);

      if (
        status === OrderStatus.READY &&
        (!order.items.length || order.items.some((item) => !item.isPrepared))
      ) {
        throw new BadRequestException(
          'Hãy đánh dấu hoàn thành tất cả món trước khi chuyển đơn sang sẵn sàng',
        );
      }

      if (
        order.orderType === OrderType.DINE_IN &&
        (status === OrderStatus.SERVED || status === OrderStatus.CANCELLED)
      ) {
        const table = await manager.findOne(RestaurantTable, {
          where: { tableNumber: order.tableNumber },
          lock: { mode: 'pessimistic_write' },
        });
        if (table?.status === TableStatus.OCCUPIED) {
          table.status = TableStatus.AVAILABLE;
          table.customerName = null;
          table.customerPhone = null;
          table.reservationAt = null;
          table.partySize = null;
          table.note = null;
          await manager.save(table);
        }
      }

      order.status = status;

      return manager.save(order);
    });
  }

}
