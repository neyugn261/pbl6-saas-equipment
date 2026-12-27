import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { RabbitMqEventBus } from '@pbl6/event-contracts';
import { PrismaService } from '../prisma/prisma.service';
import { OutboxPublisher } from './outbox-publisher';

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('Identity shutdown', () => {
  afterEach(() => jest.restoreAllMocks());

  it('finishes an active relay transaction before disconnecting Prisma', async () => {
    const order: string[] = [];
    const started = signal();
    const release = signal();
    jest.spyOn(RabbitMqEventBus.prototype, 'start').mockResolvedValue();
    jest.spyOn(RabbitMqEventBus.prototype, 'isReady').mockReturnValue(true);
    jest.spyOn(RabbitMqEventBus.prototype, 'close').mockImplementation(async () => {
      order.push('bus closed');
    });
    const db = Object.assign(Object.create(PrismaService.prototype), {
      $connect: jest.fn(),
      $disconnect: async () => { order.push('disconnected'); },
      $transaction: async () => {
        started.resolve();
        await release.promise;
        order.push('committed');
        return { published: 0, failed: 0 };
      },
    });
    const app = await Test.createTestingModule({
      providers: [
        OutboxPublisher,
        { provide: ConfigService, useValue: new ConfigService({ RABBITMQ_URL: 'amqp://localhost' }) },
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    await app.init();
    await started.promise;
    const closing = app.close();
    await new Promise<void>(resolve => setImmediate(resolve));
    release.resolve();
    await closing;
    expect(order).toEqual(['committed', 'bus closed', 'disconnected']);
  });
});
