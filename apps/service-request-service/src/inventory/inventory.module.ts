import { Module } from '@nestjs/common';
import { HttpInventoryClient, INVENTORY_CLIENT } from './inventory-client';

@Module({
  providers: [{ provide: INVENTORY_CLIENT, useClass: HttpInventoryClient }],
  exports: [INVENTORY_CLIENT],
})
export class InventoryModule {}
