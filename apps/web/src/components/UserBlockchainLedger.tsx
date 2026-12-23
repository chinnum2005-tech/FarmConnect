import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Shield, ShieldCheck, ShieldAlert, Search, RefreshCw, Lock, Copy, Check,
  Link2, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Clock, MapPin,
  Sprout, Package, Truck, CheckCircle, ShoppingBag, CreditCard, UserPlus,
  Activity, ExternalLink, AlertCircle, Hash, Layers
} from 'lucide-react';
import { supplyChainService } from '../services/supplyChainService';

export interface LedgerTx {
  id: string;
  recordId: string;
  hash: string | null;
  transactionHash?: string | null;
  evidenceHash?: string | null;
  prevHash?: string | null;
  blockNumber: number | null;
  eventType: string;
  action?: string;
  productId?: string;
  cropId?: string | null;
  orderId?: string | null;
  shipmentId?: string | null;
  amountInr?: number | null;
  productName: string;
  productSku?: string;
  farmerId?: string;
  consumerId?: string;
  distributorId?: string;
  farmName?: string;
  actorId?: string;
  actorAccountTag?: string | null;
  actor: string;
  actorEmail?: string;
  actorRole: string;
  location: string;
  timestamp: string;
  verified: boolean;
  immutable?: boolean;
  chainStatus?: string;
  confirmations?: number;
  metadata?: Record<string, any> | null;
}

interface LedgerSummary {
  userId: string;
  role: string;
  ledgerAccountTag: string;
  totalTransactions: number;
  asActorCount: number;
  hashChainedCount: number;
  onChainConfirmedCount: number;
  totalVolumeInr: number;
  chainIntegrity: string;
  latestBlockNumber: number;
  latestHash: string;
}

interface ChainCheck {
  status: 'VERIFIED' | 'BROKEN' | 'EMPTY';
  totalBlocks: number;
  chainedBlocks: number;
  legacyBlocks: number;
  brokenLinksCount: number;
  latestBlockNumber: number;
  latestHash: string;
  verifiedAt: string;
}

interface Props {
  title?: string;
  subtitle?: string;
  compact?: boolean;
  pageSize?: number;
  autoRefresh?: boolean;
}

const ACTION_META: Record<string, { label: string; icon: any; color: string; bg: string; border: string }> = {
  USER_REGISTERED:     { label: 'Account Created',     icon: UserPlus,    color: 'text-cyan-300',    bg: 'bg-cyan-500/15',    border: 'border-cyan-400/30' },
  FARM_REGISTERED:     { label: 'Farm Registered',     icon: Sprout,      color: 'text-emerald-300', bg: 'bg-emerald-500/15', border: 'border-emerald-400/30' },
  CROP_CREATED:        { label: 'Crop Planted',        icon: Sprout,      color: 'text-lime-300',    bg: 'bg-lime-500/15',    border: 'border-lime-400/30' },
  STAGE_UPDATED:       { label: 'Stage Updated',       icon: Activity,    color: 'text-amber-300',   bg: 'bg-amber-500/15',   border: 'border-amber-400/30' },
  PHOTO_UPDATED:       { label: 'Photo Anchored',      icon: CheckCircle, color: 'text-purple-300',  bg: 'bg-purple-500/15',  border: 'border-purple-400/30' },
  HARVESTED:           { label: 'Harvested & Locked',  icon: Package,     color: 'text-green-300',   bg: 'bg-green-500/15',   border: 'border-green-400/30' },
  ORDER_PLACED:        { label: 'Order Placed',        icon: ShoppingBag, color: 'text-pink-300',    bg: 'bg-pink-500/15',    border: 'border-pink-400/30' },
  PAYMENT_CONFIRMED:   { label: 'Payment Confirmed',   icon: CreditCard,  color: 'text-indigo-300',  bg: 'bg-indigo-500/15',  border: 'border-indigo-400/30' },
  ORDER_PACKED:        { label: 'Order Packed',        icon: Package,     color: 'text-blue-300',    bg: 'bg-blue-500/15',    border: 'border-blue-400/30' },
  ORDER_CANCELLED:     { label: 'Order Cancelled',     icon: AlertCircle, color: 'text-red-300',     bg: 'bg-red-500/15',     border: 'border-red-400/30' },
  SHIPMENT_CLAIMED:    { label: 'Shipment Claimed',    icon: Truck,       color: 'text-sky-300',     bg: 'bg-sky-500/15',     border: 'border-sky-400/30' },
  SHIPMENT_PICKED_UP:  { label: 'Picked Up',           icon: Truck,       color: 'text-amber-300',   bg: 'bg-amber-500/15',   border: 'border-amber-400/30' },
  IN_TRANSIT_UPDATE:   { label: 'In Transit',          icon: Truck,       color: 'text-orange-300',  bg: 'bg-orange-500/15',  border: 'border-orange-400/30' },
  ORDER_DELIVERED:     { label: 'Delivered',           icon: CheckCircle, color: 'text-teal-300',    bg: 'bg-teal-500/15',    border: 'border-teal-400/30' },
  PLANTED:             { label: 'Planted',             icon: Sprout,      color: 'text-lime-300',    bg: 'bg-lime-500/15',    border: 'border-lime-400/30' },
  PACKAGED:            { label: 'Packaged',            icon: Package,     color: 'text-blue-300',    bg: 'bg-blue-500/15',    border: 'border-blue-400/30' },
  SHIPPED:             { label: 'Shipped',             icon: Truck,       color: 'text-amber-300',   bg: 'bg-amber-500/15',   border: 'border-amber-400/30' },
  RECEIVED:            { label: 'Delivered',           icon: CheckCircle, color: 'text-teal-300',    bg: 'bg-teal-500/15',    border: 'border-teal-400/30' },
  RETAIL:              { label: 'Order Placed',        icon: ShoppingBag, color: 'text-pink-300',    bg: 'bg-pink-500/15',    border: 'border-pink-400/30' },
  SOLD:                { label: 'Payment / Sale',      icon: CreditCard,  color: 'text-indigo-300',  bg: 'bg-indigo-500/15',  border: 'border-indigo-400/30' },
  QUALITY_CHECK:       { label: 'Verified Update',     icon: CheckCircle, color: 'text-purple-300',  bg: 'bg-purple-500/15',  border: 'border-purple-400/30' },
};

const FILTER_TYPES = [
  { key: '', label: 'All' },
  { key: 'PLANTED', label: 'Planted' },
  { key: 'HARVESTED', label: 'Harvested' },
  { key: 'RETAIL', label: 'Orders' },
  { key: 'SOLD', label: 'Payments' },
  { key: 'PACKAGED', label: 'Packed' },
  { key: 'SHIPPED', label: 'Transit' },
  { key: 'RECEIVED', label: 'Delivered' },
  { key: 'QUALITY_CHECK', label: 'Updates' },
];

function shortHash(hash?: string | null, start = 10, end = 8): string {
  if (!hash) return '—';
  if (hash.length <= start + end + 3) return hash;
  return `${hash.slice(0, start)}...${hash.slice(-end)}`;
}

function timeAgo(dateStr: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function formatINR(val?: number | null): string | null {
  if (val === undefined || val === null || !Number.isFinite(val) || val <= 0) return null;
  return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function UserBlockchainLedger({
  title = 'My Blockchain Transaction Ledger',
  subtitle = 'Every action tied to your account is sealed into an append-only SHA-256 hash-chained ledger — tamper-evident and permanently auditable.',
  compact = false,
  pageSize = 12,
  autoRefresh = true,
}: Props) {
  const [txs, setTxs] = useState<LedgerTx[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<LedgerSummary | null>(null);
  const [chainCheck, setChainCheck] = useState<ChainCheck | null>(null);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [eventType, setEventType] = useState('');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copy = (text: string, key: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchTransactions = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await supplyChainService.getMyTransactions({
        search: debouncedSearch || undefined,
        eventType: eventType || undefined,
        limit: pageSize,
        offset: page * pageSize,
      });
      if (res?.success) {
        setTxs(res.data || []);
        setTotal(res.total || 0);
        if (res.summary) setSummary(res.summary);
      } else {
        setError('Could not load blockchain transactions.');
      }
    } catch (err: any) {
      if (!silent) {
        setError(err?.response?.data?.message || 'Please sign in to view your blockchain transactions.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [debouncedSearch, eventType, page, pageSize]);

  const runChainVerification = useCallback(async () => {
    setVerifyingChain(true);
    try {
      const res = await supplyChainService.verifyChain();
      if (res?.success && res.data) setChainCheck(res.data);
    } catch (e) {
      console.warn('Chain verification check failed', e);
    } finally {
      setVerifyingChain(false);
    }
  }, []);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  useEffect(() => {
    runChainVerification();
  }, [runChainVerification]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => fetchTransactions(true), 8000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchTransactions]);

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="space-y-5 text-white">
      {/* Header / Explorer Banner */}
      <div className="bg-gradient-to-br from-slate-900 via-indigo-950/90 to-slate-900 border border-indigo-500/30 rounded-3xl p-5 sm:p-7 shadow-2xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-indigo-500/20 border border-indigo-400/40 rounded-2xl flex-shrink-0">
              <Shield className="w-7 h-7 text-indigo-300" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className={`${compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'} font-black tracking-tight`}>
                  {title}
                </h2>
                {chainCheck && (
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 border ${
                      chainCheck.status === 'VERIFIED'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                        : chainCheck.status === 'BROKEN'
                        ? 'bg-red-500/20 text-red-300 border-red-400/30'
                        : 'bg-slate-500/20 text-slate-300 border-slate-400/30'
                    }`}
                  >
                    {chainCheck.status === 'VERIFIED' ? (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5" />
                    )}
                    {chainCheck.status === 'VERIFIED'
                      ? `Chain Verified (${chainCheck.chainedBlocks} blocks)`
                      : chainCheck.status === 'BROKEN'
                      ? `Link Alert (${chainCheck.brokenLinksCount})`
                      : 'Genesis Ready'}
                  </span>
                )}
              </div>
              <p className="text-indigo-200/80 text-xs sm:text-sm mt-1 max-w-2xl">{subtitle}</p>
              {summary?.ledgerAccountTag && (
                <div className="mt-3 flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                    Ledger Account ID:
                  </span>
                  <button
                    onClick={() => copy(summary.ledgerAccountTag, 'acct')}
                    className="px-2.5 py-1 rounded-lg bg-black/40 border border-indigo-400/30 font-mono text-xs text-cyan-300 hover:bg-black/60 flex items-center gap-1.5 transition"
                    title="Copy deterministic hash-chain account identifier"
                  >
                    {summary.ledgerAccountTag}
                    {copiedKey === 'acct' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-slate-300 font-semibold">
                    {summary.role}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap self-start lg:self-center">
            <button
              onClick={runChainVerification}
              disabled={verifyingChain}
              className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-400/30 text-emerald-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <ShieldCheck className={`w-4 h-4 ${verifyingChain ? 'animate-pulse' : ''}`} />
              {verifyingChain ? 'Verifying...' : 'Verify Chain'}
            </button>
            <button
              onClick={() => { fetchTransactions(); runChainVerification(); }}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Summary KPIs */}
        {summary && (
          <div className={`grid grid-cols-2 ${compact ? 'sm:grid-cols-4' : 'sm:grid-cols-5'} gap-3 mt-5`}>
            <div className="bg-black/30 border border-white/10 rounded-2xl p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Your Transactions</div>
              <div className="text-2xl font-black text-white mt-0.5">{summary.totalTransactions}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">{summary.asActorCount} signed by you</div>
            </div>
            <div className="bg-black/30 border border-white/10 rounded-2xl p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Latest Block</div>
              <div className="text-2xl font-black text-indigo-300 mt-0.5">#{summary.latestBlockNumber}</div>
              <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">{shortHash(summary.latestHash, 8, 6)}</div>
            </div>
            <div className="bg-black/30 border border-white/10 rounded-2xl p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Hash-Chained</div>
              <div className="text-2xl font-black text-emerald-300 mt-0.5">{summary.hashChainedCount}</div>
              <div className="text-[10px] text-emerald-300/70 mt-0.5">SHA-256 sealed</div>
            </div>
            <div className="bg-black/30 border border-white/10 rounded-2xl p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">On-Chain RPC</div>
              <div className="text-2xl font-black text-cyan-300 mt-0.5">{summary.onChainConfirmedCount}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {summary.onChainConfirmedCount > 0 ? 'Broadcast tx hashes' : 'DB hash-chain active'}
              </div>
            </div>
            {!compact && (
              <div className="bg-black/30 border border-white/10 rounded-2xl p-3.5 col-span-2 sm:col-span-1">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Order Volume</div>
                <div className="text-xl sm:text-2xl font-black text-amber-300 mt-0.5">
                  ₹{summary.totalVolumeInr.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">Tracked value</div>
              </div>
            )}
          </div>
        )}

        {/* Search & Filter Bar */}
        <div className="mt-5 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-indigo-300/70 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Record ID (BLK-...), Block #, Hash, Order ID, Crop/Product, or Location..."
              className="w-full pl-11 pr-4 py-3 rounded-2xl bg-slate-950/70 border border-white/15 text-white placeholder-slate-400 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FILTER_TYPES.map((f) => (
              <button
                key={f.key}
                onClick={() => { setEventType(f.key); setPage(0); }}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition border ${
                  eventType === f.key
                    ? 'bg-indigo-500 text-white border-indigo-400 shadow'
                    : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Results Info */}
      <div className="flex items-center justify-between text-xs text-slate-300 px-1 flex-wrap gap-2">
        <span>
          Showing <strong>{txs.length}</strong> of <strong>{total}</strong> immutable ledger transactions
        </span>
        <span className="flex items-center gap-1.5 text-emerald-300 font-semibold">
          <Lock className="w-3.5 h-3.5" /> Append-Only • No Edits • No Deletions
        </span>
      </div>

      {error && (
        <div className="bg-red-500/15 border border-red-400/30 text-red-200 rounded-2xl p-5 flex items-center gap-3 text-sm">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Hash-Chained Blocks List */}
      {loading ? (
        <div className="space-y-3">
          {[...Array(compact ? 3 : 5)].map((_, i) => (
            <div key={i} className="bg-slate-900/60 border border-white/10 rounded-2xl p-5 animate-pulse h-24" />
          ))}
        </div>
      ) : txs.length === 0 ? (
        <div className="bg-slate-900/60 border border-white/10 rounded-3xl p-10 text-center">
          <Layers className="w-10 h-10 text-indigo-400/50 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-200">No blockchain transactions match yet.</p>
          <p className="text-xs text-slate-400 mt-1">
            Every farm setup, crop, harvest, order, payment, pickup, transit update, and delivery automatically creates a hash-chained block here.
          </p>
        </div>
      ) : (
        <div className="relative">
          {/* Vertical hash-chain connector line */}
          <div className="hidden sm:block absolute left-7 top-6 bottom-6 w-px bg-gradient-to-b from-indigo-500/60 via-emerald-500/40 to-indigo-500/20" />

          <div className="space-y-3">
            {txs.map((tx, idx) => {
              const meta = ACTION_META[tx.action || ''] || ACTION_META[tx.eventType] || ACTION_META.QUALITY_CHECK;
              const Icon = meta.icon;
              const isOpen = expanded === tx.id;
              const isOnChain = Boolean(tx.transactionHash);
              const nextOlderTx = txs[idx + 1];
              const linksToNext =
                Boolean(tx.prevHash && nextOlderTx?.evidenceHash && tx.prevHash === nextOlderTx.evidenceHash);
              const amt = formatINR(tx.amountInr);

              return (
                <div key={tx.id} className="relative sm:pl-14">
                  {/* Chain node dot */}
                  <div
                    className={`hidden sm:flex absolute left-[18px] top-6 w-5 h-5 rounded-full items-center justify-center border-2 ${
                      isOnChain
                        ? 'bg-cyan-500 border-cyan-200 shadow-lg shadow-cyan-500/40'
                        : tx.evidenceHash
                        ? 'bg-indigo-600 border-indigo-200 shadow-lg shadow-indigo-500/30'
                        : 'bg-slate-700 border-slate-400'
                    }`}
                    title={isOnChain ? 'On-chain transaction' : 'SHA-256 hash-chained block'}
                  >
                    <Link2 className="w-2.5 h-2.5 text-white" />
                  </div>

                  <div className="bg-slate-900/80 hover:bg-slate-900 border border-white/10 hover:border-indigo-400/40 rounded-2xl overflow-hidden transition shadow-lg">
                    <button
                      onClick={() => setExpanded(isOpen ? null : tx.id)}
                      className="w-full p-4 sm:p-5 flex items-center gap-3.5 text-left"
                    >
                      <div className={`w-11 h-11 rounded-xl ${meta.bg} border ${meta.border} flex items-center justify-center flex-shrink-0`}>
                        <Icon className={`w-5 h-5 ${meta.color}`} />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/30 font-mono text-[10px] font-black text-indigo-200">
                            {tx.blockNumber !== null ? `BLOCK #${tx.blockNumber}` : 'LEGACY'}
                          </span>
                          <span className="font-bold text-sm text-white truncate max-w-[260px]">
                            {tx.productName}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.bg} ${meta.color} ${meta.border}`}>
                            {meta.label}
                          </span>
                          {amt && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-400/30">
                              {amt}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold flex items-center gap-1 ${
                              isOnChain
                                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                                : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
                            }`}
                          >
                            <Lock className="w-2.5 h-2.5" />
                            {isOnChain ? 'On-Chain Confirmed' : 'Hash-Chained'}
                          </span>
                        </div>

                        <div className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-x-3 gap-y-1 flex-wrap">
                          <span className="font-mono text-purple-300/90">{tx.recordId}</span>
                          <span>
                            {tx.actor} <span className="text-slate-500">({tx.actorRole})</span>
                          </span>
                          <span className="flex items-center gap-1">
                            <MapPin className="w-3 h-3" /> {tx.location}
                          </span>
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {timeAgo(tx.timestamp)}
                          </span>
                        </div>
                      </div>

                      <div className="text-right hidden md:block flex-shrink-0">
                        <div className="flex items-center justify-end gap-1 text-[10px] font-mono text-slate-300">
                          <Hash className="w-3 h-3 text-indigo-400" />
                          {shortHash(tx.transactionHash || tx.evidenceHash, 10, 8)}
                        </div>
                        <div className={`text-[10px] font-mono mt-0.5 ${linksToNext ? 'text-emerald-400' : 'text-slate-500'}`}>
                          {linksToNext ? `↳ linked to #${nextOlderTx?.blockNumber}` : tx.prevHash ? `prev: ${shortHash(tx.prevHash, 6, 4)}` : 'genesis / legacy'}
                        </div>
                      </div>

                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      )}
                    </button>

                    <AnimatePresence>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="px-5 pb-5 pt-3 border-t border-white/10 bg-black/35 text-xs space-y-3">
                            {tx.metadata?.description && (
                              <div className="bg-white/5 border border-white/10 rounded-xl p-3 text-slate-100 leading-relaxed">
                                {tx.metadata.description}
                              </div>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3">
                                <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1 flex items-center justify-between">
                                  <span>Block Hash (SHA-256)</span>
                                  {tx.evidenceHash && (
                                    <button onClick={() => copy(tx.evidenceHash!, `eh-${tx.id}`)} className="text-indigo-300 hover:text-indigo-200 flex items-center gap-1">
                                      {copiedKey === `eh-${tx.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} Copy
                                    </button>
                                  )}
                                </div>
                                <div className="font-mono text-[11px] text-purple-200 break-all">{tx.evidenceHash || '—'}</div>
                              </div>

                              <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3">
                                <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1 flex items-center justify-between">
                                  <span className="flex items-center gap-1">
                                    <Link2 className="w-3 h-3 text-emerald-400" /> Previous Block Hash
                                  </span>
                                  {tx.prevHash && (
                                    <button onClick={() => copy(tx.prevHash!, `ph-${tx.id}`)} className="text-indigo-300 hover:text-indigo-200 flex items-center gap-1">
                                      {copiedKey === `ph-${tx.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} Copy
                                    </button>
                                  )}
                                </div>
                                <div className="font-mono text-[11px] text-emerald-200/90 break-all">{tx.prevHash || 'Genesis / Legacy'}</div>
                              </div>

                              <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3">
                                <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">On-Chain Tx Hash</div>
                                <div className="font-mono text-[11px] text-cyan-200 break-all">
                                  {tx.transactionHash || 'Not broadcast to external RPC (sealed in DB SHA-256 hash chain)'}
                                </div>
                              </div>

                              <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-1">
                                <div className="text-[10px] uppercase tracking-wider text-slate-400">Signed By (Account Tag)</div>
                                <div className="text-slate-100 font-semibold">{tx.actor} • {tx.actorRole}</div>
                                <div className="font-mono text-[10px] text-cyan-300/90 break-all">{tx.actorAccountTag || tx.actorId || '—'}</div>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                              <div className="text-[10px] text-amber-300/90 flex items-center gap-1.5">
                                <Lock className="w-3 h-3 flex-shrink-0" />
                                <span>
                                  Record: <code className="font-mono">{tx.recordId}</code> • Timestamp: {new Date(tx.timestamp).toLocaleString()}
                                </span>
                              </div>
                              {(tx.productId || tx.cropId) && (
                                <a
                                  href={`/trace/${tx.productId || tx.cropId}`}
                                  className="px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-indigo-200 text-[11px] font-bold flex items-center gap-1 transition"
                                >
                                  Trace Journey <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 flex items-center gap-1 text-xs font-semibold"
          >
            <ChevronLeft className="w-4 h-4" /> Prev
          </button>
          <span className="text-xs text-slate-300">
            Page {page + 1} / {totalPages}
          </span>
          <button
            disabled={page + 1 >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 flex items-center gap-1 text-xs font-semibold"
          >
            Next <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
