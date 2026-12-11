import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Ownership } from './ownership.entity';
import { saveWithNewCode } from './device-code';

/** What a user may change of a personal device. */
export interface PersonalDeviceChanges {
  modelId?: number;
  deviceId?: number | null;
  nickname?: string | null;
  visualCondition?: string;
  usageIntensity?: string;
  acquiredAt?: Date;
}

// TypeORM leaves a null or undefined key out of `where`: without an owner,
// the query would match every user's devices.
const owner = (userId: number): number => {
  if (!Number.isInteger(userId)) {
    throw new ForbiddenException('A personal device belongs to a user');
  }
  return userId;
};

/**
 * Personal devices: a user's own ones, of a model and of one of its
 * variants when known. Unlike assign_device_to_user, two identical ones may
 * be added, when asked for, so a device is designated by its own id, never
 * by its variant. The gateway checks the model and the variant beforehand.
 */
@Injectable()
export class PersonalDevicesService {
  constructor(
    @InjectRepository(Ownership)
    private readonly ownerships: Repository<Ownership>,
  ) {}

  /** An archived device is out of every list, history kept. */
  list(userId: number): Promise<Ownership[]> {
    return this.ownerships.find({
      where: { userId: owner(userId), archivedAt: IsNull() },
      order: { createdAt: 'DESC', id: 'ASC' },
    });
  }

  /** Someone else's device is not found, whether it exists or not. */
  async get(id: string, userId: number): Promise<Ownership> {
    const device = await this.ownerships.findOne({
      where: { id, userId: owner(userId) },
    });
    if (!device) throw new NotFoundException(`Personal device ${id} not found`);
    return device;
  }

  /**
   * A second device of a model the user has is made only when asked for
   * (`another`): two identical phones exist, but a repeated click on "Add"
   * is not one of them.
   */
  async create(
    userId: number,
    device: PersonalDeviceChanges & { modelId: number; another?: boolean },
  ): Promise<Ownership> {
    const owned = await this.ownerships.count({
      where: {
        userId: owner(userId),
        modelId: device.modelId,
        archivedAt: IsNull(),
      },
    });
    if (owned > 0 && !device.another) {
      throw new ConflictException('You already have a device of this model');
    }
    return saveWithNewCode(this.ownerships, {
      userId,
      registeredByUserId: userId,
      modelId: device.modelId,
      deviceId: device.deviceId ?? null,
      nickname: device.nickname ?? null,
      visualCondition: device.visualCondition,
      usageIntensity: device.usageIntensity,
      acquiredAt: device.acquiredAt ?? null,
    });
  }

  async update(
    id: string,
    userId: number,
    changes: PersonalDeviceChanges,
  ): Promise<Ownership> {
    const device = await this.get(id, userId);
    const defined = Object.entries(changes).filter(([, v]) => v !== undefined);
    Object.assign(device, Object.fromEntries(defined));
    return this.ownerships.save(device);
  }

  /** Only to undo a device a repair journey has just added. */
  async remove(id: string, userId: number): Promise<{ success: true }> {
    await this.ownerships.remove(await this.get(id, userId));
    return { success: true };
  }

  /** What removing a device means to its owner: its history stays. */
  async archive(id: string, userId: number): Promise<{ success: true }> {
    const device = await this.get(id, userId);
    if (!device.archivedAt) {
      device.archivedAt = new Date();
      await this.ownerships.save(device);
    }
    return { success: true };
  }
}
