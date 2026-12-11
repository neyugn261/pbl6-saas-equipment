import { IsOptional, IsUUID } from 'class-validator';
import { ListUsersDto } from './list-users.dto';

export class ListPlatformUsersDto extends ListUsersDto {
  @IsOptional()
  @IsUUID()
  customerId?: string;
}
