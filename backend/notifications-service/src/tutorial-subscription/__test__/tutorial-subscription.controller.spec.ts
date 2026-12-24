import { Test, TestingModule } from '@nestjs/testing';
import { TutorialSubscriptionController } from '../tutorial-subscription.controller';
import { TutorialSubscriptionService } from '../tutorial-subscription.service';

describe('TutorialSubscriptionController', () => {
  let controller: TutorialSubscriptionController;

  const mockService = {
    create: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TutorialSubscriptionController],
      providers: [
        { provide: TutorialSubscriptionService, useValue: mockService },
      ],
    }).compile();

    controller = module.get<TutorialSubscriptionController>(
      TutorialSubscriptionController,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('create', () => {
    it('should delegate to TutorialSubscriptionService.create', async () => {
      const payload = {
        email: 'user@example.com',
        deviceId: 'device-uuid-123',
        issueTypes: ['screen_broken'],
        locale: 'fr',
      };
      const created = { id: 'sub-1', ...payload };
      mockService.create.mockResolvedValue(created);

      const result = await controller.create(payload);

      expect(mockService.create).toHaveBeenCalledWith(payload);
      expect(result).toEqual(created);
    });

    it('should propagate errors from the service', async () => {
      const payload = { email: 'user@example.com', locale: 'en' };
      mockService.create.mockRejectedValue(new Error('fail'));

      await expect(controller.create(payload)).rejects.toThrow('fail');
    });
  });

  describe('an account', () => {
    it('exports and forgets its alerts by address', async () => {
      const service = mockService as unknown as Record<string, jest.Mock>;
      service.ofEmail = jest.fn(async () => [{ id: 's1' }]);
      service.forget = jest.fn(async () => ({ deleted: 1 }));
      await expect(controller.exportAccount({ email: 'me@example.org' })).resolves.toEqual({
        tutorialAlerts: [{ id: 's1' }],
      });
      await expect(controller.forgetAccount({ email: 'me@example.org' })).resolves.toEqual({ deleted: 1 });
      service.moveEmail = jest.fn(async () => ({ moved: 1 }));
      await expect(controller.emailChanged({ from: 'a@b.c', to: 'd@e.f' })).resolves.toEqual({ moved: 1 });
      expect(service.moveEmail).toHaveBeenCalledWith('a@b.c', 'd@e.f');
    });
  });
});
