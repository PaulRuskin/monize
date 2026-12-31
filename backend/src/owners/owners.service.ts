import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DataSource } from "typeorm";
import { withScopedDb } from "../common/db/scoped-db";
import { tr } from "../i18n/translate";
import { Owner } from "./entities/owner.entity";
import { AccountOwnership } from "./entities/account-ownership.entity";
import { CreateOwnerDto } from "./dto/create-owner.dto";
import { UpdateOwnerDto } from "./dto/update-owner.dto";
import { DeleteOwnerDto } from "./dto/delete-owner.dto";

export interface OwnerWithCount extends Owner {
  accountCount: number;
}

const SHARE_SCALE = 10_000;

@Injectable()
export class OwnersService {
  constructor(private readonly dataSource: DataSource) {}

  async findAll(userId: string): Promise<OwnerWithCount[]> {
    return withScopedDb(this.dataSource, async (m) => {
      const owners = await m
        .getRepository(Owner)
        .createQueryBuilder("o")
        .where("o.user_id = :userId", { userId })
        .orderBy("o.sort_order", "ASC")
        .addOrderBy("LOWER(o.name)", "ASC")
        .getMany();

      if (owners.length === 0) return [];

      const counts: Array<{ owner_id: string; cnt: string }> = await m.query(
        `SELECT owner_id, COUNT(*)::text AS cnt
           FROM account_ownerships
          WHERE user_id = $1
          GROUP BY owner_id`,
        [userId],
      );
      const countMap = new Map<string, number>(
        counts.map((r) => [r.owner_id, Number(r.cnt)]),
      );

      return owners.map((o) => ({
        ...o,
        accountCount: countMap.get(o.id) ?? 0,
      }));
    });
  }

  async findOne(userId: string, id: string): Promise<Owner> {
    return withScopedDb(this.dataSource, async (m) => {
      const owner = await m
        .getRepository(Owner)
        .findOne({ where: { id, userId } });
      if (!owner) {
        throw new NotFoundException(
          tr("errors.owners.notFound", "Owner not found"),
        );
      }
      return owner;
    });
  }

  async create(userId: string, dto: CreateOwnerDto): Promise<Owner> {
    const trimmedName = dto.name.trim();
    if (!trimmedName) {
      throw new BadRequestException(
        tr("errors.owners.nameRequired", "Owner name is required"),
      );
    }

    return withScopedDb(this.dataSource, async (m) => {
      const repo = m.getRepository(Owner);
      const existing = await repo
        .createQueryBuilder("o")
        .where("o.user_id = :userId", { userId })
        .andWhere("LOWER(o.name) = LOWER(:name)", { name: trimmedName })
        .getOne();

      if (existing) {
        throw new ConflictException(
          tr(
            "errors.owners.duplicateName",
            'An owner named "{{name}}" already exists',
            { name: trimmedName },
          ),
        );
      }

      const entity = repo.create({
        userId,
        name: trimmedName,
        color: dto.color && dto.color.trim() !== "" ? dto.color.trim() : null,
        icon: dto.icon && dto.icon.trim() !== "" ? dto.icon.trim() : null,
        sortOrder: dto.sortOrder ?? 0,
      });
      return repo.save(entity);
    });
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateOwnerDto,
  ): Promise<Owner> {
    return withScopedDb(this.dataSource, async (m) => {
      const repo = m.getRepository(Owner);
      const owner = await repo.findOne({ where: { id, userId } });
      if (!owner) {
        throw new NotFoundException(
          tr("errors.owners.notFound", "Owner not found"),
        );
      }

      if (dto.name !== undefined) {
        const trimmedName = dto.name.trim();
        if (!trimmedName) {
          throw new BadRequestException(
            tr("errors.owners.nameRequired", "Owner name is required"),
          );
        }
        const duplicate = await repo
          .createQueryBuilder("o")
          .where("o.user_id = :userId", { userId })
          .andWhere("LOWER(o.name) = LOWER(:name)", { name: trimmedName })
          .andWhere("o.id <> :id", { id })
          .getOne();
        if (duplicate) {
          throw new ConflictException(
            tr(
              "errors.owners.duplicateName",
              'An owner named "{{name}}" already exists',
              { name: trimmedName },
            ),
          );
        }
        owner.name = trimmedName;
      }

      if (dto.color !== undefined) {
        owner.color =
          dto.color && dto.color.trim() !== "" ? dto.color.trim() : null;
      }
      if (dto.icon !== undefined) {
        owner.icon =
          dto.icon && dto.icon.trim() !== "" ? dto.icon.trim() : null;
      }
      if (dto.sortOrder !== undefined) {
        owner.sortOrder = dto.sortOrder;
      }

      return repo.save(owner);
    });
  }

  async remove(
    userId: string,
    id: string,
    dto: DeleteOwnerDto = {},
  ): Promise<void> {
    await withScopedDb(this.dataSource, async (m) => {
      const ownerRepo = m.getRepository(Owner);
      const ownershipRepo = m.getRepository(AccountOwnership);

      const owner = await ownerRepo.findOne({
        where: { id, userId },
        lock: { mode: "pessimistic_write" },
      });
      if (!owner) {
        throw new NotFoundException(
          tr("errors.owners.notFound", "Owner not found"),
        );
      }

      const rows = await ownershipRepo.find({
        where: { userId, ownerId: id },
        lock: { mode: "pessimistic_write" },
      });

      if (rows.length > 0) {
        const reassignToId = dto.reassignToOwnerId ?? null;
        if (reassignToId) {
          if (reassignToId === id) {
            throw new BadRequestException(
              tr(
                "errors.owners.cannotReassignSelf",
                "Cannot reassign ownership to the owner being deleted",
              ),
            );
          }
          const target = await ownerRepo.findOne({
            where: { id: reassignToId, userId },
          });
          if (!target) {
            throw new NotFoundException(
              tr(
                "errors.owners.reassignTargetNotFound",
                "Target owner for reassignment not found",
              ),
            );
          }

          for (const row of rows) {
            const existingTarget = await ownershipRepo.findOne({
              where: {
                userId,
                accountId: row.accountId,
                ownerId: reassignToId,
              },
              lock: { mode: "pessimistic_write" },
            });
            if (existingTarget) {
              const mergedUnits =
                Math.round(Number(existingTarget.sharePercent) * SHARE_SCALE) +
                Math.round(Number(row.sharePercent) * SHARE_SCALE);
              await ownershipRepo.update(
                { id: existingTarget.id, userId },
                { sharePercent: mergedUnits / SHARE_SCALE },
              );
              await ownershipRepo.delete({ id: row.id, userId });
            } else {
              await ownershipRepo.update(
                { id: row.id, userId },
                { ownerId: reassignToId },
              );
            }
          }
        } else if (dto.clearUnassigned) {
          const jointRows = rows.filter(
            (r) => Math.round(Number(r.sharePercent) * SHARE_SCALE) < 100 * SHARE_SCALE,
          );
          if (jointRows.length > 0) {
            throw new ConflictException(
              tr(
                "errors.owners.cannotClearJoint",
                "Cannot clear partial shares on joint accounts; reassign to another owner or update the joint accounts first",
              ),
            );
          }
          await ownershipRepo.delete({ userId, ownerId: id });
        } else {
          throw new ConflictException(
            tr(
              "errors.owners.inUse",
              "Owner is still assigned to {{count}} account(s); reassign or clear ownership before deleting",
              { count: rows.length },
            ),
          );
        }
      }

      await ownerRepo.delete({ id, userId });
    });
  }
}
