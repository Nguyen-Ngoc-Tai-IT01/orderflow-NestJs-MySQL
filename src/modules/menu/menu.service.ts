import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { EntityManager, In, Repository } from 'typeorm';
import { Role } from '../../common/enums/role.enum';
import { CreateMenuItemDto, MenuComboComponentDto } from './dto/create-menu.dto';
import { UpdateMenuDto } from './dto/update-menu.dto';
import { Menu } from './entities/menu.entity';
import { MenuComboItem } from './entities/menu-combo-item.entity';

export interface MenuQuery {
  search?: string;
  category?: string;
  isAvailable?: boolean;
}

@Injectable()
export class MenuService {
  constructor(
    @InjectRepository(Menu)
    private readonly menuRepository: Repository<Menu>,
  ) {}

  create(createMenuItemDto: CreateMenuItemDto): Promise<Menu> {
    if (createMenuItemDto.isCombo) {
      const { comboItems = [], ...menuData } = createMenuItemDto;
      return this.saveCombo(menuData, comboItems);
    }
    const { comboItems: _comboItems, ...menuData } = createMenuItemDto;
    return this.menuRepository.save(
      this.menuRepository.create(menuData),
    );
  }

  private async validateComboItems(
    manager: EntityManager,
    comboItems: MenuComboComponentDto[],
  ) {
    if (!comboItems.length) {
      throw new BadRequestException('Combo cần có ít nhất một món thành phần');
    }
    const ids = comboItems.map((component) => component.menuItemId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Không thể thêm trùng một món trong combo; hãy tăng số lượng món đó');
    }
    const components = await manager.getRepository(Menu).find({ where: { id: In(ids) } });
    if (components.length !== ids.length) {
      throw new NotFoundException('Có món thành phần không còn trong thực đơn');
    }
    if (components.some((component) => component.isCombo)) {
      throw new BadRequestException('Không thể lồng một combo vào trong combo khác');
    }
    if (components.some((component) => !component.isAvailable)) {
      throw new BadRequestException('Món ngừng bán không thể thêm vào combo');
    }
    return components;
  }

  private async saveCombo(
    menuData: Partial<Menu>,
    comboItems: MenuComboComponentDto[],
    comboId?: string,
  ): Promise<Menu> {
    return this.menuRepository.manager.transaction(async (manager) => {
      const menuRepository = manager.getRepository(Menu);
      let combo: Menu;
      if (comboId) {
        const existing = await menuRepository.findOneBy({ id: comboId });
        if (!existing) throw new NotFoundException('Không tìm thấy combo');
        Object.assign(existing, menuData, { isCombo: true });
        combo = await menuRepository.save(existing);
        await manager.getRepository(MenuComboItem).delete({ comboMenuId: combo.id });
      } else {
        combo = await menuRepository.save(
          menuRepository.create({ ...menuData, isCombo: true }),
        );
      }

      await this.validateComboItems(manager, comboItems);
      await manager.getRepository(MenuComboItem).save(
        comboItems.map((component) => manager.create(MenuComboItem, {
          comboMenuId: combo.id,
          menuItemId: component.menuItemId,
          quantity: component.quantity,
        })),
      );
      const savedComponents = await manager.getRepository(MenuComboItem).find({
        where: { comboMenuId: combo.id },
        relations: { item: true },
      });
      combo.comboItems = savedComponents;
      return this.present(combo);
    });
  }

  private present(menu: Menu) {
    if (!menu.isCombo) return menu;
    const originalPrice = (menu.comboItems || []).reduce(
      (sum, component) => sum + (Number(component.item?.price) || 0) * Number(component.quantity || 0),
      0,
    );
    return Object.assign(menu, { originalPrice });
  }

  async findAll(query: MenuQuery = {}): Promise<Menu[]> {
    const queryBuilder = this.menuRepository
      .createQueryBuilder('menu')
      .leftJoinAndSelect('menu.comboItems', 'comboItem')
      .leftJoinAndSelect('comboItem.item', 'component')
      .orderBy('menu.category', 'ASC')
      .addOrderBy('menu.name', 'ASC');

    if (query.search?.trim()) {
      queryBuilder.andWhere('LOWER(menu.name) LIKE LOWER(:search)', {
        search: `%${query.search.trim()}%`,
      });
    }
    if (query.category) {
      if (query.category === 'Combo') queryBuilder.andWhere('menu.isCombo = :isCombo', { isCombo: true });
      else queryBuilder.andWhere('menu.category = :category AND menu.isCombo = :isCombo', {
        category: query.category,
        isCombo: false,
      });
    }
    if (query.isAvailable !== undefined) {
      queryBuilder.andWhere('menu.isAvailable = :isAvailable', {
        isAvailable: query.isAvailable,
      });
    }

    const items = await queryBuilder.getMany();
    return items.map((item) => this.present(item));
  }

  async findOne(id: string): Promise<Menu> {
    const menu = await this.menuRepository.findOneBy({ id });
    if (!menu) {
      throw new NotFoundException('Không tìm thấy món ăn');
    }
    if (menu.isCombo) {
      menu.comboItems = await this.menuRepository.manager.getRepository(MenuComboItem).find({
        where: { comboMenuId: menu.id },
        relations: { item: true },
      });
    }
    return this.present(menu);
  }

  async update(
    id: string,
    updateMenuDto: UpdateMenuDto,
    actorRole: Role = Role.ADMIN,
  ): Promise<Menu> {
    if (actorRole === Role.MANAGER) {
      const fields = Object.keys(updateMenuDto);
      if (fields.length !== 1 || fields[0] !== 'isAvailable' || typeof updateMenuDto.isAvailable !== 'boolean') {
        throw new ForbiddenException('Quản lý chỉ được phép bật hoặc ngừng bán món');
      }
    }
    if (updateMenuDto.isCombo === true || updateMenuDto.comboItems !== undefined) {
      const { comboItems = [], ...menuData } = updateMenuDto;
      return this.saveCombo(menuData, comboItems, id);
    }
    const menu = await this.findOne(id);
    if (menu.isCombo && updateMenuDto.isCombo === false) {
      await this.menuRepository.manager.getRepository(MenuComboItem).delete({ comboMenuId: id });
    }
    const { comboItems: _comboItems, ...menuData } = updateMenuDto;
    Object.assign(menu, menuData);
    return this.menuRepository.save(menu);
  }

  async setImage(id: string, filename: string): Promise<Menu> {
    const menu = await this.findOne(id);
    menu.imageUrl = `/menu/images/${filename}`;
    return this.menuRepository.save(menu);
  }

  async getImagePath(filename: string): Promise<string> {
    const menu = await this.menuRepository.findOneBy({
      imageUrl: `/menu/images/${filename}`,
    });
    const imagePath = join(process.cwd(), 'uploads', 'menu', filename);
    if (!menu || !existsSync(imagePath)) {
      throw new NotFoundException('Không tìm thấy hình ảnh');
    }
    return imagePath;
  }

  async remove(id: string): Promise<Menu> {
    const menu = await this.findOne(id);
    menu.isAvailable = false;
    return this.menuRepository.save(menu);
  }
}
