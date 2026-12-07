import { Body, Controller, Get, Headers, Post, Res } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { LedgerService } from './ledger.service';
import { ConcurrencyAttackDto, CreateTransferDto } from './dto/transfer.dto';

@ApiTags('LedgerCore')
@Controller('api/v1')
export class LedgerController {
  constructor(private readonly ledgerService: LedgerService) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Fetch live accounts, ledger journal, webhooks, and audit invariants' })
  getDashboard() {
    return this.ledgerService.getDashboardState();
  }

  @Post('transfers')
  @ApiOperation({ summary: 'Execute an atomic, idempotent double-entry transfer' })
  @ApiHeader({ name: 'Idempotency-Key', required: false, description: 'Unique key to guarantee exactly-once execution' })
  async createTransfer(
    @Body() dto: CreateTransferDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.ledgerService.createTransfer(dto, idempotencyKey, true);
    if (result.replayed) {
      res.setHeader('X-Idempotency-Replayed', 'true');
    }
    return result;
  }

  @Post('simulator/concurrency-attack')
  @ApiOperation({ summary: 'Fire parallel debit requests to prove row-locking and idempotency safety' })
  runAttack(@Body() dto: ConcurrencyAttackDto) {
    return this.ledgerService.runConcurrencyAttack(dto);
  }

  @Post('demo/reset')
  @ApiOperation({ summary: 'Reset sandbox accounts and genesis balances' })
  resetSandbox() {
    return this.ledgerService.resetSandbox();
  }
}
