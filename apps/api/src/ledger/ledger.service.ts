import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { WebhookService } from '../webhooks/webhook.service';
import {
  buildTransferLegs,
  computeRequestFingerprint,
  verifyDoubleEntryBalance,
} from './ledger.math';
import { ConcurrencyAttackDto, CreateTransferDto } from './dto/transfer.dto';

interface LockedAccountRow {
  id: string;
  code: string;
  balanceCents: number;
  allowNegative: boolean;
}

@Injectable()
export class LedgerService implements OnModuleInit {
  private readonly logger = new Logger(LedgerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly webhookService: WebhookService,
  ) {}

  async onModuleInit() {
    const count = await this.prisma.account.count();
    if (count === 0) {
      await this.resetSandbox();
    }
  }

  async resetSandbox() {
    await this.prisma.$transaction([
      this.prisma.webhookDelivery.deleteMany(),
      this.prisma.ledgerEntry.deleteMany(),
      this.prisma.ledgerTransaction.deleteMany(),
      this.prisma.idempotencyRecord.deleteMany(),
      this.prisma.account.deleteMany(),
    ]);

    await this.prisma.account.createMany({
      data: [
        { code: 'GENESIS_RESERVE', name: 'Central Clearing Reserve', type: 'SYSTEM', balanceCents: 0, allowNegative: true },
        { code: 'USER_ALICE', name: 'Alice Wallet (Primary)', type: 'ASSET', balanceCents: 0, allowNegative: false },
        { code: 'USER_BOB', name: 'Bob Wallet', type: 'ASSET', balanceCents: 0, allowNegative: false },
        { code: 'MERCHANT_MAIN', name: 'Acme SaaS Merchant Treasury', type: 'LIABILITY', balanceCents: 0, allowNegative: false },
        { code: 'ESCROW_VAULT', name: 'Escrow Settlement Vault', type: 'ESCROW', balanceCents: 0, allowNegative: false },
        { code: 'FEE_POOL', name: 'Platform Fee Revenue', type: 'REVENUE', balanceCents: 0, allowNegative: false },
      ],
    });

    // Seed initial balanced liquidity from GENESIS_RESERVE
    await this.createTransfer(
      { fromCode: 'GENESIS_RESERVE', toCode: 'USER_ALICE', amountCents: 250000, feeCents: 0, description: 'Initial wallet funding (Alice)' },
      `seed-alice-${Date.now()}`,
      false,
    );
    await this.createTransfer(
      { fromCode: 'GENESIS_RESERVE', toCode: 'USER_BOB', amountCents: 150000, feeCents: 0, description: 'Initial wallet funding (Bob)' },
      `seed-bob-${Date.now()}`,
      false,
    );
    await this.createTransfer(
      { fromCode: 'USER_ALICE', toCode: 'MERCHANT_MAIN', amountCents: 4900, feeCents: 100, description: 'Pro Plan Subscription #INV-1042' },
      `seed-inv-${Date.now()}`,
      true,
    );

    this.logger.log('Sandbox accounts and balanced genesis entries initialized.');
    return this.getDashboardState();
  }

  async createTransfer(
    dto: CreateTransferDto,
    idempotencyKey?: string,
    emitWebhook = true,
  ) {
    if (dto.fromCode === dto.toCode) {
      throw new BadRequestException('Source and destination accounts must differ.');
    }

    const feeCents = dto.feeCents ?? 0;
    const key = idempotencyKey?.trim() || `auto-${crypto.randomUUID()}`;
    const fingerprint = computeRequestFingerprint({
      fromCode: dto.fromCode,
      toCode: dto.toCode,
      amountCents: dto.amountCents,
      feeCents,
      description: dto.description || '',
    });

    // Fast path check for existing idempotency key
    const existing = await this.prisma.idempotencyRecord.findUnique({ where: { key } });
    if (existing) {
      if (existing.requestHash !== fingerprint) {
        throw new ConflictException(
          'Idempotency-Key reuse detected with a different request payload.',
        );
      }
      return { ...(existing.responseBody as Record<string, unknown>), replayed: true };
    }

    const legs = buildTransferLegs(dto.fromCode, dto.toCode, dto.amountCents, feeCents);
    if (!verifyDoubleEntryBalance(legs)) {
      throw new BadRequestException('Double-entry balance invariant failed.');
    }

    const uniqueCodes = Array.from(new Set(legs.map((l) => l.accountCode))).sort();

    try {
      const committed = await this.prisma.$transaction(
        async (tx) => {
          // Re-check idempotency inside transaction
          const insideExisting = await tx.idempotencyRecord.findUnique({ where: { key } });
          if (insideExisting) {
            if (insideExisting.requestHash !== fingerprint) {
              throw new ConflictException(
                'Idempotency-Key reuse detected with a different request payload.',
              );
            }
            return { ...(insideExisting.responseBody as Record<string, unknown>), replayed: true };
          }

          // Deterministic row-level lock ordering to prevent deadlocks
          const lockedRows = await tx.$queryRaw<LockedAccountRow[]>`
            SELECT id, code, "balanceCents", "allowNegative"
            FROM "Account"
            WHERE code IN (${Prisma.join(uniqueCodes)})
            ORDER BY code ASC
            FOR UPDATE
          `;

          const accountMap = new Map(lockedRows.map((r) => [r.code, { ...r }]));
          for (const code of uniqueCodes) {
            if (!accountMap.has(code)) {
              throw new BadRequestException(`Account not found: ${code}`);
            }
          }

          const totalDebit = dto.amountCents + feeCents;
          const fromAcc = accountMap.get(dto.fromCode)!;
          if (!fromAcc.allowNegative && fromAcc.balanceCents < totalDebit) {
            throw new UnprocessableEntityException(
              `Insufficient funds in ${dto.fromCode}. Available: $${(fromAcc.balanceCents / 100).toFixed(2)}, Required: $${(totalDebit / 100).toFixed(2)}`,
            );
          }

          const reference = `TX-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

          const transaction = await tx.ledgerTransaction.create({
            data: {
              reference,
              idempotencyKey: key,
              description: dto.description || `${dto.fromCode} -> ${dto.toCode}`,
              amountCents: dto.amountCents,
              feeCents,
              status: 'COMMITTED',
            },
          });

          const createdEntries: any[] = [];
          for (const leg of legs) {
            const acc = accountMap.get(leg.accountCode)!;
            const delta = leg.direction === 'CREDIT' ? leg.amountCents : -leg.amountCents;
            const nextBalance = acc.balanceCents + delta;
            acc.balanceCents = nextBalance;

            await tx.account.update({
              where: { id: acc.id },
              data: { balanceCents: nextBalance },
            });

            const entry = await tx.ledgerEntry.create({
              data: {
                transactionId: transaction.id,
                accountId: acc.id,
                direction: leg.direction,
                amountCents: leg.amountCents,
                balanceAfterCents: nextBalance,
              },
            });
            createdEntries.push({ ...entry, accountCode: acc.code });
          }

          const responseBody = {
            id: transaction.id,
            reference: transaction.reference,
            idempotencyKey: key,
            amountCents: transaction.amountCents,
            feeCents: transaction.feeCents,
            description: transaction.description,
            status: transaction.status,
            createdAt: transaction.createdAt,
            entries: createdEntries,
            replayed: false,
          };

          await tx.idempotencyRecord.create({
            data: {
              key,
              requestHash: fingerprint,
              statusCode: 201,
              responseBody: responseBody as any,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          });

          return responseBody;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 10000,
          timeout: 15000,
        },
      );

      if (emitWebhook && !committed.replayed && 'id' in committed) {
        await this.webhookService.enqueueTransactionWebhook(
          String(committed.id),
          'ledger.transfer.committed',
          {
            event: 'ledger.transfer.committed',
            reference: committed.reference,
            fromCode: dto.fromCode,
            toCode: dto.toCode,
            amountCents: dto.amountCents,
            feeCents,
            timestamp: new Date().toISOString(),
          },
        );
      }

      return committed;
    } catch (err: any) {
      // Handle concurrent unique constraint hit on IdempotencyRecord cleanly
      if (err?.code === 'P2002') {
        const saved = await this.prisma.idempotencyRecord.findUnique({ where: { key } });
        if (saved && saved.requestHash === fingerprint) {
          return { ...(saved.responseBody as Record<string, unknown>), replayed: true };
        }
        throw new ConflictException('Concurrent idempotency conflict detected.');
      }
      throw err;
    }
  }

  async runConcurrencyAttack(dto: ConcurrencyAttackDto) {
    const concurrency = dto.concurrency ?? 30;
    const attackCode = `ATTACK_WALLET_${Date.now().toString(36).toUpperCase()}`;

    await this.prisma.account.create({
      data: {
        code: attackCode,
        name: `Stress-Test Wallet (${dto.mode})`,
        type: 'ASSET',
        balanceCents: 0,
        allowNegative: false,
      },
    });

    // Fund with exactly $100.00 (10,000 cents)
    await this.createTransfer(
      {
        fromCode: 'GENESIS_RESERVE',
        toCode: attackCode,
        amountCents: 10000,
        feeCents: 0,
        description: `Funding stress-test wallet ($100.00)`,
      },
      `fund-${attackCode}`,
      false,
    );

    const startedAt = Date.now();
    const sharedKey = `storm-${attackCode}`;

    const tasks = Array.from({ length: concurrency }, (_, idx) => {
      const key = dto.mode === 'IDEMPOTENCY_STORM' ? sharedKey : `race-${attackCode}-${idx}`;
      return this.createTransfer(
        {
          fromCode: attackCode,
          toCode: 'MERCHANT_MAIN',
          amountCents: 6000, // $60.00 — only 1 can ever succeed out of $100.00!
          feeCents: 0,
          description:
            dto.mode === 'IDEMPOTENCY_STORM'
              ? `Idempotency Storm ($60.00)`
              : `Parallel Race Attempt #${idx + 1} ($60.00)`,
        },
        key,
        false,
      );
    });

    const settled = await Promise.allSettled(tasks);
    const durationMs = Date.now() - startedAt;

    let committedCount = 0;
    let replayedCount = 0;
    let rejectedInsufficientCount = 0;
    let otherErrors = 0;

    for (const r of settled) {
      if (r.status === 'fulfilled') {
        if (r.value.replayed) replayedCount++;
        else committedCount++;
      } else {
        const msg = String(r.reason?.message || '');
        if (msg.includes('Insufficient funds')) rejectedInsufficientCount++;
        else otherErrors++;
      }
    }

    const finalAccount = await this.prisma.account.findUnique({ where: { code: attackCode } });
    const audit = await this.getAuditSummary();

    return {
      mode: dto.mode,
      walletCode: attackCode,
      initialBalanceCents: 10000,
      attemptedDebitPerRequestCents: 6000,
      concurrency,
      durationMs,
      committedCount,
      replayedCount,
      rejectedInsufficientCount,
      otherErrors,
      finalBalanceCents: finalAccount?.balanceCents ?? 0,
      invariantPassed:
        committedCount === 1 &&
        (finalAccount?.balanceCents ?? -1) === 4000 &&
        audit.isBalanced,
      audit,
    };
  }

  async getAuditSummary() {
    const [debitAgg, creditAgg, txCount, accountCount, webhookTotal, webhookDelivered] =
      await Promise.all([
        this.prisma.ledgerEntry.aggregate({
          where: { direction: 'DEBIT' },
          _sum: { amountCents: true },
        }),
        this.prisma.ledgerEntry.aggregate({
          where: { direction: 'CREDIT' },
          _sum: { amountCents: true },
        }),
        this.prisma.ledgerTransaction.count(),
        this.prisma.account.count(),
        this.prisma.webhookDelivery.count(),
        this.prisma.webhookDelivery.count({ where: { status: 'DELIVERED' } }),
      ]);

    const totalDebitsCents = debitAgg._sum.amountCents ?? 0;
    const totalCreditsCents = creditAgg._sum.amountCents ?? 0;

    return {
      totalDebitsCents,
      totalCreditsCents,
      isBalanced: totalDebitsCents === totalCreditsCents,
      transactionCount: txCount,
      accountCount,
      webhookTotal,
      webhookDelivered,
    };
  }

  async getDashboardState() {
    const [accounts, transactions, webhooks, audit] = await Promise.all([
      this.prisma.account.findMany({ orderBy: { createdAt: 'asc' }, take: 25 }),
      this.prisma.ledgerTransaction.findMany({
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: {
          entries: {
            include: { account: { select: { code: true, name: true } } },
          },
        },
      }),
      this.webhookService.listDeliveries(20),
      this.getAuditSummary(),
    ]);

    return { audit, accounts, transactions, webhooks };
  }
}
