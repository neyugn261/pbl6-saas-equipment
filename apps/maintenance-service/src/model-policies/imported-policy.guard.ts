import {
  type CanActivate,
  type ExecutionContext,
  GoneException,
  Injectable,
} from '@nestjs/common';

/** Model revisions remain readable for historical snapshots. New terms come from batch input. */
@Injectable()
export class ImportedPolicyGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    if (
      context.switchToHttp().getRequest<{ method: string }>().method !== 'GET'
    )
      throw new GoneException({
        code: 'POLICY_IMPORT_REQUIRED',
        message:
          'Nhập điều khoản theo lô/model từ file. Chức năng tạo chính sách model đã dừng.',
      });
    return true;
  }
}
