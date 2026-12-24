import { WarehouseOperationsController } from './warehouse/warehouse.controller';
import { WarehouseOperationsService } from './warehouse/warehouse.service';
import { WarehouseScopeGuard } from './warehouse/warehouse-scope';
import { Module } from '@nestjs/common';
import { EstimatePartsController } from './part-requests/estimate-parts.controller';
import { EstimatePartsService } from './part-requests/estimate-parts.service';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { PricingVisibilityInterceptor } from './inventory/pricing.interceptor';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthModule, jwtOptionsFromConfig } from '@pbl6/auth';
import { HealthModule, DisplayNameLookup } from '@pbl6/service-kit';
import { prismaHealthCheck } from '@pbl6/service-kit/prisma';
import { validateEnv } from './config/env.validation';
import { PrismaService } from './prisma/prisma.service';
import { PrismaModule } from './prisma/prisma.module';
import {
  InventoryController,
  InternalInventoryController,
  UsageConfirmationController,
  ServicePartsController,
} from './inventory/inventory.controller';
import { InventoryService } from './inventory/inventory.service';
import { InventoryRepository } from './inventory/inventory.repository';
import { ReferencesClient } from './inventory/references.client';
import { EventsService } from './events/events.service';
import { InventoryRequestsController } from './part-requests/requests.controller';
import { InventoryRequestsRepository } from './part-requests/requests.repository';
import { InventoryRequestsService } from './part-requests/requests.service';

import { PendingRestockController, RestockController } from './inventory/restock.controller';
import { RestockService } from './inventory/restock';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
      validate: validateEnv,
    }),
    PrismaModule,
    AuthModule.forRootAsync({
      inject: [ConfigService],
      branchServiceUrl: (config: ConfigService) =>
        config.getOrThrow<string>('ORGANIZATION_SERVICE_URL'),
      useFactory: jwtOptionsFromConfig,
    }),
    HealthModule.forRootAsync({
      inject: [PrismaService],
      useFactory: (db: PrismaService) => [prismaHealthCheck(db)],
    }),
  ],
  controllers: [
    RestockController, PendingRestockController,
    WarehouseOperationsController,
    EstimatePartsController,
    InventoryRequestsController,
    InventoryController,
    InternalInventoryController,
    UsageConfirmationController,
    ServicePartsController,
  ],
  providers: [
    RestockService,
    WarehouseOperationsService, WarehouseScopeGuard,
    EstimatePartsService,
    { provide: APP_INTERCEPTOR, useClass: PricingVisibilityInterceptor },
    InventoryRequestsRepository,
    InventoryRequestsService,
    { provide: DisplayNameLookup, inject: [ConfigService], useFactory: (config: ConfigService) =>
      new DisplayNameLookup({ identity: config.get<string>('IDENTITY_SERVICE_URL'), organization: config.get<string>('ORGANIZATION_SERVICE_URL'),
        }),
    },
    InventoryRepository,
    InventoryService,
    ReferencesClient,
    EventsService,
  ],
})
export class AppModule {}
