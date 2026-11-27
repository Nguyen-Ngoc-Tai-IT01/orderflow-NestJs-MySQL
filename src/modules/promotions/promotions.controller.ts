import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { Role } from '../../common/enums/role.enum';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PromotionInputDto, RedeemVoucherDto } from './dto/promotion-input.dto';
import { PromotionsService } from './promotions.service';

@Controller('promotions')
@UseGuards(JwtAuthGuard)
export class PromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  @Get('rewards/:customerId')
  rewardsForCustomer(@Param('customerId', new ParseUUIDPipe({ version: '4' })) customerId: string) {
    return this.promotionsService.rewardsForCustomer(customerId);
  }

  @Get()
  list() { return this.promotionsService.list(); }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  create(@Body() input: PromotionInputDto) { return this.promotionsService.create(input); }

  @Post(':id/redeem')
  redeem(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: RedeemVoucherDto) {
    return this.promotionsService.redeem(id, input.customerId);
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  update(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: PromotionInputDto) {
    return this.promotionsService.update(id, input);
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.promotionsService.remove(id);
  }
}
