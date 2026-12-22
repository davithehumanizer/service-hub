import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TutorialSubscriptionService } from '../tutorial-subscription.service';
import { TutorialSubscription } from '../tutorial-subscription.entity';

describe('TutorialSubscriptionService', () => {
  let service: TutorialSubscriptionService;
  let repo: Repository<TutorialSubscription>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TutorialSubscriptionService,
        {
          provide: getRepositoryToken(TutorialSubscription),
          useValue: {
            create: jest.fn(),
            save: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<TutorialSubscriptionService>(
      TutorialSubscriptionService,
    );
    repo = module.get<Repository<TutorialSubscription>>(
      getRepositoryToken(TutorialSubscription),
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create and save a subscription with all fields', async () => {
      const input = {
        email: 'user@example.com',
        deviceId: 'device-uuid-123',
        issueTypes: ['screen_broken', 'battery'],
        locale: 'fr',
      };
      const created = { id: 'sub-1', ...input };

      jest.spyOn(repo, 'create').mockReturnValue(created as any);
      jest.spyOn(repo, 'save').mockResolvedValue(created as any);

      const result = await service.create(input);

      expect(repo.create).toHaveBeenCalledWith(input);
      expect(repo.save).toHaveBeenCalledWith(created);
      expect(result).toEqual(created);
    });

    it('should create and save a subscription with only required fields', async () => {
      const input = { email: 'user@example.com', locale: 'en' };
      const created = { id: 'sub-2', ...input };

      jest.spyOn(repo, 'create').mockReturnValue(created as any);
      jest.spyOn(repo, 'save').mockResolvedValue(created as any);

      const result = await service.create(input);

      expect(repo.create).toHaveBeenCalledWith(input);
      expect(result).toEqual(created);
    });

    it('should propagate errors from the repository', async () => {
      const input = { email: 'user@example.com', locale: 'en' };
      jest.spyOn(repo, 'create').mockReturnValue(input as any);
      jest.spyOn(repo, 'save').mockRejectedValue(new Error('db error'));

      await expect(service.create(input)).rejects.toThrow('db error');
    });
  });

  describe('an address', () => {
    const builder = (result: unknown) => {
      const b: Record<string, jest.Mock> = {};
      for (const step of ['where', 'orderBy', 'delete', 'update', 'set']) b[step] = jest.fn(() => b);
      b.getMany = jest.fn(async () => result);
      b.execute = jest.fn(async () => result);
      return b;
    };

    it('lists and deletes its alerts whatever the case typed', async () => {
      const read = builder([{ id: 's1' }]);
      (repo as unknown as Record<string, jest.Mock>).createQueryBuilder = jest.fn(() => read);
      await expect(service.ofEmail('Me@Example.org')).resolves.toEqual([{ id: 's1' }]);
      expect(read.where).toHaveBeenCalledWith('lower(s.email) = lower(:email)', { email: 'Me@Example.org' });
      const gone = builder({ affected: 2 });
      (repo as unknown as Record<string, jest.Mock>).createQueryBuilder = jest.fn(() => gone);
      await expect(service.forget('Me@Example.org')).resolves.toEqual({ deleted: 2 });
      gone.execute.mockResolvedValue({});
      await expect(service.forget('x@example.org')).resolves.toEqual({ deleted: 0 });
    });

    it('moves its alerts to the new address of the account', async () => {
      const moved = builder({ affected: 2 });
      (repo as unknown as Record<string, jest.Mock>).createQueryBuilder = jest.fn(() => moved);
      await expect(service.moveEmail('Old@Example.org', 'new@example.org')).resolves.toEqual({ moved: 2 });
      expect(moved.set).toHaveBeenCalledWith({ email: 'new@example.org' });
      expect(moved.where).toHaveBeenCalledWith('lower(email) = lower(:from)', { from: 'Old@Example.org' });
      moved.execute.mockResolvedValue({});
      await expect(service.moveEmail('a@b.c', 'd@e.f')).resolves.toEqual({ moved: 0 });
    });

    it('matches nothing without an address', async () => {
      await expect(service.ofEmail('')).resolves.toEqual([]);
      await expect(service.forget('')).resolves.toEqual({ deleted: 0 });
      await expect(service.moveEmail('', 'd@e.f')).resolves.toEqual({ moved: 0 });
    });
  });
});
