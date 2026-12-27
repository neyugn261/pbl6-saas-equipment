import { BranchScoped } from '@pbl6/auth';
import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import {
  ReportRecordsDto,
  TechnicianDrilldownQueryDto,
  TechnicianKpiQueryDto,
  WorkOrderSummaryQueryDto,
} from './dto';
import { ReportsService } from './reports.service';

@BranchScoped()
@Controller('reports/work-orders')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('report:read')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}
  @Get('overview')
  @Header('Cache-Control', 'no-store')
  overview(@CurrentUser() p: Principal, @Query() q: WorkOrderSummaryQueryDto) {
    return this.reports.overview(p, q);
  }

  @Get('records')
  @Header('Cache-Control', 'no-store')
  records(
    @CurrentUser() principal: Principal,
    @Query() query: ReportRecordsDto,
  ) {
    return this.reports.records(principal, query);
  }

  @Get('summary')
  @Header('Cache-Control', 'no-store')
  summary(
    @CurrentUser() p: Principal,
    @Query() query: WorkOrderSummaryQueryDto,
  ) {
    return this.reports.summary(p, query);
  }

  @Get(['technicians', 'kpi'])
  @Header('Cache-Control', 'no-store')
  technicianKpi(
    @CurrentUser() p: Principal,
    @Query() query: TechnicianKpiQueryDto,
  ) {
    return this.reports.technicianKpi(p, query);
  }

  @Get('technicians/:technicianId/work-orders')
  @Header('Cache-Control', 'no-store')
  technicianWorkOrders(
    @CurrentUser() p: Principal,
    @Param('technicianId', ParseUUIDPipe) technicianId: string,
    @Query() query: TechnicianDrilldownQueryDto,
  ) {
    return this.reports.technicianWorkOrders(p, technicianId, query);
  }
}

@BranchScoped()
@Controller('reports/technicians')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('report:read')
export class TechnicianReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  technicianKpi(
    @CurrentUser() p: Principal,
    @Query() query: TechnicianKpiQueryDto,
  ) {
    return this.reports.technicianKpi(p, query);
  }

  @Get(':technicianId/work-orders')
  @Header('Cache-Control', 'no-store')
  technicianWorkOrders(
    @CurrentUser() p: Principal,
    @Param('technicianId', ParseUUIDPipe) technicianId: string,
    @Query() query: TechnicianDrilldownQueryDto,
  ) {
    return this.reports.technicianWorkOrders(p, technicianId, query);
  }
}
