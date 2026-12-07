import { Body, Controller, Get, Headers, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { WebhookService } from './webhook.service';

@ApiTags('Webhooks')
@Controller('api/v1/webhooks')
export class WebhooksController {
  constructor(private readonly webhookService: WebhookService) {}

  @Get()
  @ApiOperation({ summary: 'List recent signed webhook deliveries' })
  list() {
    return this.webhookService.listDeliveries(30);
  }

  @Post('sink')
  @ApiOperation({ summary: 'Built-in HMAC-SHA256 webhook receiver & verifier' })
  receive(
    @Body() body: Record<string, unknown>,
    @Headers('x-ledgercore-signature') signature = '',
  ) {
    const raw = JSON.stringify(body);
    const verified = this.webhookService.verifyPayload(raw, signature);
    return { received: true, verified, timestamp: new Date().toISOString() };
  }
}
