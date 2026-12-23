import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import MacDock, { DockItem } from '../components/ui/MacDock';
import {
  Users, Package, TrendingUp, IndianRupee, Activity, BarChart3,
  PieChart, MapPin, Eye, Settings, LogOut, AlertCircle, Shield, RefreshCw,
  CheckCircle, ArrowUpRight, Wallet, Coins
} from 'lucide-react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer,
  BarChart, Bar, PieChart as RechartsPie, Pie, Cell, Legend
} from 'recharts';
import api from '../services/api';

const COLORS = ['#16a34a', '#f59e0b', '#3b82f6', '#ef4444', '#8b5cf6', '#ec4899'];

const formatINR = (val: number | undefined | null): string => {
  const num = Number(val || 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export default function AdminDashboard() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [stats, setStats] = useState({
    totalUsers: 0,
    totalFarms: 0,
    totalProducts: 0,
    activeProducts: 0,
    totalOrders: 0,
    paidOrdersCount: 0,
    deliveredOrdersCount: 0,
    activeOrders: 0,
    totalRevenue: 0,
    grossRevenue: 0,
    platformProfit: 0,
    farmerPayout: 0,
    deliveredRevenue: 0,
    deliveredProfit: 0,
    inFlightRevenue: 0,
    totalBlockchainRecords: 0,
    verificationRate: 0,
  });
  const [recentActivity, setRecentActivity] = useState<any[]>([]);
  const [blockchainEvents, setBlockchainEvents] = useState<any[]>([]);
  const [platformStats, setPlatformStats] = useState<any[]>([]);
  const [userDistribution, setUserDistribution] = useState<any[]>([]);
  const [topProducts, setTopProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  useEffect(() => {
    loadDashboardData();
    const interval = setInterval(() => loadDashboardData(true), 5000);
    const onFocus = () => loadDashboardData(true);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const loadDashboardData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      if (!silent) setError(null);
      const res = await api.get('/admin/stats');
      if (res.data && res.data.success) {
        const payload = res.data.data;
        setStats(prev => ({ ...prev, ...payload.stats }));
        setPlatformStats(payload.platformStats || []);
        setUserDistribution(payload.userDistribution || []);
        setTopProducts(payload.topProducts || []);
        setRecentActivity(payload.recentTransactions || []);
        setBlockchainEvents(payload.recentBlockchainEvents || []);
        setLastSyncedAt(new Date());
      } else if (!silent) {
        throw new Error(res.data?.message || 'Failed to load dashboard stats');
      }
    } catch (err: any) {
      if (!silent) {
        console.error('Failed to load admin dashboard data:', err);
        setError(err.message || 'Failed to load admin stats. Please verify the backend server.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const dockItems: DockItem[] = [
    { id: 'dashboard', icon: BarChart3, label: t('nav.dashboard'), active: true, gradient: 'linear-gradient(135deg,#3b82f6,#1d4ed8)', onClick: () => navigate('/admin/dashboard') },
    { id: 'users', icon: Users, label: 'Users', badge: stats.totalUsers || undefined, gradient: 'linear-gradient(135deg,#22c55e,#15803d)', onClick: () => navigate('/admin/users') },
    { id: 'farms', icon: MapPin, label: 'Farms', gradient: 'linear-gradient(135deg,#10b981,#047857)', onClick: () => navigate('/admin/farms') },
    { id: 'products', icon: Package, label: 'Products', gradient: 'linear-gradient(135deg,#f59e0b,#d97706)', onClick: () => navigate('/admin/products') },
    { id: 'analytics', icon: PieChart, label: 'Analytics', gradient: 'linear-gradient(135deg,#8b5cf6,#6d28d9)', onClick: () => navigate('/admin/analytics') },
    { id: 'verify', icon: Eye, label: 'Verifications', gradient: 'linear-gradient(135deg,#ec4899,#be185d)', onClick: () => navigate('/admin/verifications') },
    { id: 'blockchain', icon: Shield, label: 'Blockchain Ledger', badge: stats.totalBlockchainRecords || undefined, gradient: 'linear-gradient(135deg,#6366f1,#4338ca)', onClick: () => navigate('/blockchain') },
    { id: 'settings', icon: Settings, label: 'Settings', gradient: 'linear-gradient(135deg,#64748b,#334155)', onClick: () => navigate('/admin/settings') },
    { id: 'logout', icon: LogOut, label: t('nav.logout'), gradient: 'linear-gradient(135deg,#ef4444,#b91c1c)', onClick: () => { localStorage.removeItem('token'); localStorage.removeItem('user'); sessionStorage.clear(); window.location.href = '/login'; } },
  ];

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-purple-50">
        <div className="text-center p-8 max-w-md bg-white rounded-3xl shadow-xl">
          <AlertCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Failed to Load Admin Stats</h2>
          <p className="text-gray-600 mb-6">{error}</p>
          <button
            onClick={() => loadDashboardData(false)}
            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold transition-all shadow-md"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-purple-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-16 w-16 border-b-4 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600 text-lg">Loading live admin financials & ledger...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50">
      <div className="p-4 sm:p-8 pb-28 max-w-7xl mx-auto">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div>
            <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 mb-1">
              Admin Control Center
            </h1>
            <p className="text-gray-600 text-sm flex items-center gap-2 flex-wrap">
              <span>Live company revenue, profit (₹), user activity & immutable blockchain ledger</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Live Sync 5s
              </span>
            </p>
            {lastSyncedAt && (
              <p className="text-xs text-gray-400 mt-1">Last synced {lastSyncedAt.toLocaleTimeString()}</p>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => loadDashboardData(true)}
              className="px-3.5 py-2.5 bg-white border border-gray-200 hover:bg-gray-50 rounded-xl shadow-sm text-sm font-semibold text-gray-700 flex items-center gap-1.5"
            >
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
            <button
              onClick={() => navigate('/blockchain')}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-md text-sm font-bold flex items-center gap-1.5"
            >
              <Shield className="h-4 w-4" />
              Blockchain Ledger ({stats.totalBlockchainRecords})
            </button>
          </div>
        </motion.div>

        {/* Primary Financial KPIs (ALL IN ₹ INDIAN RUPEES) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 mb-6">
          {[
            {
              title: 'Total Revenue (GMV)',
              value: formatINR(stats.grossRevenue),
              subValue: `${stats.paidOrdersCount} paid order${stats.paidOrdersCount === 1 ? '' : 's'} total`,
              icon: IndianRupee,
              color: 'from-emerald-600 to-green-700',
            },
            {
              title: 'Company Profit (5% Fee)',
              value: formatINR(stats.platformProfit),
              subValue: `Realized: ${formatINR(stats.deliveredProfit)} on delivered`,
              icon: Coins,
              color: 'from-indigo-600 to-purple-700',
            },
            {
              title: 'Farmer Payouts (95%)',
              value: formatINR(stats.farmerPayout),
              subValue: `In-flight orders: ${formatINR(stats.inFlightRevenue)}`,
              icon: Wallet,
              color: 'from-blue-600 to-cyan-700',
            },
            {
              title: 'Sealed Blockchain Blocks',
              value: stats.totalBlockchainRecords.toLocaleString('en-IN'),
              subValue: 'Immutable SHA-256 audit entries',
              icon: Shield,
              color: 'from-slate-800 to-slate-900',
            },
          ].map((stat, index) => (
            <motion.div
              key={index}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 + index * 0.04 }}
              className={`bg-gradient-to-br ${stat.color} rounded-2xl p-5 text-white shadow-xl`}
            >
              <div className="flex justify-between items-start gap-2">
                <div>
                  <p className="text-white/80 text-xs font-semibold uppercase tracking-wider mb-1">{stat.title}</p>
                  <h3 className="text-2xl sm:text-3xl font-black tracking-tight">{stat.value}</h3>
                  <p className="text-white/75 text-xs mt-1.5">{stat.subValue}</p>
                </div>
                <stat.icon className="h-8 w-8 opacity-80 flex-shrink-0" />
              </div>
            </motion.div>
          ))}
        </div>

        {/* Platform Operational Counters (Real DB Counts Only) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500">Registered Users</p>
              <p className="text-2xl font-black text-gray-900 mt-0.5">{stats.totalUsers}</p>
            </div>
            <Users className="h-7 w-7 text-blue-600 bg-blue-50 p-1.5 rounded-xl" />
          </div>
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500">Registered Farms</p>
              <p className="text-2xl font-black text-gray-900 mt-0.5">{stats.totalFarms}</p>
            </div>
            <MapPin className="h-7 w-7 text-emerald-600 bg-emerald-50 p-1.5 rounded-xl" />
          </div>
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500">In-Stock Products</p>
              <p className="text-2xl font-black text-gray-900 mt-0.5">
                {stats.activeProducts} <span className="text-xs font-normal text-gray-400">/ {stats.totalProducts}</span>
              </p>
            </div>
            <Package className="h-7 w-7 text-amber-600 bg-amber-50 p-1.5 rounded-xl" />
          </div>
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500">Active / Delivered Orders</p>
              <p className="text-2xl font-black text-gray-900 mt-0.5">
                {stats.activeOrders} <span className="text-xs font-normal text-emerald-600">/ {stats.deliveredOrdersCount} done</span>
              </p>
            </div>
            <CheckCircle className="h-7 w-7 text-purple-600 bg-purple-50 p-1.5 rounded-xl" />
          </div>
        </div>

        {/* Immutable Blockchain Ledger Updates (Admin Only Live Feed) */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-3xl p-6 shadow-lg border border-indigo-100 mb-8"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <Shield className="h-5 w-5 text-indigo-600" />
                Live Immutable Blockchain Updates
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-700">
                  {stats.totalBlockchainRecords} recorded
                </span>
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Every crop creation, harvest, packing, pickup, transit update, sale, and delivery is sealed with a unique `BLK-...` ID & SHA-256 hash.
              </p>
            </div>
            <button
              onClick={() => navigate('/blockchain')}
              className="text-indigo-600 hover:text-indigo-800 text-xs font-bold flex items-center gap-1 whitespace-nowrap"
            >
              Open Farmer ID Audit Center <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 uppercase tracking-wider">
                  <th className="p-3 font-bold rounded-l-xl">Block / Record ID</th>
                  <th className="p-3 font-bold">Event</th>
                  <th className="p-3 font-bold">Crop / Product</th>
                  <th className="p-3 font-bold">Actor</th>
                  <th className="p-3 font-bold">Location</th>
                  <th className="p-3 font-bold">Hash</th>
                  <th className="p-3 font-bold text-right rounded-r-xl">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {blockchainEvents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-gray-400">
                      No blockchain updates recorded yet.
                    </td>
                  </tr>
                ) : (
                  blockchainEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-indigo-50/40 transition-colors">
                      <td className="p-3 font-mono font-bold text-indigo-700 whitespace-nowrap">
                        {ev.blockNumber ? `#${ev.blockNumber} · ` : ''}{ev.recordId}
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          {ev.eventType.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="p-3 font-semibold text-gray-900">{ev.subject}</td>
                      <td className="p-3 text-gray-700">{ev.actor} <span className="text-[10px] text-gray-400">({ev.actorRole})</span></td>
                      <td className="p-3 text-gray-500 max-w-[200px] truncate">{ev.location}</td>
                      <td className="p-3 font-mono text-[10px] text-gray-500">
                        {ev.evidenceHash ? `${ev.evidenceHash.slice(0, 12)}…` : 'DB sealed'}
                      </td>
                      <td className="p-3 text-right text-gray-500 whitespace-nowrap">
                        {new Date(ev.timestamp).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </motion.div>

        {/* Charts Section */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          {/* Revenue & Company Profit Chart (₹) */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-3xl p-6 shadow-lg lg:col-span-2"
          >
            <h3 className="text-xl font-bold text-gray-800 mb-1 flex items-center gap-2">
              <IndianRupee className="h-5 w-5 text-emerald-600" />
              Gross Revenue vs. Company Profit (₹)
            </h3>
            <p className="text-xs text-gray-500 mb-4">Calculated live from all paid consumer orders (5% platform profit margin).</p>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={platformStats}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="month" />
                <YAxis tickFormatter={(v) => `₹${v}`} />
                <RechartsTooltip formatter={(value: any, name: any) => [formatINR(Number(value)), name]} />
                <Legend />
                <Bar dataKey="revenue" fill="#16a34a" name="Gross Revenue (₹)" radius={[6, 6, 0, 0]} />
                <Bar dataKey="profit" fill="#6366f1" name="Company Profit 5% (₹)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </motion.div>

          {/* User Distribution */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-3xl p-6 shadow-lg"
          >
            <h3 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
              <PieChart className="h-5 w-5 text-purple-600" />
              User Distribution
            </h3>
            <ResponsiveContainer width="100%" height={280}>
              <RechartsPie>
                <Pie
                  data={userDistribution}
                  cx="50%"
                  cy="45%"
                  labelLine={false}
                  label={({ name, value }) => `${name}: ${value}`}
                  outerRadius={78}
                  fill="#8884d8"
                  dataKey="value"
                >
                  {userDistribution.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <RechartsTooltip />
                <Legend />
              </RechartsPie>
            </ResponsiveContainer>
          </motion.div>
        </div>

        {/* Bottom Grid: Top Products (₹) & Recent Activity */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <motion.div
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-white rounded-3xl p-6 shadow-lg"
          >
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                <Package className="h-5 w-5 text-emerald-600" />
                Top Inventory Value (₹)
              </h3>
              <button
                onClick={() => navigate('/admin/products')}
                className="text-blue-600 hover:text-blue-700 text-xs font-bold"
              >
                View All
              </button>
            </div>
            <div className="space-y-3">
              {topProducts.map((product, index) => (
                <div
                  key={product.id}
                  className="flex items-center justify-between p-3.5 bg-gray-50 rounded-xl hover:bg-gray-100 transition-all"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-emerald-100 rounded-full flex items-center justify-center font-bold text-emerald-700 text-sm">
                      #{index + 1}
                    </div>
                    <div>
                      <h4 className="font-bold text-gray-900 text-sm">{product.name}</h4>
                      <p className="text-xs text-gray-500">{product.farmer} • {product.pricePerKg}/kg</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-emerald-700 text-sm">{product.revenue}</div>
                    <div className="text-xs text-gray-500">{product.quantity}</div>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-white rounded-3xl p-6 shadow-lg"
          >
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                <Activity className="h-5 w-5 text-blue-600" />
                Recent Platform Events
              </h3>
              <button
                onClick={() => navigate('/blockchain')}
                className="text-indigo-600 hover:text-indigo-700 text-xs font-bold"
              >
                Audit All
              </button>
            </div>
            <div className="space-y-3">
              {recentActivity.map((activity) => (
                <div
                  key={activity.id}
                  className="flex items-center justify-between p-3.5 bg-gray-50 rounded-xl hover:bg-gray-100 transition-all"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-indigo-100 flex items-center justify-center">
                      <TrendingUp className="h-4 w-4 text-indigo-600" />
                    </div>
                    <div>
                      <h4 className="font-bold text-gray-900 text-sm">{activity.type} — {activity.subject}</h4>
                      <p className="text-xs text-gray-500">{activity.user}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-xs font-bold text-indigo-700">{activity.amount}</div>
                    <div className="text-[11px] text-gray-400">{activity.time}</div>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      </div>

      <MacDock items={dockItems} />
    </div>
  );
}
