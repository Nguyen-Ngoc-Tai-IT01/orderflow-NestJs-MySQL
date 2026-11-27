import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateProfileDto } from '../auth/update-profile.dto';
import * as bcrypt from 'bcrypt';
import { Role } from '../../common/enums/role.enum';

type PublicUser = Pick<
  User,
  'id' | 'username' | 'fullName' | 'role' | 'isActive' | 'createdAt' | 'updatedAt'
>;

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
  ) {}

  // ---------------------------------------------------------
  // Nhóm hàm phục vụ Authentication
  // ---------------------------------------------------------
  async findByUsername(username: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { username } });
  }

  async validateUser(
    username: string,
    pass: string,
  ): Promise<PublicUser | null> {
    const user = await this.findByUsername(username);
    if (!user || !user.isActive) {
      return null;
    }

    const passwordMatches = await bcrypt.compare(pass, user.password);
    if (!passwordMatches) {
      return null;
    }

    const { password, ...result } = user;
    return result;
  }

  async getOwnProfile(id: string): Promise<PublicUser> {
    return this.toPublicUser(await this.findUserEntity(id));
  }

  async updateOwnProfile(id: string, dto: UpdateProfileDto): Promise<PublicUser> {
    const user = await this.findUserEntity(id);
    const hasCurrentPassword = Boolean(dto.currentPassword);
    const hasNewPassword = Boolean(dto.newPassword);

    if (hasCurrentPassword !== hasNewPassword) {
      throw new BadRequestException('Nhập cả mật khẩu hiện tại và mật khẩu mới để đổi mật khẩu');
    }
    if (!dto.fullName && !hasNewPassword) {
      throw new BadRequestException('Không có thông tin nào được thay đổi');
    }
    if (hasNewPassword) {
      const passwordMatches = await bcrypt.compare(dto.currentPassword!, user.password);
      if (!passwordMatches) {
        throw new BadRequestException('Mật khẩu hiện tại không chính xác');
      }
      user.password = dto.newPassword!;
    }
    if (dto.fullName !== undefined) user.fullName = dto.fullName;

    return this.toPublicUser(await this.usersRepository.save(user));
  }

  // ---------------------------------------------------------
  // Nhóm hàm CRUD quản lý nhân viên (Giải quyết TS2339)
  // ---------------------------------------------------------
  async create(
    createUserDto: CreateUserDto,
    actorRole: Role = Role.ADMIN,
  ): Promise<PublicUser> {
    if (actorRole === Role.MANAGER && createUserDto.role === Role.ADMIN) {
      throw new ForbiddenException('Quản lý không có quyền tạo tài khoản quản trị viên');
    }
    const user = this.usersRepository.create(createUserDto);
    return this.toPublicUser(await this.usersRepository.save(user));
  }

  async findAll(actorRole: Role = Role.ADMIN): Promise<PublicUser[]> {
    const users = await this.usersRepository.find({
      where: actorRole === Role.MANAGER ? { role: Not(Role.ADMIN) } : undefined,
      order: { fullName: 'ASC' },
    });
    return users.map((user) => this.toPublicUser(user));
  }

  async findOne(id: string, actorRole: Role = Role.ADMIN): Promise<PublicUser> {
    const user = await this.findUserEntity(id);
    this.assertManagerCanAccess(user, actorRole);
    return this.toPublicUser(user);
  }

  async update(
    id: string,
    updateUserDto: UpdateUserDto,
    actorRole: Role = Role.ADMIN,
  ): Promise<PublicUser> {
    const user = await this.findUserEntity(id);
    this.assertManagerCanAccess(user, actorRole);
    if (actorRole === Role.MANAGER && updateUserDto.role === Role.ADMIN) {
      throw new ForbiddenException('Quản lý không có quyền cấp vai trò quản trị viên');
    }
    const nextRole = updateUserDto.role ?? user.role;
    const nextIsActive = updateUserDto.isActive ?? user.isActive;

    if (
      user.role === Role.ADMIN &&
      user.isActive &&
      (nextRole !== Role.ADMIN || !nextIsActive) &&
      (await this.countActiveAdmins()) <= 1
    ) {
      throw new BadRequestException(
        'Hệ thống cần ít nhất một quản trị viên đang hoạt động',
      );
    }

    Object.assign(user, updateUserDto);
    return this.toPublicUser(await this.usersRepository.save(user));
  }

  async remove(id: string, actorRole: Role = Role.ADMIN): Promise<{ deleted: boolean }> {
    const user = await this.findUserEntity(id);
    this.assertManagerCanAccess(user, actorRole);
    if (
      user.role === Role.ADMIN &&
      user.isActive &&
      (await this.countActiveAdmins()) <= 1
    ) {
      throw new BadRequestException(
        'Không thể xóa quản trị viên đang hoạt động cuối cùng',
      );
    }

    await this.usersRepository.remove(user);
    return { deleted: true };
  }

  private async findUserEntity(id: string): Promise<User> {
    const user = await this.usersRepository.findOneBy({ id });
    if (!user) {
      throw new NotFoundException('Không tìm thấy nhân viên');
    }
    return user;
  }

  private assertManagerCanAccess(user: User, actorRole: Role) {
    if (actorRole === Role.MANAGER && user.role === Role.ADMIN) {
      throw new NotFoundException('Không tìm thấy nhân viên');
    }
  }

  private countActiveAdmins(): Promise<number> {
    return this.usersRepository.count({
      where: { role: Role.ADMIN, isActive: true },
    });
  }

  private toPublicUser(user: User): PublicUser {
    const { password, ...publicUser } = user;
    return publicUser;
  }
}
