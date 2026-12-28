import { equipmentScope } from '../equipment/equipment-scope';
import { ServiceHttpClient } from '@pbl6/service-kit';
import { BadRequestException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Principal } from '@pbl6/auth';
import { EquipmentRepository } from '../equipment/equipment.repository';
import { equipmentResponse } from '../equipment/equipment.service';
import { ORGANIZATION_CLIENT, type OrganizationClient } from '../organization/organization-client';
import { newQrToken, QrRepository } from './qr.repository';

@Injectable()
export class QrService {
  constructor(
    private readonly repository: QrRepository,
    private readonly config: ConfigService,
    private readonly equipment: EquipmentRepository,
    @Inject(ORGANIZATION_CLIENT) private readonly organization: OrganizationClient,
  ) {}

  private code(qr: { id: string; equipmentId: string; token: string; createdAt: Date }) {
    const base = this.config.getOrThrow<string>('ASSET_QR_PORTAL_BASE_URL');
    return {
      id: qr.id,
      equipmentId: qr.equipmentId,
      token: qr.token,
      url: new URL(`portal/qr/${qr.token}`, base.endsWith('/') ? base : `${base}/`).toString(),
      createdAt: qr.createdAt.toISOString(),
    };
  }

  /** Read the existing printable token; never issue or rotate a code on GET. */
  async current(principal: Principal, equipmentId: string) {
    if (principal.userType !== 'TENANT_STAFF' || !principal.permissions.has('qr:manage'))
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'QR management permission required' });
    return this.readCurrent(principal, equipmentId);
  }

  async customerPrintable(principal: Principal, equipmentId: string) {
    if (principal.userType !== 'CUSTOMER' || !principal.roles.includes('CUSTOMER_ADMIN'))
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Customer admin role required to print QR labels' });
    const { state, code, canPrint } = await this.readCurrent(principal, equipmentId);
    return { state, code: code ? { url: code.url } : null, canPrint };
  }

  private async readCurrent(principal: Principal, equipmentId: string) {
    const { equipmentStatus, qr } = await this.repository.current(equipmentScope(principal), equipmentId);
    const state = equipmentStatus === 'RETIRED'
      ? 'INELIGIBLE'
      : !qr ? 'NOT_ISSUED' : qr.revokedAt ? 'REVOKED' : 'ACTIVE';
    return {
      equipmentId,
      state,
      code: state === 'ACTIVE' && qr ? this.code(qr) : null,
      canIssue: equipmentStatus !== 'RETIRED',
      canPrint: state === 'ACTIVE',
      reason: state === 'INELIGIBLE' ? 'EQUIPMENT_RETIRED' : null,
    };
  }

  async issue(principal: Principal, equipmentId: string, onlyIfMissing = false) {
    const scope = equipmentScope(principal);
    const equipment = await this.equipment.findScoped(scope, equipmentId);
    const site = equipment && equipment.status !== 'RETIRED'
      ? await this.organization.getSite(
          equipment.customerId, equipment.customerSiteId, equipment.locationId ?? undefined, principal,
        ).catch(() => null)
      : null;
    const branchId = equipment?.serviceBranchId ?? site?.defaultServicingBranchId ?? equipment?.soldBranchId;
    const routing = equipment && site?.siteStatus === 'ACTIVE' && branchId
      ? { snapshotVersion: equipment.snapshotVersion, branchId }
      : undefined;
    const token = newQrToken();
    const qr = await this.repository.issue(
      scope,
      equipmentId,
      principal.userId,
      token,
      principal.roles,
      routing,
      onlyIfMissing,
    );
    return this.code(qr);
  }

  async revoke(principal: Principal, equipmentId: string): Promise<void> {
    await this.repository.revoke(
      equipmentScope(principal),
      equipmentId,
      principal.userId,
      principal.roles,
    );
  }

  private async memberships(p:Principal) {
    const actor=await new ServiceHttpClient({name:'organization-service',baseUrl:this.config.getOrThrow<string>('ORGANIZATION_SERVICE_URL')})
      .get<{tenantId:string;customerId:string;userId:string;fullName:string;sites:{customerSiteId:string;status:string;hasManager:boolean;site:{name:string}}[]}>('/site-members/self',{accessToken:p.accessToken});
    if(!p.customerId || actor.tenantId!==p.tenantId || actor.customerId!==p.customerId || actor.userId!==p.userId) throw new ForbiddenException();
    return actor;
  }
  async memberList(p:Principal) {
    const {sites}=await this.memberships(p);
    const rows=await this.repository.memberList(equipmentScope(p),sites.filter(s=>s.status==='ACTIVE').map(s=>s.customerSiteId));
    return {sites,items:rows.map(({registration,...item})=>({...item,
      pendingReceipt: registration?.status==='DRAFT' && (registration.importedCommitment as {sellerHandoverStatus?:string}|null)?.sellerHandoverStatus==='PENDING'}))};
  }
  async member(p:Principal,token:string) {
    if(!/^[A-Za-z0-9_-]{22,255}$/.test(token)) throw new BadRequestException();
    const actor=await this.memberships(p);
    const eq=await this.repository.resolve(equipmentScope(p),token);
    const site=actor.sites.find(s=>s.customerSiteId===eq.customerSiteId);
    if(site?.status!=='ACTIVE') return {customerSiteId:eq.customerSiteId,membership:site?.status ?? 'NONE'};
    return {membership:'ACTIVE',hasManager:site.hasManager,customerSiteId:eq.customerSiteId,customerId:eq.customerId,
      id:eq.id,assetCode:eq.assetCode,serialNumber:eq.serialNumber,status:eq.status,
      equipmentName:eq.displayName||eq.assetCode,siteName:site.site.name,fullName:actor.fullName};
  }

  async resolve(principal: Principal, token: string) {
    if (!/^[A-Za-z0-9_-]{22,255}$/.test(token)) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Invalid QR token',
      });
    }
    return equipmentResponse(
      await this.repository.resolve(equipmentScope(principal), token),
      principal.userType === 'CUSTOMER',
    );
  }
}
