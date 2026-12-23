import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Shield, ShieldCheck, ShieldAlert, Search, ChevronDown, ChevronUp, Clock, MapPin, CheckCircle,
  Package, Truck, Activity, AlertCircle, RefreshCw, ChevronLeft, ChevronRight,
  Lock, Copy, Check, Users, BarChart3, Eye, Settings, LogOut, Link2, Sprout, X,
  ShoppingBag, CreditCard, UserPlus, Store, Leaf, User, ExternalLink
} from 'lucide-react';
import MacDock, { DockItem } from '../components/ui/MacDock';
import UserBlockchainLedger from '../components/UserBlockchainLedger';
import { supplyChainService } from '../services/supplyChainService';
import { getProductImageUrl } from '../utils/productImages';

interface BlockchainEvent {
  id: string;
  recordId?: string;
  hash: string | null;
  transactionHash?: string | null;
  evidenceHash?: string | null;
  prevHash?: string | null;
  blockNumber: number | null;
  eventType: string;
  action?: string;
  productId: string;
  cropId?: string | null;
  orderId?: string | null;
  shipmentId?: string | null;
  amountInr?: number | null;
  productName: string;
  productSku: string;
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
  metadata: Record<string, any> | null;
}

interface UserDirectoryItem {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  ledgerAccountTag?: string;
  farmName?: string | null;
  farmSize?: number;
  cropsCount?: number;
  ordersCount?: number;
  shipmentsCount?: number;
  ledgerEventsCount: number;
}

interface UserAuditDossier {
  user: { id: string; name: string; email: string; phone?: string; role: string; ledgerAccountTag?: string; createdAt: string };
  farm: { id: string; name: string; size: number; certification?: string; organicCertified: boolean; location: any; fieldsCount: number } | null;
  summary: { totalCrops: number; lockedHarvestedCrops: number; totalProducts: number; totalLedgerEntries: number; chainIntegrity: string; immutabilityPolicy: string };
  crops: Array<{
    id: string; name: string; type: string; variety?: string; area: number;
    growthStage: string; estimatedYield?: number; actualYield?: number;
    qrCode?: string; imageUrl?: string | null; locked: boolean;
    products: Array<{ id: string; name: string; sku: string; batchNumber: string; price: number; quantity: number; status: string }>;
  }>;
  events: BlockchainEvent[];
}

const eventConfig: Record<string, { icon: any; color: string; bg: string; label: string }> = {
  USER_REGISTERED:    { icon: UserPlus,    color: 'text-cyan-300',    bg: 'bg-cyan-500/20',    label: 'Account Created' },
  FARM_REGISTERED:    { icon: Sprout,      color: 'text-emerald-300', bg: 'bg-emerald-500/20', label: 'Farm Registered' },
  CROP_CREATED:       { icon: Sprout,      color: 'text-lime-300',    bg: 'bg-lime-500/20',    label: 'Crop Planted' },
  STAGE_UPDATED:      { icon: Activity,    color: 'text-amber-300',   bg: 'bg-amber-500/20',   label: 'Stage Updated' },
  PHOTO_UPDATED:      { icon: CheckCircle, color: 'text-purple-300',  bg: 'bg-purple-500/20',  label: 'Photo Anchored' },
  ORDER_PLACED:       { icon: ShoppingBag, color: 'text-pink-300',    bg: 'bg-pink-500/20',    label: 'Order Placed' },
  PAYMENT_CONFIRMED:  { icon: CreditCard,  color: 'text-indigo-300',  bg: 'bg-indigo-500/20',  label: 'Payment Confirmed' },
  ORDER_PACKED:       { icon: Package,     color: 'text-blue-300',    bg: 'bg-blue-500/20',    label: 'Order Packed' },
  ORDER_CANCELLED:    { icon: AlertCircle, color: 'text-red-300',     bg: 'bg-red-500/20',     label: 'Order Cancelled' },
  SHIPMENT_CLAIMED:   { icon: Truck,       color: 'text-sky-300',     bg: 'bg-sky-500/20',     label: 'Shipment Claimed' },
  SHIPMENT_PICKED_UP: { icon: Truck,       color: 'text-amber-300',   bg: 'bg-amber-500/20',   label: 'Picked Up' },
  IN_TRANSIT_UPDATE:  { icon: Truck,       color: 'text-orange-300',  bg: 'bg-orange-500/20',  label: 'In Transit' },
  ORDER_DELIVERED:    { icon: CheckCircle, color: 'text-teal-300',    bg: 'bg-teal-500/20',    label: 'Delivered' },
  PLANTED:            { icon: Sprout,      color: 'text-lime-300',    bg: 'bg-lime-500/20',    label: 'Planted' },
  HARVESTED:          { icon: Package,     color: 'text-green-300',   bg: 'bg-green-500/20',   label: 'Harvested & Locked' },
  PROCESSED:          { icon: Activity,    color: 'text-orange-300',  bg: 'bg-orange-500/20',  label: 'Processed' },
  PACKAGED:           { icon: Package,     color: 'text-blue-300',    bg: 'bg-blue-500/20',    label: 'Packaged' },
  SHIPPED:            { icon: Truck,       color: 'text-amber-300',   bg: 'bg-amber-500/20',   label: 'Shipped' },
  QUALITY_CHECK:      { icon: CheckCircle, color: 'text-purple-300',  bg: 'bg-purple-500/20',  label: 'Update / Verify' },
  RECEIVED:           { icon: CheckCircle, color: 'text-teal-300',    bg: 'bg-teal-500/20',    label: 'Delivered' },
  RETAIL:             { icon: ShoppingBag, color: 'text-pink-300',    bg: 'bg-pink-500/20',    label: 'Order Placed' },
  SOLD:               { icon: CreditCard,  color: 'text-indigo-300',  bg: 'bg-indigo-500/20',  label: 'Payment / Sale' },
};

const PAGE_SIZE = 12;

function shortHash(hash?: string | null): string {
  if (!hash) return '—';
  if (hash.length <= 20) return hash;
  return `${hash.slice(0, 12)}...${hash.slice(-8)}`;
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

function readCurrentUser(): any {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function UserLedgerPage({ role }: { role: string }) {
  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    sessionStorage.clear();
    window.location.href = '/login';
  };

  const dockItems: DockItem[] = [
    ...(role === 'FARMER'
      ? [{ id: 'home', icon: Leaf, label: 'Farmer Dashboard', gradient: 'linear-gradient(135deg,#22c55e,#15803d)', onClick: () => (window.location.href = '/farmer/dashboard') }]
      : role === 'DISTRIBUTOR'
      ? [{ id: 'home', icon: Truck, label: 'Distributor Dashboard', gradient: 'linear-gradient(135deg,#3b82f6,#1d4ed8)', onClick: () => (window.location.href = '/distributor/dashboard') }]
      : []),
    { id: 'market', icon: Store, label: 'Marketplace', gradient: 'linear-gradient(135deg,#06b6d4,#0e7490)', onClick: () => (window.location.href = '/marketplace') },
    { id: 'blockchain', icon: Shield, label: 'Blockchain Ledger', active: true, gradient: 'linear-gradient(135deg,#6366f1,#4338ca)', onClick: () => (window.location.href = '/blockchain') },
    { id: 'profile', icon: User, label: 'Profile', gradient: 'linear-gradient(135deg,#8b5cf6,#6d28d9)', onClick: () => (window.location.href = '/profile') },
    { id: 'logout', icon: LogOut, label: 'Logout', gradient: 'linear-gradient(135deg,#ef4444,#b91c1c)', onClick: logout },
  ];

  const roleSubtitle: Record<string, string> = {
    FARMER: 'Every farm setup, crop planting, harvest lock, photo hash, order, packing, payment, and delivery tied to your farm — sealed in an immutable SHA-256 hash chain.',
    DISTRIBUTOR: 'Every shipment claim, farm pickup, transit checkpoint, and consumer delivery you perform — sealed in an immutable SHA-256 hash chain.',
    CONSUMER: 'Every order you place, payment confirmation, farm packing, shipment pickup, transit update, and delivery — sealed in an immutable SHA-256 hash chain.',
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-4 sm:p-8 pt-24 pb-32 text-white">
      <div className="max-w-6xl mx-auto">
        <UserBlockchainLedger
          title="My Blockchain Transactions"
          subtitle={roleSubtitle[role] || 'Every transaction tied to your account is sealed into an append-only SHA-256 hash chain.'}
          pageSize={12}
        />
      </div>
      <MacDock items={dockItems} />
    </div>
  );
}

function AdminBlockchainLedger() {
  const [events, setEvents] = useState<BlockchainEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [chainStatus, setChainStatus] = useState<{ status: string; chainedBlocks: number; brokenLinksCount: number } | null>(null);
  const [roleFilter, setRoleFilter] = useState('');
  const [users, setUsers] = useState<UserDirectoryItem[]>([]);
  const [selectedDossier, setSelectedDossier] = useState<UserAuditDossier | null>(null);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierError, setDossierError] = useState<string | null>(null);

  const copyText = (text: string, key: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(0);
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const fetchChainStatus = useCallback(async () => {
    try {
      const res = await supplyChainService.verifyChain();
      if (res?.success && res.data) setChainStatus(res.data);
    } catch {}
  }, []);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await supplyChainService.getAdminUsers(roleFilter || undefined);
      if (res?.success) setUsers(res.data || []);
    } catch (e) {
      console.warn('Could not load users directory', e);
    }
  }, [roleFilter]);

  const inspectUserById = useCallback(async (userId: string) => {
    if (!userId.trim()) return;
    setDossierLoading(true);
    setDossierError(null);
    try {
      const res = await supplyChainService.getAdminUserAudit(userId.trim());
      if (res?.success && res.data) {
        setSelectedDossier(res.data);
      } else {
        setDossierError('User record not found.');
      }
    } catch (err: any) {
      setSelectedDossier(null);
      setDossierError(err?.response?.data?.message || 'Could not load user blockchain audit.');
    } finally {
      setDossierLoading(false);
    }
  }, []);

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await supplyChainService.getAllEvents({
        search: debouncedSearch || undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setEvents(result.data || []);
      setTotal(result.total || 0);
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Admin access required to load global blockchain ledger.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, page]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  useEffect(() => {
    fetchEvents();
    fetchChainStatus();
  }, [fetchEvents, fetchChainStatus]);

  useEffect(() => {
    if (/^[0-9a-fA-F]{24}$/.test(debouncedSearch) || debouncedSearch.includes('@')) {
      inspectUserById(debouncedSearch);
    }
  }, [debouncedSearch, inspectUserById]);

  const dockItems: DockItem[] = [
    { id: 'dashboard', icon: BarChart3, label: 'Dashboard', gradient: 'linear-gradient(135deg,#3b82f6,#1d4ed8)', onClick: () => (window.location.href = '/admin/dashboard') },
    { id: 'users', icon: Users, label: 'Users', gradient: 'linear-gradient(135deg,#22c55e,#15803d)', onClick: () => (window.location.href = '/admin/users') },
    { id: 'farms', icon: MapPin, label: 'Farms', gradient: 'linear-gradient(135deg,#10b981,#047857)', onClick: () => (window.location.href = '/admin/farms') },
    { id: 'products', icon: Package, label: 'Products', gradient: 'linear-gradient(135deg,#f59e0b,#d97706)', onClick: () => (window.location.href = '/admin/products') },
    { id: 'verify', icon: Eye, label: 'Verifications', gradient: 'linear-gradient(135deg,#ec4899,#be185d)', onClick: () => (window.location.href = '/admin/verifications') },
    { id: 'blockchain', icon: Shield, label: 'Blockchain Ledger', active: true, gradient: 'linear-gradient(135deg,#6366f1,#4338ca)', onClick: () => (window.location.href = '/blockchain') },
    { id: 'settings', icon: Settings, label: 'Settings', gradient: 'linear-gradient(135deg,#64748b,#334155)', onClick: () => (window.location.href = '/admin/settings') },
    { id: 'logout', icon: LogOut, label: 'Logout', gradient: 'linear-gradient(135deg,#ef4444,#b91c1c)', onClick: () => { localStorage.removeItem('token'); localStorage.removeItem('user'); sessionStorage.clear(); window.location.href = '/login'; } },
  ];

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const roleBadge: Record<string, string> = {
    FARMER: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
    DISTRIBUTOR: 'bg-blue-500/20 text-blue-300 border-blue-400/30',
    CONSUMER: 'bg-pink-500/20 text-pink-300 border-pink-400/30',
    ADMIN: 'bg-purple-500/20 text-purple-300 border-purple-400/30',
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-purple-950 to-slate-900 p-4 sm:p-8 pt-24 pb-32 text-white">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white/5 backdrop-blur-xl border border-purple-500/30 rounded-3xl p-6 sm:p-8 shadow-2xl"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="p-3.5 bg-purple-600/30 border border-purple-400/40 rounded-2xl">
                <Shield className="w-8 h-8 text-purple-300" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Global Blockchain Ledger</h1>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-500/20 text-purple-200 border border-purple-400/30 flex items-center gap-1">
                    <Lock className="w-3 h-3" /> ADMIN EXPLORER
                  </span>
                  {chainStatus && (
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 border ${
                      chainStatus.status === 'VERIFIED'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                        : 'bg-red-500/20 text-red-300 border-red-400/30'
                    }`}>
                      {chainStatus.status === 'VERIFIED' ? <ShieldCheck className="w-3 h-3" /> : <ShieldAlert className="w-3 h-3" />}
                      {chainStatus.status} ({chainStatus.chainedBlocks} blocks)
                    </span>
                  )}
                </div>
                <p className="text-purple-200/80 text-xs sm:text-sm mt-1">
                  Immutable append-only hash-chained ledger across ALL users — Farmers, Distributors, Consumers & Admins. No edits or deletions allowed.
                </p>
              </div>
            </div>
            <button
              onClick={() => { fetchEvents(); fetchUsers(); fetchChainStatus(); if (selectedDossier) inspectUserById(selectedDossier.user.id); }}
              className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-2 shadow-lg transition self-start sm:self-center"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh Ledger
            </button>
          </div>

          {/* Search Bar */}
          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-5 h-5 text-purple-300/70 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim()) inspectUserById(search.trim());
                }}
                placeholder="Search by User ID, Email, Order ID, Record ID (BLK-...), Crop/Product, or SHA-256 Hash..."
                className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-slate-900/70 border border-white/15 text-white placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </div>
            <button
              onClick={() => inspectUserById(search.trim())}
              disabled={!search.trim() || dossierLoading}
              className="px-5 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-sm font-bold transition flex items-center justify-center gap-2"
            >
              <Users className="w-4 h-4" />
              Audit User ID
            </button>
          </div>

          {/* Universal User Directory */}
          <div className="mt-5">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-purple-300/80">
                All Users Ledger Directory ({users.length}) — Click any user to audit every transaction:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['', 'FARMER', 'DISTRIBUTOR', 'CONSUMER', 'ADMIN'].map((r) => (
                  <button
                    key={r || 'ALL'}
                    onClick={() => setRoleFilter(r)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition ${
                      roleFilter === r
                        ? 'bg-purple-500 text-white border-purple-400'
                        : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {r || 'ALL'}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto pr-1">
              {users.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center gap-2 bg-white/10 hover:bg-white/15 border border-white/15 rounded-xl px-3 py-1.5 text-xs transition"
                >
                  <button
                    onClick={() => {
                      setSearch(u.id);
                      inspectUserById(u.id);
                    }}
                    className="font-semibold text-white hover:text-emerald-300 transition text-left flex items-center gap-1.5"
                  >
                    <span>{u.name}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${roleBadge[u.role] || 'bg-white/10 text-slate-200'}`}>
                      {u.role}
                    </span>
                  </button>
                  <button
                    onClick={() => copyText(u.id, `usr-${u.id}`)}
                    title={`Copy User ID: ${u.id}`}
                    className="px-1.5 py-0.5 rounded bg-slate-900/70 text-[10px] font-mono text-emerald-300 flex items-center gap-1 hover:bg-slate-800"
                  >
                    {copiedKey === `usr-${u.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {u.id.slice(-6)}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </motion.div>

        {/* Dossier Error */}
        {dossierError && (
          <div className="bg-red-500/15 border border-red-400/30 text-red-200 rounded-2xl p-4 flex items-center justify-between text-sm">
            <span className="flex items-center gap-2"><AlertCircle className="w-4 h-4" /> {dossierError}</span>
            <button onClick={() => setDossierError(null)}><X className="w-4 h-4" /></button>
          </div>
        )}

        {/* Admin User Audit Dossier */}
        <AnimatePresence>
          {selectedDossier && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="bg-gradient-to-br from-emerald-950/90 to-slate-900 border border-emerald-500/40 rounded-3xl p-6 shadow-2xl space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-white/10 pb-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-xl font-black text-white">{selectedDossier.user.name}</h2>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${roleBadge[selectedDossier.user.role] || ''}`}>
                      {selectedDossier.user.role}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                      Chain Integrity: {selectedDossier.summary.chainIntegrity}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-1">
                    {selectedDossier.user.email} • {selectedDossier.user.phone || 'No phone'}
                  </p>
                  <div className="flex items-center gap-2 mt-2 flex-wrap">
                    <span className="text-[11px] text-slate-400">User ID:</span>
                    <code className="text-xs font-mono bg-black/40 text-emerald-300 px-2.5 py-1 rounded-lg border border-emerald-500/30">
                      {selectedDossier.user.id}
                    </code>
                    {selectedDossier.user.ledgerAccountTag && (
                      <code className="text-[11px] font-mono bg-black/40 text-cyan-300 px-2.5 py-1 rounded-lg border border-cyan-500/30">
                        {selectedDossier.user.ledgerAccountTag}
                      </code>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => setSelectedDossier(null)}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1 self-start"
                >
                  <X className="w-3.5 h-3.5" /> Close Audit
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Total Ledger Entries', val: selectedDossier.summary.totalLedgerEntries },
                  { label: 'Farm Size', val: `${selectedDossier.farm?.size || 0} ha` },
                  { label: 'Total Crops', val: selectedDossier.summary.totalCrops },
                  { label: 'Locked Harvests', val: selectedDossier.summary.lockedHarvestedCrops },
                ].map((k, i) => (
                  <div key={i} className="bg-black/30 rounded-2xl p-3.5 border border-white/10">
                    <div className="text-[11px] text-slate-400">{k.label}</div>
                    <div className="text-2xl font-black text-emerald-300 mt-0.5">{k.val}</div>
                  </div>
                ))}
              </div>

              {selectedDossier.crops.length > 0 && (
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 mb-2.5">
                    Crops Registered Under This User ({selectedDossier.crops.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {selectedDossier.crops.map((c) => (
                      <div key={c.id} className="bg-black/30 border border-white/10 rounded-2xl p-3 flex items-center gap-3">
                        <img
                          src={getProductImageUrl({ name: c.name, cropType: c.type, imageUrl: c.imageUrl })}
                          alt={c.name}
                          className="w-14 h-14 rounded-xl object-cover flex-shrink-0 border border-white/10"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-xs text-white truncate">{c.name}</div>
                          <div className="text-[10px] text-slate-400 font-mono truncate">ID: {c.id}</div>
                          <span className="inline-block mt-1 text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-slate-200 font-semibold">
                            {c.growthStage.replace(/_/g, ' ')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300 mb-2">
                  All Immutable Transactions For {selectedDossier.user.name} ({selectedDossier.events.length})
                </h3>
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {selectedDossier.events.map((ev) => {
                    const cfg = eventConfig[ev.action || ''] || eventConfig[ev.eventType] || eventConfig.QUALITY_CHECK;
                    return (
                      <div key={ev.id} className="bg-black/35 border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-[10px] text-indigo-300 font-bold">
                              {ev.blockNumber !== null ? `#${ev.blockNumber}` : 'LEGACY'}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${cfg.bg} ${cfg.color}`}>
                              {cfg.label}
                            </span>
                            <span className="font-semibold text-white truncate">{ev.productName}</span>
                            {ev.amountInr && ev.amountInr > 0 && (
                              <span className="text-[10px] font-bold text-amber-300">₹{ev.amountInr.toLocaleString('en-IN')}</span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5 truncate">
                            {ev.recordId} • {shortHash(ev.evidenceHash)}
                          </div>
                        </div>
                        <div className="text-[10px] text-slate-400 whitespace-nowrap">{timeAgo(ev.timestamp)}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Global Immutable Ledger List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-purple-200/80 px-1 flex-wrap gap-2">
            <span>Showing <strong>{events.length}</strong> of <strong>{total}</strong> immutable ledger records</span>
            <span className="flex items-center gap-1.5 text-emerald-300 font-semibold">
              <Lock className="w-3.5 h-3.5" /> Append-Only • Tamper-Evident SHA-256 Chain
            </span>
          </div>

          {error && (
            <div className="bg-red-500/15 border border-red-400/30 text-red-200 rounded-2xl p-6 text-center">
              <AlertCircle className="w-8 h-8 mx-auto mb-2" />
              <p className="font-semibold">{error}</p>
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="bg-white/5 border border-white/10 rounded-2xl p-5 animate-pulse h-20" />
              ))}
            </div>
          ) : events.length === 0 ? (
            <div className="bg-white/5 border border-white/10 rounded-2xl p-12 text-center text-slate-400">
              No immutable ledger entries match "{search}".
            </div>
          ) : (
            events.map((ev) => {
              const cfg = eventConfig[ev.action || ''] || eventConfig[ev.eventType] || eventConfig.QUALITY_CHECK;
              const Icon = cfg.icon;
              const isOpen = expanded === ev.id;
              const recordId = ev.recordId || `BLK-${ev.id.slice(-8).toUpperCase()}`;

              return (
                <div key={ev.id} className="bg-white/5 hover:bg-white/[0.07] border border-white/10 rounded-2xl overflow-hidden transition">
                  <button
                    onClick={() => setExpanded(isOpen ? null : ev.id)}
                    className="w-full p-4 sm:p-5 flex items-center gap-4 text-left"
                  >
                    <div className={`w-11 h-11 rounded-xl ${cfg.bg} flex items-center justify-center flex-shrink-0`}>
                      <Icon className={`w-5 h-5 ${cfg.color}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-white">{ev.productName}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${cfg.bg} ${cfg.color}`}>
                          {cfg.label}
                        </span>
                        {ev.amountInr && ev.amountInr > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-400/30">
                            ₹{ev.amountInr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-slate-900/70 text-[10px] font-mono text-purple-300 border border-purple-500/20">
                          {recordId}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 flex items-center gap-0.5">
                          <Lock className="w-2.5 h-2.5" /> {ev.transactionHash ? 'On-Chain' : 'Hash-Chained'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-1 flex items-center gap-3 flex-wrap">
                        <span>{ev.actor} ({ev.actorRole})</span>
                        <span className="flex items-center gap-1"><MapPin className="w-3 h-3" /> {ev.location}</span>
                        <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {timeAgo(ev.timestamp)}</span>
                      </div>
                    </div>
                    <div className="text-right hidden sm:block">
                      <div className="text-[11px] font-mono text-purple-300">
                        {ev.blockNumber ? `Block #${ev.blockNumber}` : 'Legacy'}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                        {shortHash(ev.transactionHash || ev.evidenceHash || ev.hash)}
                      </div>
                    </div>
                    {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-5 pt-2 border-t border-white/10 bg-black/25 text-xs space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <div className="text-slate-400 text-[10px] uppercase">Unique Record ID</div>
                          <div className="font-mono text-emerald-300 break-all">{recordId}</div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[10px] uppercase">Actor User ID (Click to Audit)</div>
                          {ev.actorId ? (
                            <button
                              onClick={() => { setSearch(ev.actorId!); inspectUserById(ev.actorId!); }}
                              className="font-mono text-cyan-300 hover:underline break-all text-left"
                            >
                              {ev.actorId}
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                        <div>
                          <div className="text-slate-400 text-[10px] uppercase">Evidence Hash (SHA-256)</div>
                          <div className="font-mono text-purple-200 break-all">{ev.evidenceHash || ev.hash || '—'}</div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[10px] uppercase flex items-center gap-1">
                            <Link2 className="w-3 h-3" /> Previous Block Hash
                          </div>
                          <div className="font-mono text-slate-300 break-all">{ev.prevHash || 'Genesis / Legacy'}</div>
                        </div>
                      </div>
                      {ev.metadata?.description && (
                        <div className="bg-white/5 rounded-xl p-3 text-slate-200">
                          {ev.metadata.description}
                        </div>
                      )}
                      <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
                        <div className="text-[10px] text-amber-300/90 flex items-center gap-1.5">
                          <Lock className="w-3 h-3" />
                          Immutable record — edits and deletions blocked by protocol. Exact timestamp: {new Date(ev.timestamp).toLocaleString()}
                        </div>
                        {(ev.productId || ev.cropId) && (
                          <a
                            href={`/trace/${ev.productId || ev.cropId}`}
                            className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 text-[10px] font-bold flex items-center gap-1"
                          >
                            Trace <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-4">
              <button
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 flex items-center gap-1 text-xs"
              >
                <ChevronLeft className="w-4 h-4" /> Prev
              </button>
              <span className="text-xs text-slate-300">Page {page + 1} / {totalPages}</span>
              <button
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 flex items-center gap-1 text-xs"
              >
                Next <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      <MacDock items={dockItems} />
    </div>
  );
}

export default function BlockchainExplorer() {
  const user = readCurrentUser();
  const role = user?.role || 'CONSUMER';

  if (role === 'ADMIN') {
    return <AdminBlockchainLedger />;
  }

  return <UserLedgerPage role={role} />;
}
