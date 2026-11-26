import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InventoryTransaction } from './entities/inventory-transaction.entity';
import { Inventory } from './entities/inventory.entity';
import { MenuItemIngredient } from '../menu/entities/menu-item-ingredient.entity';

// Keep the legacy entity metadata registered so existing inventory tables are
// preserved by TypeORM synchronization. Inventory APIs are no longer exposed.
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Inventory,
      InventoryTransaction,
      MenuItemIngredient,
    ]),
  ],
})
export class InventoryModule {}
