'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  Zap,
  RefreshCw,
  ArrowRightLeft,
  Webhook,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Copy,
  ExternalLink,
  Landmark,
} from 'lucide-react';

interface Account {
  id: string;
  code: string;
  name: string;
  type: string;
  currency: string;
  balanceCents: number;
  allowNegative: boolean;
}

interface LedgerEntry {
  id: string;
  direction: 'DEBIT' | 'CREDIT';
  amountCents: number;
  balanceAfterCents: number;
  account: { code: string; name: string };
}

interface LedgerTransaction {
  id: string;
  reference: string;
  idempotencyKey: string | null;
  description: string;
  amountCents: number;
  feeCents: number;
  status: string;
  createdAt: string;
  entries: LedgerEntry[];
}

interface WebhookDelivery {
  id: string;
  eventType: string;
  transactionId: string;
  targetUrl: string;
  signature: string;
  status: string;
  attempts: number;
  httpStatus: number | null;
  createdAt: string;
}

interface AuditSummary {
  totalDebitsCents: number;
  totalCreditsCents: number;
  isBalanced: boolean;
  transactionCount: number;
  accountCount: number;
  webhookTotal: number;
  webhookDelivered: number;
}

interface AttackResult {
  mode: string;
  walletCode: string;
  initialBalanceCents: number;
  attemptedDebitPerRequestCents: number;
  concurrency: number;
  durationMs: number;
  committedCount: number;
  replayedCount: number;
  rejectedInsufficientCount: number;
  otherErrors: number;
  finalBalanceCents: number;
  invariantPassed: boolean;
}

function fmtUsd(cents: number): string {
  const neg = cents < 0;
  const val = (Math.abs(cents) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${neg ? '-' : ''}$${val}`;
}

function makeKey(): string {
  return `idem_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

export default function LedgerCoreDashboard() {
  const [audit, setAudit] = useState<AuditSummary | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookDelivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'ledger' | 'accounts' | 'webhooks'>('ledger');

  const [fromCode, setFromCode] = useState('USER_ALICE');
  const [toCode, setToCode] = useState('MERCHANT_MAIN');
  const [amountUsd, setAmountUsd] = useState('25.00');
  const [feeUsd, setFeeUsd] = useState('0.50');
  const [description, setDescription] = useState('API Settlement #8841');
  const [idemKey, setIdemKey] = useState<string>(() => makeKey());
  const [transferMsg, setTransferMsg] = useState<{ type: 'ok' | 'replay' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);

  const [attackMode, setAttackMode] = useState<'DOUBLE_SPEND_RACE' | 'IDEMPOTENCY_STORM'>('DOUBLE_SPEND_RACE');
  const [concurrency, setConcurrency] = useState(30);
  const [attacking, setAttacking] = useState(false);
  const [attackResult, setAttackResult] = useState<AttackResult | null>(null);

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/dashboard', { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to load ledger state');
      const data = await res.json();
      setAudit(data.audit);
      setAccounts(data.accounts);
      setTransactions(data.transactions);
      setWebhooks(data.webhooks);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  async function submitTransfer(mode: 'send' | 'replay') {
    setSubmitting(true);
    setTransferMsg(null);
    const keyToUse = idemKey.trim() || makeKey();
    if (keyToUse !== idemKey) setIdemKey(keyToUse);

    try {
      const res = await fetch('/api/v1/transfers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': keyToUse,
        },
        body: JSON.stringify({
          fromCode,
          toCode,
          amountCents: Math.round(parseFloat(amountUsd || '0') * 100),
          feeCents: Math.round(parseFloat(feeUsd || '0') * 100),
          description,
        }),
      });
      const data = await res.json();
      await fetchDashboard();
      if (!res.ok) {
        setTransferMsg({ type: 'err', text: data.message || 'Transfer rejected' });
      } else if (data.replayed) {
        setTransferMsg({
          type: 'replay',
          text: `IDEMPOTENT REPLAY (${keyToUse}): Returned cached tx ${data.reference} — zero duplicate charge!`,
        });
      } else {
        setTransferMsg({
          type: 'ok',
          text: `COMMITTED (${keyToUse}): ${data.reference} (${fmtUsd(data.amountCents)}) — click "Replay Same Key" to verify idempotency.`,
        });
      }
      setTimeout(() => { void fetchDashboard(); }, 600);
    } catch (e: any) {
      setTransferMsg({ type: 'err', text: e?.message || 'Network error' });
    } finally {
      setSubmitting(false);
    }
  }

  async function launchAttack() {
    setAttacking(true);
    setAttackResult(null);
    try {
      const res = await fetch('/api/v1/simulator/concurrency-attack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: attackMode, concurrency }),
      });
      const data = await res.json();
      await fetchDashboard();
      setAttackResult(data);
    } catch (e) {
      console.error(e);
    } finally {
      setAttacking(false);
    }
  }

  async function confirmResetSandbox() {
    setShowResetModal(false);
    setLoading(true);
    await fetch('/api/v1/demo/reset', { method: 'POST' });
    setAttackResult(null);
    setTransferMsg(null);
    setIdemKey(makeKey());
    await fetchDashboard();
  }

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-slate-900">
      {/* Top Swiss Banking Nav */}
      <nav className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-900 bg-slate-950 text-white">
              <span className="font-serif-display text-lg leading-none">L</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-serif-display text-2xl leading-none tracking-tight text-slate-950">
                  LedgerCore<span className="text-rose-600">.</span>
                </h1>
                <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                  ACID Live
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Double-Entry Clearing · Row-Level Locking · HMAC Webhooks
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/api/docs"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
            >
              OpenAPI Spec <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
            </a>
            <button
              onClick={() => setShowResetModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Reset Sandbox
            </button>
          </div>
        </div>
      </nav>

      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8">
        {/* Audit KPI Strip */}
        <section className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="swiss-card rounded-xl p-4">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-500">
              <span>Accounting Invariant</span>
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-xl font-bold tracking-tight text-emerald-700">
                {audit?.isBalanced ? 'BALANCED ✓' : 'VERIFYING...'}
              </span>
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-slate-500">
              DR {fmtUsd(audit?.totalDebitsCents ?? 0)} = CR {fmtUsd(audit?.totalCreditsCents ?? 0)}
            </p>
          </div>

          <div className="swiss-card rounded-xl p-4">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-500">
              <span>Committed Journal Entries</span>
              <ArrowRightLeft className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-slate-950">
              {audit?.transactionCount ?? 0}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">Atomic PostgreSQL transactions</p>
          </div>

          <div className="swiss-card rounded-xl p-4">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-500">
              <span>Ledger Accounts</span>
              <Lock className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-slate-950">
              {audit?.accountCount ?? 0}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">Deterministic FOR UPDATE ordering</p>
          </div>

          <div className="swiss-card rounded-xl p-4">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-500">
              <span>Signed Webhooks</span>
              <Webhook className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold text-slate-950">
              {audit?.webhookDelivered ?? 0}
              <span className="text-base font-normal text-slate-400"> / {audit?.webhookTotal ?? 0}</span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">HMAC-SHA256 via BullMQ retries</p>
          </div>
        </section>

        {/* Workbench Grid */}
        <div className="mb-7 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Concurrency Stress Workbench */}
          <section className="swiss-card rounded-xl p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-amber-100 text-amber-800">
                  <Zap className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-bold tracking-tight text-slate-950">
                  Concurrency Stress Workbench
                </h2>
              </div>
              <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700">
                $100.00 Wallet vs $60.00 × {concurrency} Parallel Debits
              </span>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-600">
              Dispatches simultaneous parallel debit requests against a freshly funded <strong className="font-semibold text-slate-900">$100.00</strong> wallet. Proves row-level locking and idempotency eliminate double-spending under contention.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                onClick={() => setAttackMode('DOUBLE_SPEND_RACE')}
                className={`rounded-lg border p-3.5 text-left transition ${
                  attackMode === 'DOUBLE_SPEND_RACE'
                    ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                    : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold">Double-Spend Race Condition</div>
                <div className={`mt-1 text-[11px] ${attackMode === 'DOUBLE_SPEND_RACE' ? 'text-slate-300' : 'text-slate-500'}`}>
                  Unique keys · verifies SELECT FOR UPDATE
                </div>
              </button>

              <button
                onClick={() => setAttackMode('IDEMPOTENCY_STORM')}
                className={`rounded-lg border p-3.5 text-left transition ${
                  attackMode === 'IDEMPOTENCY_STORM'
                    ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                    : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold">Idempotency Replay Storm</div>
                <div className={`mt-1 text-[11px] ${attackMode === 'IDEMPOTENCY_STORM' ? 'text-slate-300' : 'text-slate-500'}`}>
                  Identical key · verifies atomic deduplication
                </div>
              </button>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-slate-500">Threads:</span>
                {[15, 30, 50].map((n) => (
                  <button
                    key={n}
                    onClick={() => setConcurrency(n)}
                    className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition ${
                      concurrency === n
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {n}×
                  </button>
                ))}
              </div>

              <button
                onClick={launchAttack}
                disabled={attacking}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
              >
                <Zap className="h-3.5 w-3.5 text-amber-400" />
                {attacking ? 'Executing Parallel Attack...' : 'Launch Concurrency Attack'}
              </button>
            </div>

            {attackResult && (
              <div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" />
                    {attackResult.invariantPassed ? 'INVARIANT PROVEN — ZERO DOUBLE SPEND' : 'ANOMALY DETECTED'}
                  </span>
                  <span className="whitespace-nowrap rounded bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                    {attackResult.durationMs}&nbsp;ms
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-md border border-emerald-100 bg-white p-2.5">
                    <div className="text-[10px] font-medium uppercase text-slate-500">Committed</div>
                    <div className="mt-0.5 font-mono text-lg font-bold text-emerald-700">{attackResult.committedCount}</div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-white p-2.5">
                    <div className="text-[10px] font-medium uppercase text-slate-500">Blocked (422)</div>
                    <div className="mt-0.5 font-mono text-lg font-bold text-amber-700">{attackResult.rejectedInsufficientCount}</div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-white p-2.5">
                    <div className="text-[10px] font-medium uppercase text-slate-500">Replayed</div>
                    <div className="mt-0.5 font-mono text-lg font-bold text-sky-700">{attackResult.replayedCount}</div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-white p-2.5">
                    <div className="text-[10px] font-medium uppercase text-slate-500">Final Balance</div>
                    <div className="mt-0.5 font-mono text-lg font-bold text-slate-950">{fmtUsd(attackResult.finalBalanceCents)}</div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Idempotent Transfer Form */}
          <section className="swiss-card rounded-xl p-6 lg:col-span-5">
            <div className="border-b border-slate-100 pb-4">
              <h2 className="text-sm font-bold tracking-tight text-slate-950">Idempotent Transfer</h2>
              <p className="mt-1 text-xs text-slate-500">
                Execute a settlement, then click <strong className="font-semibold text-slate-800">Replay Same Key</strong> to verify exact-once semantics.
              </p>
            </div>

            <div className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">From</label>
                    <span className="font-mono text-[10px] font-semibold text-emerald-700">
                      {fmtUsd(accounts.find((a) => a.code === fromCode)?.balanceCents ?? 0)}
                    </span>
                  </div>
                  <select
                    value={fromCode}
                    onChange={(e) => setFromCode(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-xs font-medium text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                  >
                    {accounts.filter((a) => a.type !== 'SYSTEM').map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">To Account</label>
                  <select
                    value={toCode}
                    onChange={(e) => setToCode(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                  >
                    {accounts.filter((a) => a.type !== 'SYSTEM').map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Amount (USD)</label>
                  <input
                    value={amountUsd}
                    onChange={(e) => setAmountUsd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Platform Fee (USD)</label>
                  <input
                    value={feeUsd}
                    onChange={(e) => setFeeUsd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Idempotency-Key Header</label>
                <div className="mt-1 flex gap-2">
                  <input
                    value={idemKey}
                    onChange={(e) => setIdemKey(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 focus:border-slate-900 focus:bg-white focus:outline-none"
                  />
                  <button
                    onClick={() => setIdemKey(makeKey())}
                    title="Generate fresh idempotency key"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Memo / Reference</label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  onClick={() => submitTransfer('send')}
                  disabled={submitting}
                  className="flex-1 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-50"
                >
                  Send Transfer
                </button>
                <button
                  onClick={() => submitTransfer('replay')}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <Copy className="h-3.5 w-3.5" /> Replay Same Key
                </button>
              </div>

              {transferMsg && (
                <div
                  className={`rounded-lg border p-3 text-xs font-medium ${
                    transferMsg.type === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : transferMsg.type === 'replay'
                      ? 'border-sky-200 bg-sky-50 text-sky-900'
                      : 'border-rose-200 bg-rose-50 text-rose-900'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {transferMsg.type === 'err' ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span className="leading-snug">{transferMsg.text}</span>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Audit Journal & Ledger Inspector */}
        <section className="swiss-card rounded-xl">
          <div className="flex border-b border-slate-200 px-4">
            {([
              ['ledger', `Journal (${transactions.length})`],
              ['accounts', `Accounts (${accounts.length})`],
              ['webhooks', `Webhooks (${webhooks.length})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={`whitespace-nowrap border-b-2 px-3.5 py-3 text-xs font-semibold transition ${
                  activeTab === key
                    ? 'border-slate-900 text-slate-950'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-4">
            {loading ? (
              <p className="py-8 text-center text-xs text-slate-500">Loading audit ledger...</p>
            ) : activeTab === 'ledger' ? (
              <>
              <div className="space-y-2.5 sm:hidden">
                {transactions.map((tx) => (
                  <div key={tx.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-900">{tx.reference}</span>
                      <span className="font-mono font-bold text-slate-950">{fmtUsd(tx.amountCents)}</span>
                    </div>
                    <div className="mt-1 font-medium text-slate-700">{tx.description}</div>
                    {tx.idempotencyKey && (
                      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">Key: {tx.idempotencyKey}</div>
                    )}
                    <div className="mt-2 flex flex-wrap gap-1">
                      {tx.entries.map((e) => (
                        <span
                          key={e.id}
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            e.direction === 'DEBIT'
                              ? 'border-rose-200 bg-rose-50 text-rose-800'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {e.direction} {e.account.code} {fmtUsd(e.amountCents)}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Reference</th>
                    <th className="py-2.5 pr-4">Memo &amp; Idempotency Key</th>
                    <th className="py-2.5 pr-4">Balanced Double-Entry Legs</th>
                    <th className="py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/80">
                      <td className="whitespace-nowrap py-3 pr-4 font-mono font-semibold text-slate-900">
                        {tx.reference}
                      </td>
                      <td className="py-3 pr-4 text-slate-800">
                        <div className="font-medium">{tx.description}</div>
                        {tx.idempotencyKey && (
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                            Key: {tx.idempotencyKey}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1.5">
                          {tx.entries.map((e) => (
                            <span
                              key={e.id}
                              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium ${
                                e.direction === 'DEBIT'
                                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              }`}
                            >
                              {e.direction} {e.account.code} {fmtUsd(e.amountCents)}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-3 text-right font-mono font-bold text-slate-950">
                        {fmtUsd(tx.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              </>
            ) : activeTab === 'accounts' ? (
              <>
              <div className="space-y-2 sm:hidden">
                {accounts.map((a) => (
                  <div key={a.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
                    <div>
                      <div className="font-mono font-semibold text-slate-900">{a.code}</div>
                      <div className="text-[11px] text-slate-500">{a.name} · {a.type}</div>
                    </div>
                    <div className={`font-mono font-bold ${a.balanceCents < 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {fmtUsd(a.balanceCents)}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Code</th>
                    <th className="py-2.5 pr-4">Account Name</th>
                    <th className="py-2.5 pr-4">Class</th>
                    <th className="py-2.5 text-right">Live Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {accounts.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/80">
                      <td className="whitespace-nowrap py-3 pr-4 font-mono font-semibold text-slate-900">{a.code}</td>
                      <td className="py-3 pr-4 font-medium text-slate-700">{a.name}</td>
                      <td className="py-3 pr-4">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                          {a.type}
                        </span>
                      </td>
                      <td
                        className={`whitespace-nowrap py-3 text-right font-mono font-bold ${
                          a.balanceCents < 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {fmtUsd(a.balanceCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              </>
            ) : (
              <>
              <div className="space-y-2 sm:hidden">
                {webhooks.map((w) => (
                  <div key={w.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-900">{w.eventType}</span>
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                        {w.status} ({w.httpStatus ?? '-'}) · #{w.attempts}
                      </span>
                    </div>
                    <div className="mt-1.5 truncate font-mono text-[10px] text-slate-500">HMAC: {w.signature}</div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Event</th>
                    <th className="py-2.5 pr-4">Delivery Status</th>
                    <th className="py-2.5 pr-4">HMAC-SHA256 Signature</th>
                    <th className="py-2.5 text-right">Attempts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {webhooks.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50/80">
                      <td className="whitespace-nowrap py-3 pr-4 font-mono font-semibold text-slate-900">{w.eventType}</td>
                      <td className="py-3 pr-4">
                        <span
                          className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                            w.status === 'DELIVERED'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {w.status} {w.httpStatus ? `(${w.httpStatus})` : ''}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-slate-500">
                        {w.signature.slice(0, 32)}...
                      </td>
                      <td className="py-3 text-right font-mono font-semibold text-slate-800">{w.attempts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              </>
            )}
          </div>
        </section>
      </main>

      {showResetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h3 className="text-base font-bold text-slate-950">Reset LedgerCore Sandbox?</h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              This clears all custom transfers, stress-test wallets, and webhook logs, restoring the initial balanced genesis accounts ($4,050.00).
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                onClick={() => setShowResetModal(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmResetSandbox()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-700"
              >
                <AlertTriangle className="h-3.5 w-3.5" /> Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
