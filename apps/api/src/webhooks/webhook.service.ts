import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker, Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { signWebhookPayload, verifyWebhookSignature } from '../ledger/ledger.math';

export interface WebhookJobData {
  deliveryId: string;
}

@Injectable()
export class WebhookService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WebhookService.name);
  private queue!: Queue<WebhookJobData>;
  private worker!: Worker<WebhookJobData>;

  constructor(private readonly prisma: PrismaService) {}

  private getRedisConnection() {
    return {
      host: process.env.REDIS_HOST || '127.0.0.1',
      port: Number(process.env.REDIS_PORT || 6385),
      password: process.env.REDIS_PASSWORD || undefined,
      db: Number(process.env.REDIS_DB || 0),
      maxRetriesPerRequest: null,
    };
  }

  getSecret(): string {
    return process.env.WEBHOOK_SECRET || 'ledgercore_hmac_secret_2026';
  }

  onModuleInit() {
    const connection = this.getRedisConnection();
    this.queue = new Queue<WebhookJobData>('ledgercore-webhooks', { connection });
    this.worker = new Worker<WebhookJobData>(
      'ledgercore-webhooks',
      async (job: Job<WebhookJobData>) => this.processDelivery(job.data.deliveryId),
      { connection, concurrency: 5 },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.warn(`Webhook job ${job?.id} failed: ${err.message}`);
    });
  }

  async onModuleDestroy() {
    if (this.worker) await this.worker.close();
    if (this.queue) await this.queue.close();
  }

  async enqueueTransactionWebhook(transactionId: string, eventType: string, payloadObj: Record<string, unknown>) {
    const targetUrl =
      process.env.WEBHOOK_DEFAULT_TARGET ||
      `http://127.0.0.1:${process.env.PORT || 4020}/api/v1/webhooks/sink`;
    const serialized = JSON.stringify(payloadObj);
    const signature = signWebhookPayload(serialized, this.getSecret());

    const delivery = await this.prisma.webhookDelivery.create({
      data: {
        eventType,
        transactionId,
        targetUrl,
        payload: payloadObj as any,
        signature,
        status: 'QUEUED',
      },
    });

    await this.queue.add(
      eventType,
      { deliveryId: delivery.id },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );

    return delivery;
  }

  private async processDelivery(deliveryId: string) {
    const delivery = await this.prisma.webhookDelivery.findUnique({ where: { id: deliveryId } });
    if (!delivery) return;

    const body = JSON.stringify(delivery.payload);
    try {
      const res = await fetch(delivery.targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-LedgerCore-Event': delivery.eventType,
          'X-LedgerCore-Signature': delivery.signature,
          'X-LedgerCore-Delivery-Id': delivery.id,
        },
        body,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      await this.prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: 'DELIVERED',
          attempts: { increment: 1 },
          httpStatus: res.status,
          deliveredAt: new Date(),
          lastError: null,
        },
      });
    } catch (err: any) {
      await this.prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: 'FAILED',
          attempts: { increment: 1 },
          lastError: err?.message || 'Delivery error',
        },
      });
      throw err;
    }
  }

  async listDeliveries(limit = 30) {
    return this.prisma.webhookDelivery.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  verifyPayload(rawBody: string, signature: string): boolean {
    return verifyWebhookSignature(rawBody, signature, this.getSecret());
  }
}
