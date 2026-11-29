import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DisplayNameLookup } from '@pbl6/service-kit';
import { PlanningController } from './planning.controller';
import { PlanningService } from './planning.service';

@Module({
  controllers: [PlanningController],
  providers: [
    PlanningService,
    {
      provide: DisplayNameLookup,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new DisplayNameLookup({
          organization: config.get<string>('ORGANIZATION_SERVICE_URL'),
        }),
    },
  ],
  exports: [PlanningService],
})
export class PlanningModule {}
