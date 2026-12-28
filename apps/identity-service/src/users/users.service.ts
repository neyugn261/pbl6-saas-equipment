import { ServiceHttpClient } from '@pbl6/service-kit';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { ROLE_USER_TYPES, canAssignRole, dataScope } from '@pbl6/auth';
import type { Principal, RoleCode } from '@pbl6/auth';
import { AuthRepository } from '../auth/auth.repository';
import { PasswordService } from '../auth/password.service';
import { TokenService } from '../auth/token.service';
import type { LoginResult } from '../auth/auth.types';
import { UsersRepository } from './users.repository';
import type { InviteUserDto } from './dto/invite-user.dto';
import type { AssignRolesDto } from './dto/assign-roles.dto';
import type { UpdateStatusDto } from './dto/update-status.dto';
import type { ActivateAccountDto } from './dto/activate-account.dto';
import type { ListUsersDto } from './dto/list-users.dto';
import type { ListPlatformUsersDto } from './dto/list-platform-users.dto';
import type { InviteTenantAdminDto } from './dto/invite-tenant-admin.dto';
import type { Page } from '@pbl6/service-kit';
import type { UserProfile, UserSummary } from './users.types';
import type { InviteUserResult } from './users.types';
import type { IdentityEnv } from '../config/env.validation';
import type { UserWithRoles } from './users.repository';
import { isCustomerAdminVisible } from './customer-admin-scope';
import { encryptActivationUrl } from './activation-secret';

const ACTIVATION_TOKEN_TTL_HOURS = 24;

@Injectable()
export class UsersService {
  emailAvailable(principal: Principal, email: string) {
    this.assertPlatformAdmin(principal);
    return this.usersRepo.emailAvailable(email);
  }
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly usersRepo: UsersRepository,
    private readonly authRepo: AuthRepository,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly config: ConfigService<IdentityEnv, true>,
  ) {}

  /** List users in the caller's tenant. */
  async listUsers(
    principal: Principal,
    query: ListUsersDto,
  ): Promise<Page<UserSummary>> {
    const scope = dataScope(principal);
    return this.usersRepo.findUsers(
      scope.tenantId,
      query,
      scope.customerId,
      scope.customerId === null ? null : principal.userId,
    );
  }

  /** Get a single user by id. 404 if not in the caller's tenant. */
  async getUser(principal: Principal, userId: string): Promise<UserProfile> {
    const user = await this.usersRepo.findUserById(userId);
    this.assertInScope(user, principal);
    return this.usersRepo.toProfile(user);
  }

  /** Create an INVITED account and a private activation delivery job. */
  async resendStaff(p:Principal,id:string,first=false){
 if(!p.roles.includes('TENANT_ADMIN'))throw new ForbiddenException();
 const token=randomBytes(32).toString('hex'),cipher=this.activationCiphertext(token);
 if(first){
 const baseUrl=this.config.get('ORGANIZATION_SERVICE_URL',{infer:true});
 if(!baseUrl)throw new ConflictException('Chưa cấu hình dịch vụ chi nhánh.');
 const http=new ServiceHttpClient({name:'organization-service',baseUrl});
 const result=await http.get<{branch:{id:string}|null}>('/branches/review/primary/'+id,{accessToken:p.accessToken});
 if(!result.branch)throw new ConflictException('Hãy gán chi nhánh đang hoạt động trước khi gửi.');
 }
 if(!cipher&&!(first&&this.config.get('IDENTITY_EXPOSE_ACTIVATION_TOKEN',{infer:true})))throw new ConflictException('Chưa cấu hình gửi thư kích hoạt.');
 const ok=await this.usersRepo.resendStaff(dataScope(p).tenantId,id,p.userId,this.hashToken(token),this.activationExpiry(),cipher,first);
 if(!ok&&first)throw new ConflictException('Hồ sơ đã thay đổi hoặc đã có lời mời. Vui lòng cập nhật danh sách.');
 if(!ok)throw new ConflictException('Chỉ gửi lại lời mời đang chờ sau ít nhất 60 giây.');
 if(first){const staff=await this.usersRepo.findUserById(id);if(!staff)throw new ConflictException();return this.inviteResult(this.usersRepo.toProfile(staff),token)}
 return {queued:true}
 }
  async inviteUser(
    principal: Principal,
    dto: InviteUserDto,
  ): Promise<InviteUserResult> {
    const scope = dataScope(principal);
    const tenantId = scope.tenantId;

    if (dto.userType === 'PLATFORM_STAFF') {
      throw new ForbiddenException({
        code: 'USER_TYPE_NOT_ALLOWED',
        message: 'Tenant accounts cannot invite platform staff',
      });
    }
    if (
      scope.customerId !== null &&
      (dto.userType !== 'CUSTOMER' ||
        dto.roles?.length !== 1 ||
        dto.roles[0] !== 'CUSTOMER_USER')
    ) {
      throw new ForbiddenException({
        code: 'USER_TYPE_NOT_ALLOWED',
        message: 'Customer Admin may invite Customer Users only',
      });
    }
    if (dto.roles?.includes('DISPATCHER'))
      throw new ForbiddenException({
        code: 'ROLE_RETIRED',
        message: 'Use SERVICE_MANAGER for service reception and dispatch',
      });
    this.validateRoleAssignment(principal, dto.roles ?? [], dto.userType);

    if(dto.deferActivation&&(dto.userType!=='TENANT_STAFF'||!principal.roles.includes('TENANT_ADMIN'))) throw new ForbiddenException();
 return this.createInvitation(principal.userId, tenantId, dto);
  }

  /** Only Platform Admin provisions a Tenant Admin for a known active tenant. */
  async inviteTenantAdmin(
    principal: Principal,
    tenantId: string,
    dto: InviteTenantAdminDto,
    resendUserId?: string,
  ): Promise<InviteUserResult> {
    this.assertPlatformAdmin(principal);
    const tenant = await this.authRepo.findTenantById(tenantId);
    if (!tenant) {
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant not found',
      });
    }
    if (tenant.status !== 'ACTIVE') {
      throw new ConflictException({
        code: 'TENANT_NOT_ACTIVE',
        message: 'Tenant must be active before inviting an admin',
      });
    }
    this.validateRoleAssignment(principal, ['TENANT_ADMIN'], 'TENANT_STAFF');
    const rawToken = randomBytes(32).toString('hex');
    const invitation = await this.usersRepo.createOrRenewManagedInvitation({
      tenantId,
      email: dto.email,
      fullName: dto.fullName,
      phone: dto.phone ?? null,
      assignedBy: principal.userId,
      tokenHash: this.hashToken(rawToken),
      expiresAt: this.activationExpiry(),
      activationCiphertext: this.activationCiphertext(rawToken),
      resendUserId,
    });
    if (!invitation) {
      if (resendUserId) {
        throw new ConflictException({ code: 'INVITATION_NOT_PENDING', message: 'Lời mời này không còn chờ kích hoạt.' });
      }
      throw new ConflictException({
        code: 'EMAIL_ALREADY_EXISTS',
        message: 'Email này đã được dùng cho một tài khoản Servio.',
      });
    }
    const user = await this.usersRepo.findUserById(invitation.id);
    if (!user) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Lời mời không còn tồn tại.' });
    this.logger.log(`Invited Tenant Admin ${invitation.id} in tenant ${tenantId}`);
    return this.inviteResult(this.usersRepo.toProfile(user), rawToken);
  }

  async cancelTenantAdminInvitation(principal: Principal, tenantId: string, userId: string): Promise<void> {
    this.assertPlatformAdmin(principal);
    await this.cancelInvitation(tenantId, userId, true, principal.userId);
  }

  listStaffInvitations(principal: Principal, query: ListUsersDto) {
    return this.usersRepo.listStaffInvitations(this.staffInvitationTenant(principal), query);
  }

  async cancelStaffInvitation(principal: Principal, userId: string): Promise<void> {
    await this.cancelInvitation(this.staffInvitationTenant(principal), userId, false, principal.userId);
  }

  private staffInvitationTenant(principal: Principal): string {
    if (principal.userType !== 'TENANT_STAFF' || !principal.roles.includes('TENANT_ADMIN')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Chỉ quản trị doanh nghiệp mới được quản lý lời mời nhân viên.' });
    }
    return dataScope(principal).tenantId;
  }

  private async cancelInvitation(tenantId: string, userId: string, tenantAdmin: boolean, actorId?: string): Promise<void> {
    const result = await this.usersRepo.cancelInvitation(tenantId, userId, tenantAdmin, actorId);
    if (result === 'not-found' || (tenantAdmin && result === 'missing')) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Lời mời không còn tồn tại.' });
    }
    if (result === 'not-invited') {
      throw new ConflictException({ code: 'INVITATION_NOT_PENDING', message: 'Chỉ hủy được lời mời của tài khoản đang chờ kích hoạt.' });
    }
    if (result === 'cancelled') this.logger.log(`Cancelled invitation ${userId} in tenant ${tenantId}`);
  }

  async customerRepresentative(principal: Principal, dto: InviteTenantAdminDto, resendUserId?: string) {
    const { tenantId } = dataScope(principal);
    this.validateRoleAssignment(principal, ['CUSTOMER_ADMIN'], 'CUSTOMER');
    const rawToken = randomBytes(32).toString('hex');
    const invitation = await this.usersRepo.createOrRenewManagedInvitation({
      tenantId,
      email: dto.email,
      fullName: dto.fullName,
      phone: dto.phone ?? null,
      assignedBy: principal.userId,
      tokenHash: this.hashToken(rawToken),
      expiresAt: this.activationExpiry(),
      activationCiphertext: this.activationCiphertext(rawToken),
      customer: true,
      resendUserId,
    });
    if (!invitation) throw new ConflictException({
      code: 'REPRESENTATIVE_ACCOUNT_CONFLICT',
      message: 'The email cannot be used for a Customer Admin invitation',
    });
    const user = await this.usersRepo.findUserById(invitation.id);
    if (!user) throw new Error('Customer Admin not found after invitation');
    const profile = this.usersRepo.toProfile(user);
    return invitation.issued ? this.inviteResult(profile, rawToken) : { user: profile };
  }

  async listPlatformTenantAdmins(principal: Principal, query: ListUsersDto, tenantId?: string) {
    this.assertPlatformAdmin(principal);
    if (tenantId && !(await this.authRepo.findTenantById(tenantId))) {
      throw new NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Tenant not found' });
    }
    return this.usersRepo.listTenantAdmins(query, tenantId);
  }
  tenantAdminSummary(principal: Principal,query: ListUsersDto) {
    this.assertPlatformAdmin(principal);return this.usersRepo.tenantAdminSummary(query);
  }

  async listPlatformTenantUsers(principal: Principal, tenantId: string, query: ListPlatformUsersDto) {
    this.assertPlatformAdmin(principal);
    if (!(await this.authRepo.findTenantById(tenantId))) {
      throw new NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Tenant not found' });
    }
    void query;
    throw new ForbiddenException({ code: 'PLATFORM_DETAIL_FORBIDDEN', message: 'Platform administration exposes aggregate usage only' });
  }

  tenantsAwaitingActivation(principal: Principal, query: ListUsersDto) {
    this.assertPlatformAdmin(principal);
    return this.usersRepo.tenantsAwaitingActivation(query);
  }

  async tenantAdminRecoveryTarget(principal: Principal, tenantId: string, userId: string) {
    this.assertPlatformAdmin(principal);
    const [tenant, user] = await Promise.all([
      this.authRepo.findTenantById(tenantId), this.usersRepo.findUserById(userId),
    ]);
    if (!tenant || !user || user.tenantId !== tenantId || user.userType !== 'TENANT_STAFF' ||
      !user.roles.some(role => role.role.code === 'TENANT_ADMIN'))
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Tenant Admin not found' });
    if (tenant.status !== 'ACTIVE' || user.status !== 'ACTIVE')
      throw new ConflictException({ code: 'ACCOUNT_NOT_ACTIVE', message: 'An active account is required' });
    return { email: user.email };
  }

  async staffPasswordReissueTarget(principal: Principal, userId: string) {
    if (principal.userType !== 'TENANT_STAFF' || !principal.roles.includes('TENANT_ADMIN') || principal.userId === userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Chỉ quản trị doanh nghiệp mới được cấp lại mật khẩu cho nhân viên.' });
    }
    const user = await this.usersRepo.findUserById(userId);
    this.assertInScope(user, principal);
    if (user.userType !== 'TENANT_STAFF' || user.roles.some(({ role }) => role.code === 'TENANT_ADMIN')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Chức năng này dành cho tài khoản nhân viên.' });
    }
    if (user.status !== 'ACTIVE') {
      throw new ConflictException({ code: 'ACCOUNT_NOT_ACTIVE', message: 'Chỉ cấp lại mật khẩu cho tài khoản đang hoạt động.' });
    }
    return { tenantId: dataScope(principal).tenantId, email: user.email };
  }

  inviteSiteEmployee(p: Principal, siteId: string, email: string, fullName: string) {
    const { tenantId, customerId } = dataScope(p);
    if (!customerId || (!p.roles.includes('CUSTOMER_ADMIN') &&
      !(p.roles.includes('CUSTOMER_SITE_MANAGER') && p.customerSiteId === siteId))) throw new ForbiddenException();
    return this.createInvitation(p.userId, tenantId,
      { email, fullName, userType: 'CUSTOMER', roles: ['CUSTOMER_USER'] },
      { provisionCustomerId: customerId, provisionSiteId: siteId });
  }

  private async createInvitation(
    inviterId: string,
    tenantId: string,
    dto: Pick<
      InviteUserDto,
      'email' | 'fullName' | 'phone' | 'userType' | 'roles' | 'deferActivation'
    >,
    site?: { provisionCustomerId: string; provisionSiteId: string },
  ): Promise<InviteUserResult> {
    // A deferred staff record is recoverable from the invitation directory until assigned.
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = this.activationExpiry();
    const created = await this.usersRepo.createInvitation({
 deferActivation:dto.deferActivation,
      ...site,
      tenantId,
      userType: dto.userType,
      email: dto.email,
      fullName: dto.fullName,
      phone: dto.phone ?? null,
      roleCodes: dto.roles ?? [],
      assignedBy: inviterId,
      tokenHash,
      expiresAt,
      activationCiphertext: this.activationCiphertext(rawToken),
    });

    // Re-read with roles
    const userWithRoles = await this.usersRepo.findUserById(created.id);
    if (!userWithRoles) {
      throw new Error('User not found after creation');
    }

    this.logger.log(`Created account ${created.id} in tenant ${tenantId}`);
    if(dto.deferActivation)return {user:this.usersRepo.toProfile(userWithRoles)};
 return this.inviteResult(this.usersRepo.toProfile(userWithRoles), rawToken);
  }

  private inviteResult(user: UserProfile, token: string): InviteUserResult {
    return this.config.get('IDENTITY_EXPOSE_ACTIVATION_TOKEN', { infer: true })
      ? { user, activationToken: token }
      : { user };
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private activationCiphertext(token: string): string | undefined {
    const key = this.config.get('IDENTITY_ACTIVATION_ENCRYPTION_KEY', {
      infer: true,
    });
    const base = this.config.get('IDENTITY_ACTIVATION_URL_BASE', {
      infer: true,
    });
    return key && base
      ? encryptActivationUrl(`${base}${encodeURIComponent(token)}`, key)
      : undefined;
  }

  private activationExpiry(): Date {
    return new Date(Date.now() + ACTIVATION_TOKEN_TTL_HOURS * 60 * 60 * 1000);
  }

  /**
   * Activate an INVITED account: validate the token, set the password, return
   * session tokens so the user is immediately logged in.
   */
  async activateAccount(
    dto: ActivateAccountDto,
    client: import('../auth/auth.types').ClientContext,
  ): Promise<LoginResult> {
    const tokenHash = createHash('sha256').update(dto.token).digest('hex');
    const record = await this.usersRepo.findActivationToken(tokenHash);

    if (
      !record ||
      record.purpose !== 'ACCOUNT_ACTIVATION' ||
      record.usedAt !== null ||
      record.expiresAt.getTime() <= Date.now()
    ) {
      throw new UnprocessableEntityException({
        code: 'INVALID_ACTIVATION_TOKEN',
        message: 'Activation token is invalid or has expired',
      });
    }

    const { user } = record;
    if (user.roles.some(r => r.role.code === 'CUSTOMER_SITE_MANAGER') &&
        (user.customerLink?.status !== 'ACTIVE' || !user.customerLink.customerSiteId)) {
      throw new UnprocessableEntityException({
        code: 'SITE_ASSIGNMENT_PENDING',
        message: 'Phân công cơ sở chưa có hiệu lực. Vui lòng thử lại sau.',
      });
    }
    if (user.status !== 'INVITED') {
      throw new UnprocessableEntityException({
        code: 'ACCOUNT_ALREADY_ACTIVE',
        message: 'Account has already been activated',
      });
    }

    const passwordHash = await this.passwords.hash(dto.password);
    const activated = await this.usersRepo.setPasswordAndActivate(
      user.id,
      passwordHash,
      record.id,
    );
    if (!activated) {
      throw new UnprocessableEntityException({
        code: 'INVALID_ACTIVATION_TOKEN',
        message: 'Activation token is invalid or has expired',
      });
    }
    const activatedUser = await this.usersRepo.findUserById(user.id);
    if (!activatedUser) throw new Error('User not found after activation');

    // Create a login session immediately
    const { token, hash } = this.tokens.generateRefreshToken();
    const session = await this.authRepo.createLoginSession({
      userId: user.id,
      refreshTokenHash: hash,
      expiresAt: this.tokens.refreshTokenExpiry(),
      ipAddress: client.ipAddress,
      userAgent: client.userAgent,
    }, passwordHash);

    const accessToken = await this.tokens.signAccessToken({
      sub: user.id,
      ...(activatedUser.customerLink?.membershipKind === 'SITE_MANAGER' && activatedUser.customerLink.status === 'ACTIVE'
        ? { customer_site_id: activatedUser.customerLink.customerSiteId, assignment_revision: activatedUser.customerLink.revision }
        : {}),
      sid: session.id,
      tenant_id: activatedUser.tenantId,
      user_type:
        activatedUser.userType as import('../auth/auth.types').UserType,
      roles: activatedUser.roles.map((r) => r.role.code as RoleCode),
      customer_id:
        activatedUser.userType === 'CUSTOMER' &&
        activatedUser.customerLink?.status === 'ACTIVE'
          ? activatedUser.customerLink.customerId
          : null,
    });

    this.logger.log(`Account activated for user ${user.id}`);
    return {
      tokenType: 'Bearer',
      accessToken,
      expiresIn: this.tokens.accessTokenTtlSeconds,
      refreshToken: token,
      refreshTokenExpiresAt: session.expiresAt,
      user: this.usersRepo.toProfile(activatedUser),
    };
  }

  /** Assign (replace) roles for a user in the caller's tenant. */
  async assignRoles(
    principal: Principal,
    userId: string,
    dto: AssignRolesDto,
  ): Promise<UserProfile> {
    const user = await this.usersRepo.findUserById(userId);
    this.assertInScope(user, principal);

    if (principal.userId === userId) {
      throw new ForbiddenException({
        code: 'SELF_MANAGEMENT_NOT_ALLOWED',
        message: 'You cannot change your own roles',
      });
    }

    this.assertMayChangeExistingRoles(principal, user);
    if (
      dto.roles.includes('DISPATCHER') &&
      !user.roles.some((r) => r.role.code === 'DISPATCHER')
    )
      throw new ForbiddenException({
        code: 'ROLE_RETIRED',
        message: 'Use SERVICE_MANAGER for service reception and dispatch',
      });
    this.validateRoleAssignment(principal, dto.roles, user.userType);

    await this.usersRepo.setRoles(userId, dto.roles, principal.userId);

    const updated = await this.usersRepo.findUserById(userId);
    return this.usersRepo.toProfile(updated!);
  }

  /** Update status of a user (ACTIVE ↔ SUSPENDED). */
  async updateStatus(
    principal: Principal,
    userId: string,
    dto: UpdateStatusDto,
  ): Promise<UserProfile> {
    const scope = dataScope(principal);
    const user = await this.usersRepo.findUserById(userId);
    this.assertInScope(user, principal);
    if (principal.userId === userId) {
      throw new ForbiddenException({
        code: 'SELF_MANAGEMENT_NOT_ALLOWED',
        message: 'You cannot change your own status',
      });
    }
    if (user.roles.some((entry) => entry.role.code === 'TENANT_ADMIN')) {
      throw new ForbiddenException({
        code: 'PROTECTED_TENANT_ADMIN',
        message: 'Only Platform Admin may change a Tenant Admin status',
      });
    }
    if (scope.customerId !== null) {
      this.assertMayChangeExistingRoles(principal, user);
    }

    this.assertStatusTransition(user.status, dto.status);
    const outcome = await this.usersRepo.changeUserStatus(
      userId,
      scope.tenantId,
      user.status,
      dto.status,false,user.userType==="TENANT_STAFF"?principal.userId:undefined,dto.reason?.trim() || undefined,
    );
    if (outcome === 'stale') {
      throw new ConflictException({
        code: 'STATUS_CHANGED',
        message: 'User status changed during the request',
      });
    }
    const updated = await this.usersRepo.findUserById(userId);
    return this.usersRepo.toProfile(updated!);
  }

  /** Platform Admin alone may change Tenant Admin status. */
  async updateTenantAdminStatus(
    principal: Principal,
    tenantId: string,
    userId: string,
    dto: UpdateStatusDto,
  ): Promise<UserProfile> {
    this.assertPlatformAdmin(principal);
    const user = await this.usersRepo.findUserById(userId);
    if (
      !user ||
      user.tenantId !== tenantId ||
      !user.roles.some((entry) => entry.role.code === 'TENANT_ADMIN')
    ) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'User not found',
      });
    }
    this.assertStatusTransition(user.status, dto.status);
    const outcome = await this.usersRepo.changeUserStatus(
      userId,
      tenantId,
      user.status,
      dto.status,
      true,
      principal.userId,
    );
    if (outcome === 'last-admin') {
      throw new ConflictException({
        code: 'LAST_ACTIVE_TENANT_ADMIN',
        message: 'Cannot suspend the last active Tenant Admin',
      });
    }
    if (outcome === 'stale') {
      throw new ConflictException({
        code: 'STATUS_CHANGED',
        message: 'User status changed during the request',
      });
    }
    const updated = await this.usersRepo.findUserById(userId);
    return this.usersRepo.toProfile(updated!);
  }

  /** Platform Admin may add or remove the fixed Tenant Admin role. */
  async updateTenantAdminRoles(
    principal: Principal,
    tenantId: string,
    userId: string,
    dto: AssignRolesDto,
  ): Promise<UserProfile> {
    this.assertPlatformAdmin(principal);
    if (
      dto.roles.length > 1 ||
      dto.roles.some((role) => role !== 'TENANT_ADMIN')
    ) {
      throw new BadRequestException({
        code: 'INVALID_TENANT_ADMIN_ROLES',
        message: 'Only the TENANT_ADMIN role may be changed on this route',
      });
    }
    const user = await this.usersRepo.findUserById(userId);
    if (
      !user ||
      user.tenantId !== tenantId ||
      user.userType !== 'TENANT_STAFF' ||
      !user.roles.some(entry => entry.role.code === 'TENANT_ADMIN')
    ) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'User not found',
      });
    }
    const outcome = await this.usersRepo.setTenantAdminRole(
      userId,
      tenantId,
      dto.roles,
      principal.userId,
    );
    if (outcome === 'last-admin') {
      throw new ConflictException({
        code: 'LAST_ACTIVE_TENANT_ADMIN',
        message: 'Cannot remove the last active Tenant Admin',
      });
    }
    if (outcome === 'stale') {
      throw new ConflictException({
        code: 'ROLES_CHANGED',
        message: 'User roles changed during the request',
      });
    }
    const updated = await this.usersRepo.findUserById(userId);
    return this.usersRepo.toProfile(updated!);
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private validateRoleAssignment(
    principal: Principal,
    roles: RoleCode[],
    userType: string,
  ): void {
    for (const role of roles) {
      if (!canAssignRole(principal.roles, role)) {
        throw new ForbiddenException({
          code: 'ROLE_NOT_ALLOWED',
          message: `Cannot assign ${role} role`,
        });
      }
      if (ROLE_USER_TYPES[role] !== userType) {
        throw new BadRequestException({
          code: 'ROLE_USER_TYPE_MISMATCH',
          message: `Role ${role} is not valid for userType ${userType}`,
        });
      }
    }
  }

  private assertMayChangeExistingRoles(
    principal: Principal,
    user: UserWithRoles,
  ): void {
    for (const entry of user.roles) {
      if (!canAssignRole(principal.roles, entry.role.code)) {
        throw new ForbiddenException({
          code: 'ROLE_NOT_ALLOWED',
          message: `Cannot remove ${entry.role.code} role`,
        });
      }
    }
  }

  private assertStatusTransition(current: string, next: string): void {
    if (
      (current !== 'ACTIVE' || next !== 'SUSPENDED') &&
      (current !== 'SUSPENDED' || next !== 'ACTIVE')
    ) {
      throw new BadRequestException({
        code: 'INVALID_STATUS_TRANSITION',
        message: `Cannot transition from ${current} to ${next}`,
      });
    }
  }

  private assertPlatformAdmin(principal: Principal): void {
    if (
      principal.userType !== 'PLATFORM_STAFF' ||
      !principal.roles.includes('PLATFORM_ADMIN')
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Platform Admin permission is required',
      });
    }
  }

  private assertInScope(
    user: UserWithRoles | null,
    principal: Principal,
  ): asserts user is UserWithRoles {
    const scope = dataScope(principal);
    if (
      !user ||
      user.tenantId !== scope.tenantId ||
      (scope.customerId !== null && !isCustomerAdminVisible(user, principal))
    ) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'User not found',
      });
    }
  }
}
