import { Module } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';
import { LedgerService } from './ledger/ledger.service';
import { LedgerController } from './ledger/ledger.controller';
import { WebhookService } from './webhooks/webhook.service';
import { WebhooksController } from './webhooks/webhooks.controller';
import { HealthController } from './health.controller';

@Module({
  controllers: [LedgerController, WebhooksController, HealthController],
  providers: [PrismaService, LedgerService, WebhookService],
})
export class AppModule {}
