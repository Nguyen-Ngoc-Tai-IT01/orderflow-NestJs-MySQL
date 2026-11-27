import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Menu } from './entities/menu.entity';
import { MenuComboItem } from './entities/menu-combo-item.entity';
import { MenuService } from './menu.service';
import { MenuController } from './menu.controller';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([Menu, MenuComboItem])],
  controllers: [MenuController],
  providers: [MenuService, RolesGuard],
  exports: [MenuService],
})
export class MenuModule {}
