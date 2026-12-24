import { ForbiddenException, Injectable } from '@nestjs/common';
import { dataScope, permissionsOf, type Principal } from '@pbl6/auth';
import { conflict, notFound, unprocessable } from '../common/errors';
import { assertCustomerVisible } from '../common/scope';
import { CustomersService } from '../customers/customers.service';
import { IdentityClient } from '../identity/identity.client';
import { assertCanManageUser, requireUser } from '../identity/user-checks';
import { SitesService } from '../sites/sites.service';
import type { ChangeMembershipStatusDto } from './dto/membership.dto';
import {
  type MembershipResponse,
  toMembershipResponse,
} from './membership.response';
import { MembershipsRepository } from './memberships.repository';

/**
 * Links CUSTOMER accounts to customers (ADR 0006): a Tenant Admin for any
 * customer of the tenant, a Customer Admin only for CUSTOMER_USER accounts of
 * its own customer.
 */
@Injectable()
export class MembershipsService {
  constructor(
    private readonly memberships: MembershipsRepository,
    private readonly customers: CustomersService,
    private readonly identity: IdentityClient,
    private readonly sites: SitesService,
  ) {}

  async self(caller: Principal): Promise<MembershipResponse> {
    const scope = dataScope(caller);
    if (!scope.customerId) throw notFound('MEMBERSHIP_NOT_FOUND', 'Membership not found');
    const customer = await this.customers.load(scope, scope.customerId);
    const row = (await this.memberships.list(scope.tenantId, scope.customerId))
      .find(m => m.userId === caller.userId && m.status === 'ACTIVE');
    if (!row || customer.status !== 'ACTIVE') throw notFound('MEMBERSHIP_NOT_FOUND', 'Membership not found');
    return toMembershipResponse(row);
  }

  async list(caller: Principal, customerId: string): Promise<MembershipResponse[]> {
    const scope = dataScope(caller);
    await this.customers.load(scope, customerId);
    const rows = await this.memberships.list(scope.tenantId, customerId);
    return rows.map(toMembershipResponse);
  }

  branchDirectory(caller: Principal, customerId: string) {
    const membershipUserId = caller.roles.includes('CUSTOMER_ADMIN') ? undefined : caller.userId;
    return this.sites.list(dataScope(caller), customerId, membershipUserId);
  }

  async listSiteUsers(caller: Principal, siteId: string) {
    const scope = dataScope(caller);
    const site = await this.sites.load(scope, siteId);
    const rows = await this.memberships.listSite(scope.tenantId, site.customerId, site.id);
    const accounts = await Promise.all(rows.map(async row => {
      const user = await this.identity.findUser(row.userId, caller.accessToken);
      if (!user || user.tenantId !== scope.tenantId || user.userType !== 'CUSTOMER' ||
          !user.roles.includes('CUSTOMER_USER') || user.roles.includes('CUSTOMER_ADMIN')) return null;
      return { id: user.id, fullName: user.fullName, email: user.email, status: user.status };
    }));
    return accounts.filter(account => account !== null);
  }

  async link(
    caller: Principal,
    customerId: string,
    userId: string,
    representative = false,
    customerSiteId?: string,
  ): Promise<MembershipResponse> {
    const scope = dataScope(caller);
    const customer = await this.customers.load(scope, customerId);
    const user = await requireUser(
      this.identity,
      caller,
      userId,
      'CUSTOMER',
      'USER_NOT_CUSTOMER_ACCOUNT',
    );
    assertCanManageUser(caller, user);
    if (representative && (customer.status !== 'ACTIVE' || !this.canRespond(user.roles) ||
      !['ACTIVE', 'INVITED'].includes(user.status)))
      throw unprocessable('REPRESENTATIVE_NOT_ELIGIBLE', 'Select an active customer and an eligible Customer Admin');
    if (customerSiteId) {
      if (caller.userType !== 'CUSTOMER' || !caller.roles.includes('CUSTOMER_ADMIN') || scope.customerId !== customerId)
        throw new ForbiddenException('Chỉ quản trị viên của khách hàng được gán nhân viên khi liên kết tài khoản.');
      if (user.roles.length !== 1 || user.roles[0] !== 'CUSTOMER_USER')
        throw unprocessable('SITE_EMPLOYEE_REQUIRED', 'Chỉ gắn người dùng khách hàng vào chi nhánh.');
      const site = await this.sites.load(scope, customerSiteId);
      if (site.customerId !== customer.id) throw notFound('SITE_NOT_FOUND', 'Không tìm thấy chi nhánh của khách hàng.');
      if (site.status !== 'ACTIVE' || customer.status !== 'ACTIVE')
        throw unprocessable('SITE_NOT_ACTIVE', 'Chọn chi nhánh đang hoạt động.');
    }
    // Only staff may move an account away from another customer.
    const outcome = await this.memberships.link(
      scope.tenantId,
      customerId,
      userId,
      scope.customerId === null && !representative,
      customerSiteId,
      user.fullName,
    );
    if (outcome.result === 'linked-to-other-customer') {
      throw conflict(
        'USER_LINKED_TO_OTHER_CUSTOMER',
        'The account belongs to another customer',
      );
    }
    if (outcome.result === 'linked-to-other-site')
      throw conflict('USER_LINKED_TO_OTHER_SITE', 'Tài khoản đã được gắn với một chi nhánh khác.');
    return toMembershipResponse(outcome.membership);
  }

  async representatives(caller: Principal, customerId: string) {
    const scope = dataScope(caller);
    const customer = await this.customers.load(scope, customerId);
    const rows = await this.memberships.list(scope.tenantId, customerId);
    const members = await Promise.all(rows.filter(row => row.status === 'ACTIVE').map(async row => {
      const user = await this.identity.findUser(row.userId, caller.accessToken);
      return user?.userType === 'CUSTOMER' && user.tenantId === scope.tenantId &&
        this.canRespond(user.roles) ? user : null;
    }));
    const representatives = members.filter(user => user !== null);
    return {
      customer: { id: customer.id, code: customer.code, name: customer.name, status: customer.status },
      ready: customer.status === 'ACTIVE' && representatives.some(user => user.status === 'ACTIVE'),
      representatives,
    };
  }

  private canRespond(roles: string[]) {
    return permissionsOf(roles).has('equipment_handover:respond');
  }

  async changeStatus(
    caller: Principal,
    id: string,
    input: ChangeMembershipStatusDto,
  ): Promise<MembershipResponse> {
    const scope = dataScope(caller);
    const membership = await this.memberships.find(scope.tenantId, id);
    if (!membership) throw notFound('MEMBERSHIP_NOT_FOUND', 'Membership not found');
    assertCustomerVisible(scope, membership.customerId, 'MEMBERSHIP_NOT_FOUND');
    if (scope.customerId !== null) {
      // A Customer Admin may not deactivate itself or another Customer Admin.
      const user = await requireUser(
        this.identity,
        caller,
        membership.userId,
        'CUSTOMER',
        'USER_NOT_CUSTOMER_ACCOUNT',
      );
      assertCanManageUser(caller, user);
    }
    if (input.status === 'ACTIVE') {
      // Never re-link an account to a deleted customer.
      await this.customers.load(scope, membership.customerId);
    }
    const updated = await this.memberships.changeStatus(id, input.status);
    if (!updated) {
      throw conflict('INVALID_STATE_TRANSITION', `The membership is already ${input.status}`);
    }
    return toMembershipResponse(updated);
  }
}
