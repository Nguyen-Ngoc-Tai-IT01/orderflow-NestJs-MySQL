import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Customer } from '../customer.module';
import { MemberVoucher, VoucherStatus } from './entities/member-voucher.entity';
import {
  Promotion,
  PromotionTarget,
  PromotionType,
} from './entities/promotion.entity';
import { PromotionInputDto } from './dto/promotion-input.dto';

export interface PromotionOrderLine {
  category: string;
  isCombo: boolean;
  unitPrice: number;
  quantity: number;
}

@Injectable()
export class PromotionsService {
  constructor(
    @InjectRepository(Promotion)
    private readonly promotionRepository: Repository<Promotion>,
    @InjectRepository(MemberVoucher)
    private readonly voucherRepository: Repository<MemberVoucher>,
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    private readonly dataSource: DataSource,
  ) {}

  async list() {
    const promotions = await this.promotionRepository.find({ order: { startAt: 'DESC', createdAt: 'DESC' } });
    const now = Date.now();
    return promotions.map((promotion) => ({
      ...promotion,
      minimumAmount: promotion.minimumAmount == null ? null : Number(promotion.minimumAmount),
      state: !promotion.isActive ? 'PAUSED' : (now < new Date(promotion.startAt).getTime() ? 'UPCOMING' : (now > new Date(promotion.endAt).getTime() ? 'ENDED' : 'ACTIVE')),
    }));
  }

  async create(input: PromotionInputDto) {
    const values = this.validateAndMap(input);
    return this.promotionRepository.save(this.promotionRepository.create(values));
  }

  async update(id: string, input: PromotionInputDto) {
    const promotion = await this.promotionRepository.findOneBy({ id });
    if (!promotion) throw new NotFoundException('Không tìm thấy chương trình khuyến mãi');
    const values = this.validateAndMap(input, promotion);
    Object.assign(promotion, values);
    return this.promotionRepository.save(promotion);
  }

  async remove(id: string) {
    const promotion = await this.promotionRepository.findOneBy({ id });
    if (!promotion) throw new NotFoundException('Không tìm thấy chương trình khuyến mãi');
    if (await this.voucherRepository.exists({ where: { promotionId: id } })) {
      throw new BadRequestException('Chương trình đã phát hành mã đổi điểm; hãy tạm dừng thay vì xóa để giữ lịch sử mã.');
    }
    await this.promotionRepository.remove(promotion);
    return { success: true };
  }

  async rewardsForCustomer(customerId: string) {
    const customer = await this.customerRepository.findOneBy({ id: customerId });
    if (!customer) throw new NotFoundException('Không tìm thấy khách hàng thành viên');
    const spentResult = await this.voucherRepository
      .createQueryBuilder('voucher')
      .select('COALESCE(SUM(voucher.pointsSpent), 0)', 'spent')
      .where('voucher.customerId = :customerId', { customerId })
      .getRawOne<{ spent: string }>();
    const usedPoints = Number(spentResult?.spent || 0);
    const availablePoints = Math.max(0, Number(customer.lifetimePoints || 0) - usedPoints);
    const promotions = await this.getActivePromotions();
    const rewards = promotions
      .filter((promotion) => promotion.type === PromotionType.POINT_REDEMPTION)
      .map((promotion) => ({
        id: promotion.id,
        name: promotion.name,
        description: promotion.description,
        pointsCost: Number(promotion.pointsCost),
        rewardDiscountPercent: Number(promotion.rewardDiscountPercent),
        canRedeem: availablePoints >= Number(promotion.pointsCost),
        endAt: promotion.endAt,
      }));
    const vouchers = await this.voucherRepository.find({
      where: { customerId },
      order: { createdAt: 'DESC' },
    });
    return { availablePoints, rewards, vouchers };
  }

  async redeem(promotionId: string, customerId: string) {
    return this.dataSource.transaction(async (manager) => {
      const promotion = await manager.findOne(Promotion, {
        where: { id: promotionId }, lock: { mode: 'pessimistic_write' },
      });
      if (!promotion || promotion.type !== PromotionType.POINT_REDEMPTION || !this.isActive(promotion)) {
        throw new BadRequestException('Ưu đãi đổi điểm không còn hiệu lực');
      }
      const customer = await manager.findOne(Customer, {
        where: { id: customerId }, lock: { mode: 'pessimistic_write' },
      });
      if (!customer) throw new NotFoundException('Không tìm thấy khách hàng thành viên');
      const spentResult = await manager.getRepository(MemberVoucher)
        .createQueryBuilder('voucher')
        .select('COALESCE(SUM(voucher.pointsSpent), 0)', 'spent')
        .where('voucher.customerId = :customerId', { customerId })
        .getRawOne<{ spent: string }>();
      const available = Math.max(0, Number(customer.lifetimePoints || 0) - Number(spentResult?.spent || 0));
      const pointsCost = Number(promotion.pointsCost || 0);
      if (available < pointsCost) {
        throw new BadRequestException(`Khách còn ${available.toLocaleString('vi-VN')} điểm, chưa đủ ${pointsCost.toLocaleString('vi-VN')} điểm để đổi mã.`);
      }
      const voucher = manager.create(MemberVoucher, {
        code: await this.generateVoucherCode(manager),
        promotionId: promotion.id,
        customerId,
        pointsSpent: pointsCost,
        discountPercent: Number(promotion.rewardDiscountPercent),
        status: VoucherStatus.AVAILABLE,
      });
      return manager.save(voucher);
    });
  }

  async calculateOrderBenefits(
    manager: EntityManager,
    lines: PromotionOrderLine[],
    subtotal: number,
    customerId?: string | null,
    voucherCode?: string,
  ) {
    const promotions = (await this.getActivePromotions(manager));
    const menuDiscounts = promotions.filter((promotion) => promotion.type === PromotionType.MENU_DISCOUNT);
    let campaignDiscount = 0;
    for (const line of lines) {
      const percent = menuDiscounts.reduce((best, promotion) =>
        this.matchesTarget(promotion.target, line) ? Math.max(best, Number(promotion.discountPercent || 0)) : best, 0);
      campaignDiscount += Math.round((Number(line.unitPrice) * line.quantity * percent) / 100);
    }

    const giftPrograms = promotions
      .filter((promotion) => promotion.type === PromotionType.ORDER_GIFT && subtotal >= Number(promotion.minimumAmount || 0))
      .sort((a, b) => Number(b.minimumAmount || 0) - Number(a.minimumAmount || 0));
    const gifts = giftPrograms.map((promotion) => `${promotion.name}: ${promotion.giftDescription}`).join(' · ');
    let voucher: MemberVoucher | null = null;
    if (voucherCode?.trim()) {
      if (!customerId) throw new BadRequestException('Mã ưu đãi đổi điểm chỉ dùng cho khách hàng thành viên đã chọn.');
      voucher = await manager.findOne(MemberVoucher, {
        where: { code: voucherCode.trim().toUpperCase(), customerId, status: VoucherStatus.AVAILABLE },
      });
      if (!voucher) throw new BadRequestException('Mã giảm giá không hợp lệ, đã dùng hoặc thuộc khách hàng khác.');
      const rewardProgram = promotions.find((promotion) => promotion.id === voucher!.promotionId);
      if (!rewardProgram || rewardProgram.type !== PromotionType.POINT_REDEMPTION) {
        throw new BadRequestException('Chương trình đổi điểm của mã này không còn hiệu lực.');
      }
    }
    const discountedSubtotal = Math.max(0, subtotal - campaignDiscount);
    const voucherDiscount = voucher ? Math.round(discountedSubtotal * Number(voucher.discountPercent) / 100) : 0;
    const discountAmount = Math.min(subtotal, campaignDiscount + voucherDiscount);
    const appliedNames = [
      ...menuDiscounts.filter((promotion) => lines.some((line) => this.matchesTarget(promotion.target, line))).map((promotion) => promotion.name),
      ...(voucher ? [`Mã ${voucher.code} (-${voucher.discountPercent}%)`] : []),
    ];
    return {
      totalAmount: Math.max(0, subtotal - discountAmount),
      discountAmount,
      promotionSummary: appliedNames.join(' · ') || null,
      giftDescription: gifts || null,
      voucherId: voucher?.id || null,
    };
  }

  async consumeVoucher(manager: EntityManager, code: string, customerId: string | null | undefined, orderId: string) {
    if (!code) return;
    const voucher = await manager.findOne(MemberVoucher, {
      where: { code, customerId: customerId || '', status: VoucherStatus.AVAILABLE },
      lock: { mode: 'pessimistic_write' },
    });
    if (!voucher) throw new BadRequestException('Mã giảm giá đã được dùng hoặc không còn khả dụng.');
    voucher.status = VoucherStatus.USED;
    voucher.usedOrderId = orderId;
    await manager.save(voucher);
  }

  private validateAndMap(input: PromotionInputDto, existing?: Promotion): Partial<Promotion> {
    const type = input.type || existing?.type;
    const name = (input.name ?? existing?.name ?? '').trim();
    const startAt = input.startAt ? new Date(input.startAt) : existing?.startAt;
    const endAt = input.endAt ? new Date(input.endAt) : existing?.endAt;
    if (!name) throw new BadRequestException('Vui lòng nhập tên chương trình.');
    if (!type || !Object.values(PromotionType).includes(type)) throw new BadRequestException('Loại chương trình không hợp lệ.');
    if (!startAt || !endAt || Number.isNaN(new Date(startAt).getTime()) || Number.isNaN(new Date(endAt).getTime()) || new Date(endAt) <= new Date(startAt)) {
      throw new BadRequestException('Vui lòng chọn thời gian bắt đầu và kết thúc hợp lệ.');
    }
    const values: Partial<Promotion> = {
      name,
      description: input.description === undefined ? existing?.description : input.description.trim() || null,
      type,
      startAt: new Date(startAt),
      endAt: new Date(endAt),
      isActive: input.isActive ?? existing?.isActive ?? true,
      target: null,
      discountPercent: null,
      pointsCost: null,
      rewardDiscountPercent: null,
      minimumAmount: null,
      giftDescription: null,
    };
    if (type === PromotionType.MENU_DISCOUNT) {
      const target = input.target ?? existing?.target ?? PromotionTarget.ALL;
      const discountPercent = input.discountPercent ?? existing?.discountPercent;
      if (!Object.values(PromotionTarget).includes(target) || !discountPercent || discountPercent < 1 || discountPercent > 100) {
        throw new BadRequestException('Chọn phạm vi áp dụng và mức giảm từ 1 đến 100%.');
      }
      values.target = target;
      values.discountPercent = discountPercent;
    } else if (type === PromotionType.POINT_REDEMPTION) {
      const pointsCost = input.pointsCost ?? existing?.pointsCost;
      const percent = input.rewardDiscountPercent ?? existing?.rewardDiscountPercent;
      if (!pointsCost || pointsCost < 1 || !percent || percent < 1 || percent > 100) {
        throw new BadRequestException('Nhập số điểm đổi và mức giảm từ 1 đến 100%.');
      }
      values.pointsCost = pointsCost;
      values.rewardDiscountPercent = percent;
    } else {
      const minimumAmount = input.minimumAmount ?? existing?.minimumAmount;
      const giftDescription = (input.giftDescription ?? existing?.giftDescription ?? '').trim();
      if (!minimumAmount || Number(minimumAmount) < 1 || !giftDescription) {
        throw new BadRequestException('Nhập giá trị hóa đơn tối thiểu và mô tả quà tặng.');
      }
      values.minimumAmount = Number(minimumAmount);
      values.giftDescription = giftDescription;
    }
    return values;
  }

  private isActive(promotion: Promotion, now = Date.now()) {
    return promotion.isActive && new Date(promotion.startAt).getTime() <= now && new Date(promotion.endAt).getTime() >= now;
  }

  private async getActivePromotions(manager?: EntityManager) {
    const repository = manager ? manager.getRepository(Promotion) : this.promotionRepository;
    const now = new Date();
    return repository.createQueryBuilder('promotion')
      .where('promotion.isActive = :active', { active: true })
      .andWhere('promotion.startAt <= :now AND promotion.endAt >= :now', { now })
      .getMany();
  }

  private matchesTarget(target: PromotionTarget | null | undefined, line: PromotionOrderLine) {
    if (!target || target === PromotionTarget.ALL) return true;
    if (target === PromotionTarget.COMBO) return line.isCombo;
    if (line.isCombo) return false;
    const category = String(line.category || '').trim().toLocaleLowerCase('vi');
    const drink = ['drink', 'drinks', 'beverage', 'beverages', 'đồ uống', 'do uong'].includes(category);
    return target === PromotionTarget.DRINK ? drink : !drink;
  }

  private async generateVoucherCode(manager: EntityManager) {
    const repository = manager.getRepository(MemberVoucher);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = `OF${randomBytes(5).toString('hex').toUpperCase()}`;
      if (!(await repository.exists({ where: { code } }))) return code;
    }
    throw new BadRequestException('Không tạo được mã giảm giá lúc này, vui lòng thử lại.');
  }
}
