import { Module } from '@nestjs/common';
import { EquipmentModelController } from './equipment-model.controller';
import { EquipmentModelRepository } from './equipment-model.repository';
import { EquipmentModelService } from './equipment-model.service';
import { EquipmentCatalogController } from './equipment-catalog.controller';
import { EquipmentCatalogService } from './equipment-catalog.service';

@Module({
  controllers: [EquipmentModelController, EquipmentCatalogController],
  providers: [EquipmentModelRepository, EquipmentModelService, EquipmentCatalogService],
  exports: [EquipmentModelRepository],
})
export class EquipmentModelModule {}
