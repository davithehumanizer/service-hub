import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RepairerProfile } from './repairer-profile.entity';

// What a repairer may set on their own profile. Anything else is dropped: an
// `id` there took over another repairer's profile.
const EDITABLE_FIELDS = [
  'businessName',
  'description',
  'address',
  'city',
  'country',
  'postalCode',
  'phone',
  'website',
  'deviceSpecialties',
  'repairerType',
  'vatNumber',
] as const;

const editableFields = (data: Partial<RepairerProfile> = {}) =>
  Object.fromEntries(
    EDITABLE_FIELDS.filter((field) => data[field] !== undefined).map(
      (field) => [field, data[field]],
    ),
  ) as Partial<RepairerProfile>;

@Injectable()
export class RepairerProfileService {
  constructor(
    @InjectRepository(RepairerProfile)
    private readonly repairerProfileRepository: Repository<RepairerProfile>,
  ) {}

  async findByUserId(userId: number): Promise<RepairerProfile | null> {
    // TypeORM drops a missing value from `where` and answers the first row.
    if (!userId) return null;
    return this.repairerProfileRepository.findOne({
      where: { user: { id: userId } },
    });
  }

  async create(
    userId: number,
    data: Partial<RepairerProfile>,
  ): Promise<RepairerProfile> {
    const existing = await this.findByUserId(userId);
    if (existing) {
      Object.assign(existing, editableFields(data));
      return this.repairerProfileRepository.save(existing);
    }
    const profile = this.repairerProfileRepository.create({
      ...editableFields(data),
      user: { id: userId } as any,
    });
    return this.repairerProfileRepository.save(profile);
  }

  async update(
    userId: number,
    data: Partial<RepairerProfile>,
  ): Promise<RepairerProfile> {
    const existing = await this.findByUserId(userId);
    if (!existing) {
      throw new NotFoundException(
        `Repairer profile for user ${userId} not found`,
      );
    }
    Object.assign(existing, editableFields(data));
    return this.repairerProfileRepository.save(existing);
  }
}
