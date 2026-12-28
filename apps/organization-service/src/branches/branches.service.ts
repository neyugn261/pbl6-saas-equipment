import { Injectable } from '@nestjs/common';
import { type Principal, requireTenantId } from '@pbl6/auth';
import { type Page, toPage, UpstreamError } from '@pbl6/service-kit';
import { conflict, notFound } from '../common/errors';
import type { ListQueryDto } from '../common/validation';
import { IdentityClient } from '../identity/identity.client';
import { requireUser } from '../identity/user-checks';
import {
  type BranchResponse,
  type BranchUserAssignmentResponse,
  toAssignmentResponse,
  toBranchResponse,
} from './branch.response';
import { BranchesRepository } from './branches.repository';
import type {
  AssignBranchUserDto,
  CreateBranchDto,
  UpdateBranchDto,
} from './dto/branch.dto';

@Injectable()
export class BranchesService {
  async sites(tenantId: string, id: string, q: ListQueryDto) {
    await this.load(tenantId, id);
    const [items, total] = await this.branches.sites(tenantId, id, q);
    return toPage(items, total, q);
  }
  constructor(
    private readonly branches: BranchesRepository,
    private readonly identity: IdentityClient,
  ) {}

  async ownBranch(user:Principal,id=user.userId){
    const branch=await this.branches.primaryBranch(requireTenantId(user),id);
    return {branch:branch?{id:branch.id,name:branch.name}:null};
  }
  async list(
    tenantId: string,
    query: ListQueryDto,
  ): Promise<Page<BranchResponse>> {
    const [rows, total] = await this.branches.list(tenantId, query);
    return toPage(rows.map(toBranchResponse), total, query);
  }

  async get(tenantId: string, id: string): Promise<BranchResponse> {
    return toBranchResponse(await this.load(tenantId, id));
  }

  async create(
    tenantId: string,
    input: CreateBranchDto,actorId?:string,
  ): Promise<BranchResponse> {
    const branch = await this.branches.create({ ...input, tenantId },actorId);
    return toBranchResponse(branch);
  }

  async update(
    tenantId: string,
    id: string,
    input: UpdateBranchDto,actorId?:string,
  ): Promise<BranchResponse> {
    await this.load(tenantId, id);
    return toBranchResponse(await this.branches.update(id, input,actorId));
  }

  async remove(tenantId: string, id: string,actorId?:string): Promise<void> {
    await this.load(tenantId, id);
    if (await this.branches.isInUse(tenantId, id)) {
      throw conflict(
        'BRANCH_IN_USE',
        'The branch is the default branch of a site or has staff assigned',
      );
    }
    await this.branches.update(id, { deletedAt: new Date() },actorId);
  }

  async listUsers(
    tenantId: string,
    branchId: string,
  ): Promise<BranchUserAssignmentResponse[]> {
    await this.load(tenantId, branchId);
    const rows = await this.branches.listAssignments(tenantId, branchId);
    return rows.map(toAssignmentResponse);
  }

  /** Only TENANT_STAFF accounts of the same tenant (checked in Identity). */
  async assignUser(
    caller: Principal,
    branchId: string,
    input: AssignBranchUserDto,
  ): Promise<BranchUserAssignmentResponse> {
    const tenantId = requireTenantId(caller);
    const branch = await this.load(tenantId, branchId);
    if (branch.status !== 'ACTIVE')
      throw conflict('BRANCH_INACTIVE', 'Assign staff to an active branch');
    const assignment = await this.branches.assign(
      tenantId,
      branchId,
      input.userId,
      input.isPrimary ?? false,
      () =>
        requireUser(
          this.identity,
          caller,
          input.userId,
          'TENANT_STAFF',
          'USER_NOT_TENANT_STAFF',
        ), caller.userId,
    );
    return toAssignmentResponse(assignment);
  }

  async cancelStaffInvitation(
    caller: Principal,
    userId: string,
  ): Promise<void> {
    const tenantId = requireTenantId(caller);
    try {
      await this.identity.cancelStaffInvitation(userId, caller.accessToken);
    } catch (error) {
      if (
        error instanceof UpstreamError &&
        error.code === 'INVITATION_NOT_PENDING'
      )
        throw conflict(
          'INVITATION_NOT_PENDING',
          'Chỉ thu hồi được lời mời của tài khoản đang chờ kích hoạt.',
        );
      if (error instanceof UpstreamError && error.code === 'NOT_FOUND')
        throw notFound('NOT_FOUND', 'Lời mời không còn tồn tại.');
      throw error;
    }
    await this.branches.removeStaffAssignments(tenantId, userId);
  }

  async unassignUser(
    tenantId: string,
    branchId: string,
    userId: string,actorId?:string,
  ): Promise<void> {
    await this.load(tenantId, branchId);
    if (!(await this.branches.unassign(tenantId, branchId, userId,actorId))) {
      throw notFound(
        'ASSIGNMENT_NOT_FOUND',
        'The user is not assigned to this branch',
      );
    }
  }

  private async load(tenantId: string, id: string) {
    const branch = await this.branches.find(tenantId, id);
    if (!branch) throw notFound('BRANCH_NOT_FOUND', 'Branch not found');
    return branch;
  }
}
