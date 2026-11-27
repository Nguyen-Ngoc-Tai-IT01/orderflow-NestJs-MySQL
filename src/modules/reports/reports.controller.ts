import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Role } from '../../common/enums/role.enum';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ReportQueryDto } from './dto/report-query.dto';
import { RevenueQueryDto } from './dto/revenue-query.dto';
import { TopItemsQueryDto } from './dto/top-items-query.dto';
import { ReportsService } from './reports.service';

@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.MANAGER)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('dashboard')
  getDashboard(@Query('date') date?: string) {
    return this.reportsService.getDashboardSummary(date);
  }

  @Get('revenue')
  getRevenue(@Query() query: RevenueQueryDto) {
    return this.reportsService.getRevenue(query);
  }

  @Get('cancelled-orders')
  getCancelledOrders(@Query() query: ReportQueryDto) {
    return this.reportsService.getCancelledOrders(query);
  }

  @Get('top-items')
  getTopItems(@Query() query: TopItemsQueryDto) {
    return this.reportsService.getTopItems(query);
  }
}
