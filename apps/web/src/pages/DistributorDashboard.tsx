import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { Truck, Package, MapPin, CheckCircle, Clock, TrendingUp, AlertCircle, LogOut, Store, BarChart3, Phone, RefreshCw, Navigation, UserCheck, Shield } from 'lucide-react';
import MacDock, { DockItem } from '../components/ui/MacDock';
import Card from '../components/Card';
import Timeline from '../components/Timeline';
import { shipmentService } from '../services/shipmentService';
import { supplyChainService } from '../services/supplyChainService';
import { getProductImageUrl } from '../utils/productImages';
import { toast } from '../components/Toast';

interface Shipment {
  id: string;
  status: 'ASSIGNED' | 'PICKED_UP' | 'IN_TRANSIT' | 'DELIVERED';
  currentLocation?: string;
  estimatedDelivery?: string;
  actualDelivery?: string;
  pickup?: {
    farmName: string;
    address: string;
    farmerName: string;
    farmerPhone?: string | null;
    farmerEmail?: string | null;
  };
  dropoff?: {
    consumerName: string;
    address: string;
    consumerPhone?: string | null;
    consumerEmail?: string | null;
  };
  order: {
    id: string;
    status?: string;
    totalPrice: number;
    shippingAddress: string;
    consumerName: string;
    consumerPhone?: string | null;
    items: {
      productId?: string;
      name: string;
      quantity: number;
      imageUrl?: string | null;
      cropType?: string;
      farmName: string;
      farmAddress?: string;
    }[];
  };
}

interface SCEvent {
  id: string;
  eventType: string;
  action?: string;
  recordId?: string;
  blockNumber?: number | null;
  evidenceHash?: string | null;
  productName?: string;
  timestamp: string;
  location?: string;
  product?: { name: string };
  transactionHash?: string;
}

export default function DistributorDashboard() {
  const { t } = useTranslation();
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [availableShipments, setAvailableShipments] = useState<Shipment[]>([]);
  const [events, setEvents] = useState<SCEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Checkpoint update form
  const [selectedShipmentId, setSelectedShipmentId] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [currentLocation, setCurrentLocation] = useState('');
  const [updating, setUpdating] = useState(false);

  // Claim modal
  const [showClaimModal, setShowClaimModal] = useState(false);
  const [claiming, setClaiming] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [shipmentsRes, availRes, eventsRes] = await Promise.all([
        shipmentService.getMyShipments(),
        shipmentService.getAvailableShipments(),
        supplyChainService.getMyTransactions({ limit: 10 }),
      ]);
      if (shipmentsRes.success) setShipments(shipmentsRes.data || []);
      if (availRes.success) setAvailableShipments(availRes.data || []);
      if (eventsRes.success) setEvents(eventsRes.data || []);
    } catch (error) {
      if (!silent) console.error('Failed to load dashboard data', error);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const interval = setInterval(() => loadData(true), 5000);
    const onFocus = () => loadData(true);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') loadData(true);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadData]);

  const handleOpenClaimModal = async () => {
    setShowClaimModal(true);
    try {
      const res = await shipmentService.getAvailableShipments();
      if (res.success) setAvailableShipments(res.data || []);
    } catch (error) {
      console.error('Failed to fetch available shipments', error);
      toast.error('Failed to fetch available shipments');
    }
  };

  const handleClaimShipment = async (shipmentId: string) => {
    setClaiming(true);
    try {
      await shipmentService.claimShipment(shipmentId);
      toast.success('Shipment claimed! Farmer and consumer have been notified.');
      setAvailableShipments(prev => prev.filter(s => s.id !== shipmentId));
      window.dispatchEvent(new Event('agrotrace-refresh'));
      await loadData(true);
      setShowClaimModal(false);
    } catch (error: any) {
      console.error('Failed to claim shipment', error);
      const status = error?.response?.status;
      const msg = error?.response?.data?.message || 'Failed to claim shipment';
      if (status === 409) {
        toast.error('Too late — another distributor just confirmed this pickup first!');
      } else {
        toast.error(msg);
      }
      await loadData(true);
    } finally {
      setClaiming(false);
    }
  };

  const handleUpdateStatus = async (shipment: Shipment, newStatus: 'PICKED_UP' | 'IN_TRANSIT' | 'DELIVERED') => {
    const defaultLocation =
      newStatus === 'PICKED_UP'
        ? shipment.pickup?.address || shipment.pickup?.farmName || 'Origin Farm'
        : newStatus === 'DELIVERED'
        ? shipment.dropoff?.address || shipment.order.shippingAddress
        : shipment.currentLocation || 'En Route Highway Hub';

    const location = window.prompt(
      newStatus === 'PICKED_UP'
        ? 'Confirm pickup location (from Farmer):'
        : newStatus === 'IN_TRANSIT'
        ? 'Enter current transit hub / city:'
        : 'Confirm delivery location (to Consumer):',
      defaultLocation
    );
    if (location === null) return;

    try {
      await shipmentService.updateShipmentStatus(shipment.id, newStatus, location.trim() || defaultLocation);
      toast.success(`Shipment updated to ${newStatus.replace('_', ' ')} — consumer & farmer notified!`);
      window.dispatchEvent(new Event('agrotrace-refresh'));
      loadData(true);
    } catch (error: any) {
      console.error(error);
      toast.error(error?.response?.data?.message || 'Failed to update shipment status');
    }
  };

  const handleRecordEvent = async () => {
    if (!selectedShipmentId || !selectedStatus) {
      toast.error('Please select a shipment and event status');
      return;
    }
    setUpdating(true);
    try {
      await shipmentService.updateShipmentStatus(
        selectedShipmentId,
        selectedStatus as any,
        currentLocation.trim() || undefined
      );
      toast.success(`Checkpoint recorded (${selectedStatus.replace('_', ' ')}) and synced live!`);
      window.dispatchEvent(new Event('agrotrace-refresh'));
      await loadData(true);
      setSelectedShipmentId('');
      setSelectedStatus('');
      setCurrentLocation('');
    } catch (error: any) {
      console.error(error);
      toast.error(error?.response?.data?.message || 'Failed to record checkpoint');
    } finally {
      setUpdating(false);
    }
  };

  const activeCount = shipments.filter(s => ['PICKED_UP', 'IN_TRANSIT'].includes(s.status)).length;
  const deliveredCount = shipments.filter(s => s.status === 'DELIVERED').length;
  const pendingCount = shipments.filter(s => s.status === 'ASSIGNED').length;

  const dockItems: DockItem[] = [
    { id: 'overview', icon: BarChart3, label: 'Overview', active: true, gradient: 'linear-gradient(135deg,#3b82f6,#1d4ed8)', onClick: () => window.location.href='/distributor/dashboard' },
    { id: 'shipment', icon: Package, label: 'Available Pickups', badge: availableShipments.length || undefined, gradient: 'linear-gradient(135deg,#22c55e,#15803d)', onClick: handleOpenClaimModal },
    { id: 'track', icon: MapPin, label: 'Track Shipments', gradient: 'linear-gradient(135deg,#f59e0b,#d97706)', onClick: () => window.location.href='/supply-chain' },
    { id: 'transit', icon: Truck, label: 'In Transit', gradient: 'linear-gradient(135deg,#10b981,#047857)', onClick: () => window.location.href='/supply-chain' },
    { id: 'history', icon: Clock, label: 'History', gradient: 'linear-gradient(135deg,#8b5cf6,#6d28d9)', onClick: () => window.location.href='/supply-chain' },
    { id: 'blockchain', icon: Shield, label: 'Blockchain Ledger', gradient: 'linear-gradient(135deg,#6366f1,#4338ca)', onClick: () => window.location.href='/blockchain' },
    { id: 'delivery', icon: CheckCircle, label: 'Delivery Log', gradient: 'linear-gradient(135deg,#06b6d4,#0e7490)', onClick: () => window.location.href='/supply-chain' },
    { id: 'market', icon: Store, label: t('nav.marketplace'), gradient: 'linear-gradient(135deg,#ec4899,#be185d)', onClick: () => window.location.href='/marketplace' },
    { id: 'logout', icon: LogOut, label: t('nav.logout'), gradient: 'linear-gradient(135deg,#ef4444,#b91c1c)', onClick: () => { localStorage.removeItem('token'); localStorage.removeItem('user'); sessionStorage.clear(); window.location.href='/login'; } },
  ];

  return (
    <div className="min-h-screen bg-background">
      <div className="p-4 sm:p-8 pb-28 max-w-7xl mx-auto">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div>
            <h2 className="text-3xl font-bold text-accent mb-1">
              {t('howItWorks.step2')} — {t('nav.dashboard')} 🚚
            </h2>
            <p className="text-gray-600 text-sm">See exact farm pickups, consumer destinations, and push live tracking updates</p>
            <p className="text-xs text-emerald-700 flex items-center gap-1.5 mt-1 font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Auto-syncing every 12s with Farmer & Consumer orders
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => loadData(true)}
              className="px-3.5 py-2 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-semibold flex items-center gap-1.5 shadow-sm"
            >
              <RefreshCw className="w-4 h-4" /> Refresh
            </button>
            <button
              onClick={handleOpenClaimModal}
              className="bg-primary hover:bg-primary-dark text-white px-4 py-2 rounded-xl text-sm font-bold transition-colors flex items-center gap-2 shadow"
            >
              <Package className="w-4 h-4" />
              Find Farm Pickups
              {availableShipments.length > 0 && (
                <span className="bg-white text-primary px-2 py-0.5 rounded-full text-xs font-black">
                  {availableShipments.length}
                </span>
              )}
            </button>
          </div>
        </motion.div>

        {/* Live Alert Banner for Available Pickups */}
        {availableShipments.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-6 bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-amber-100 text-amber-700 rounded-xl">
                <Package className="w-5 h-5" />
              </div>
              <div>
                <p className="font-bold text-amber-900">
                  {availableShipments.length} Packed Order{availableShipments.length > 1 ? 's' : ''} Waiting for Farm Pickup!
                </p>
                <p className="text-xs text-amber-700">
                  Farmers have packed fresh produce and notified distributors to claim & deliver.
                </p>
              </div>
            </div>
            <button
              onClick={handleOpenClaimModal}
              className="bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap"
            >
              View & Claim Pickups
            </button>
          </motion.div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6 mb-8">
          {[
            { title: 'Active Transit', value: activeCount.toString(), icon: Truck, color: 'bg-primary' },
            { title: 'Delivered', value: deliveredCount.toString(), icon: CheckCircle, color: 'bg-accent' },
            { title: 'Awaiting Pickup', value: pendingCount.toString(), icon: Clock, color: 'bg-primary-dark' },
            { title: 'Open Farm Pickups', value: availableShipments.length.toString(), icon: MapPin, color: 'bg-amber-500' }
          ].map((stat, index) => (
            <motion.div
              key={index}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.08 }}
            >
              <Card gradient className="hover:shadow-xl transition-shadow">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-gray-600 text-xs sm:text-sm font-medium">{stat.title}</h3>
                    <p className="text-2xl sm:text-3xl font-bold text-gray-900 mt-2">{stat.value}</p>
                  </div>
                  <div className={`${stat.color} p-2.5 sm:p-3 rounded-lg`}>
                    <stat.icon className="text-white h-5 w-5 sm:h-6 sm:w-6" />
                  </div>
                </div>
              </Card>
            </motion.div>
          ))}
        </div>

        {/* My Assigned Shipments */}
        <Card
          title="My Assigned Shipments"
          icon={<Truck className="h-6 w-6" />}
          action={
            <button
              onClick={handleOpenClaimModal}
              className="bg-primary hover:bg-primary-dark text-white px-4 py-2 rounded-lg text-sm transition-colors font-semibold"
            >
              + Claim Pickup ({availableShipments.length})
            </button>
          }
        >
          {loading ? (
            <div className="py-8 text-center text-gray-500">Loading shipments...</div>
          ) : shipments.length === 0 ? (
            <div className="py-10 text-center text-gray-500">
              <Truck className="w-10 h-10 mx-auto text-gray-300 mb-2" />
              <p className="font-semibold">No shipments assigned to you yet.</p>
              <p className="text-xs mt-1">Click <strong>Find Farm Pickups</strong> above to claim a packed order from a farmer.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {shipments.map((shipment) => {
                const pickup = shipment.pickup || {
                  farmName: shipment.order.items[0]?.farmName || 'Origin Farm',
                  address: shipment.order.items[0]?.farmAddress || 'Origin Farm',
                  farmerName: 'Farmer',
                };
                const dropoff = shipment.dropoff || {
                  consumerName: shipment.order.consumerName,
                  address: shipment.order.shippingAddress,
                  consumerPhone: shipment.order.consumerPhone,
                };
                const isExpanded = expandedId === shipment.id;

                return (
                  <motion.div
                    key={shipment.id}
                    initial={{ opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="border border-gray-200 rounded-2xl p-4 sm:p-5 hover:shadow-md transition-shadow bg-gray-50/40"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="flex-1 space-y-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <Package className="h-5 w-5 text-primary" />
                          <h3 className="font-bold text-gray-900 text-base">
                            Order #{shipment.order.id.slice(-6).toUpperCase()}
                          </h3>
                          <span className={`px-3 py-0.5 rounded-full text-xs font-bold ${
                            ['PICKED_UP', 'IN_TRANSIT'].includes(shipment.status)
                              ? 'bg-blue-100 text-blue-700'
                              : shipment.status === 'DELIVERED'
                              ? 'bg-green-100 text-green-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {shipment.status.replace('_', ' ')}
                          </span>
                          <span className="text-xs font-semibold text-gray-500">
                            Value: ₹{Number(shipment.order.totalPrice || 0).toFixed(2)}
                          </span>
                          {shipment.currentLocation && (
                            <span className="text-xs text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full flex items-center gap-1 font-medium">
                              <Navigation className="w-3 h-3" /> {shipment.currentLocation}
                            </span>
                          )}
                        </div>

                        {/* Clear Pickup Source → Delivery Destination */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                          <div className="bg-white border border-amber-100 rounded-xl p-3">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1 mb-1">
                              <MapPin className="w-3.5 h-3.5" /> Pick Up From (Farmer)
                            </p>
                            <p className="font-bold text-gray-900">{pickup.farmName}</p>
                            <p className="text-xs text-gray-600">{pickup.address}</p>
                            <p className="text-xs text-gray-500 mt-1 flex items-center gap-1">
                              <UserCheck className="w-3 h-3" /> {pickup.farmerName}
                            </p>
                            {pickup.farmerPhone && (
                              <p className="text-xs text-emerald-700 font-medium flex items-center gap-1 mt-0.5">
                                <Phone className="w-3 h-3" /> {pickup.farmerPhone}
                              </p>
                            )}
                          </div>

                          <div className="bg-white border border-blue-100 rounded-xl p-3">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700 flex items-center gap-1 mb-1">
                              <Truck className="w-3.5 h-3.5" /> Deliver To (Consumer)
                            </p>
                            <p className="font-bold text-gray-900">{dropoff.consumerName}</p>
                            <p className="text-xs text-gray-600">{dropoff.address}</p>
                            {dropoff.consumerPhone && (
                              <p className="text-xs text-blue-700 font-medium flex items-center gap-1 mt-1">
                                <Phone className="w-3 h-3" /> {dropoff.consumerPhone}
                              </p>
                            )}
                            <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1">
                              <Clock className="w-3 h-3" /> ETA: {shipment.estimatedDelivery ? new Date(shipment.estimatedDelivery).toLocaleDateString() : 'TBD'}
                            </p>
                          </div>
                        </div>

                        {/* Cargo items */}
                        <div className="flex flex-wrap gap-2">
                          {shipment.order.items.map((item, i) => (
                            <div key={i} className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-2.5 py-1.5">
                              <img
                                src={getProductImageUrl({ name: item.name, cropType: item.cropType, imageUrl: item.imageUrl })}
                                alt={item.name}
                                className="w-8 h-8 rounded-lg object-cover bg-gray-100"
                              />
                              <span className="text-xs font-semibold text-gray-800">
                                {item.quantity}kg {item.name}
                              </span>
                            </div>
                          ))}
                        </div>

                        {isExpanded && (
                          <div className="bg-white border border-gray-200 rounded-xl p-3 text-xs text-gray-600 space-y-1">
                            <p><strong>Shipment ID:</strong> <span className="font-mono">{shipment.id}</span></p>
                            <p><strong>Order ID:</strong> <span className="font-mono">{shipment.order.id}</span></p>
                            <p><strong>Current Location:</strong> {shipment.currentLocation || pickup.address}</p>
                            {shipment.actualDelivery && (
                              <p className="text-green-700 font-semibold">
                                Delivered At: {new Date(shipment.actualDelivery).toLocaleString()}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Real Step-by-Step Workflow Buttons */}
                      <div className="flex flex-col space-y-2 min-w-[175px]">
                        {shipment.status === 'ASSIGNED' && (
                          <button
                            onClick={() => handleUpdateStatus(shipment, 'PICKED_UP')}
                            className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-colors flex items-center space-x-1.5 justify-center shadow"
                          >
                            <Truck className="h-4 w-4" />
                            <span>Confirm Pickup</span>
                          </button>
                        )}
                        {shipment.status === 'PICKED_UP' && (
                          <button
                            onClick={() => handleUpdateStatus(shipment, 'IN_TRANSIT')}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-colors flex items-center space-x-1.5 justify-center shadow"
                          >
                            <Navigation className="h-4 w-4" />
                            <span>Mark In Transit</span>
                          </button>
                        )}
                        {shipment.status === 'IN_TRANSIT' && (
                          <button
                            onClick={() => handleUpdateStatus(shipment, 'DELIVERED')}
                            className="bg-green-600 hover:bg-green-700 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-colors flex items-center space-x-1.5 justify-center shadow"
                          >
                            <CheckCircle className="h-4 w-4" />
                            <span>Mark Delivered</span>
                          </button>
                        )}
                        {shipment.status === 'DELIVERED' && (
                          <div className="bg-green-50 border border-green-200 text-green-800 px-3 py-2 rounded-xl text-xs font-bold text-center">
                            ✓ Delivered
                          </div>
                        )}
                        <button
                          onClick={() => setExpandedId(isExpanded ? null : shipment.id)}
                          className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-2 rounded-xl text-xs font-semibold transition-colors"
                        >
                          {isExpanded ? 'Hide Details' : 'View Details'}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Supply Chain Timeline */}
        <div className="mt-8">
          <Card title="My Blockchain Transactions" icon={<Shield className="h-6 w-6 text-indigo-600" />}>
            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <p className="text-xs text-gray-500">
                Every shipment claim, pickup, transit update, and delivery you record is sealed in an immutable SHA-256 hash chain.
              </p>
              <a
                href="/blockchain"
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Shield className="w-3.5 h-3.5" /> Open Full Blockchain Ledger
              </a>
            </div>
            {loading ? (
              <div className="py-4 text-center text-gray-500">Loading blockchain transactions...</div>
            ) : events.length === 0 ? (
              <div className="py-4 text-center text-gray-500">No blockchain transactions recorded yet.</div>
            ) : (
              <Timeline events={events.map((evt, i) => ({
                icon: evt.eventType === 'DELIVERED' || evt.eventType === 'RECEIVED' ? <CheckCircle className="h-8 w-8" /> :
                      evt.eventType === 'SHIPPED' ? <Truck className="h-8 w-8" /> : <Package className="h-8 w-8" />,
                title: `${evt.blockNumber ? `Block #${evt.blockNumber} · ` : ''}${(evt.action || evt.eventType).replace(/_/g, ' ')}`,
                description: `${evt.productName || evt.product?.name || 'Produce'} at ${evt.location || 'Unknown Location'}${evt.recordId ? ` • ${evt.recordId}` : ''}${evt.evidenceHash ? ` • Hash ${evt.evidenceHash.slice(0, 12)}...` : ''}`,
                date: new Date(evt.timestamp).toLocaleString(),
                status: i === 0 ? 'current' : 'completed'
              }))} />
            )}
          </Card>
        </div>

        {/* Manual Checkpoint Update Form */}
        <div className="mt-8">
          <Card
            title="Update Delivery Checkpoint"
            icon={<Navigation className="h-6 w-6" />}
            gradient
          >
            <div className="bg-white p-4 rounded-xl border border-primary/20">
              <div className="flex items-start space-x-3">
                <AlertCircle className="h-6 w-6 text-primary mt-1 flex-shrink-0" />
                <div className="flex-1">
                  <h4 className="font-semibold text-gray-900 mb-1">
                    Push Live Location & Status Update
                  </h4>
                  <p className="text-sm text-gray-600 mb-4">
                    Updates immediately sync to the consumer's live tracking timeline, the farmer's order panel, and the immutable audit ledger.
                  </p>

                  <div className="flex flex-col md:flex-row gap-3">
                    <select
                      value={selectedShipmentId}
                      onChange={(e) => setSelectedShipmentId(e.target.value)}
                      className="flex-1 border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-primary"
                    >
                      <option value="">Select Shipment</option>
                      {shipments.filter(s => s.status !== 'DELIVERED').map(s => (
                        <option key={s.id} value={s.id}>
                          Order #{s.order.id.slice(-6).toUpperCase()} ({s.status.replace('_', ' ')})
                        </option>
                      ))}
                    </select>

                    <select
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                      className="flex-1 border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-primary"
                    >
                      <option value="">Select Next Step</option>
                      <option value="PICKED_UP">Pickup Confirmed (from Farm)</option>
                      <option value="IN_TRANSIT">In Transit</option>
                      <option value="DELIVERED">Delivered (to Consumer)</option>
                    </select>

                    <input
                      type="text"
                      placeholder="Current City / Hub"
                      value={currentLocation}
                      onChange={(e) => setCurrentLocation(e.target.value)}
                      className="flex-1 border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-primary"
                    />

                    <button
                      onClick={handleRecordEvent}
                      disabled={updating}
                      className="bg-primary hover:bg-primary-dark text-white px-6 py-2 rounded-lg transition-colors font-semibold disabled:opacity-50 whitespace-nowrap"
                    >
                      {updating ? 'Updating...' : 'Record Checkpoint'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Claim Shipment Modal */}
      <AnimatePresence>
        {showClaimModal && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl p-6 w-full max-w-3xl max-h-[85vh] overflow-y-auto shadow-2xl"
            >
              <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                    <Package className="h-6 w-6 text-primary" /> Available Farm Pickups
                  </h3>
                  <p className="text-xs text-gray-500 mt-1">Claim an order packed by a farmer to view full contact details & begin delivery.</p>
                </div>
                <button onClick={() => setShowClaimModal(false)} className="text-gray-500 hover:text-gray-800 text-xl font-bold">✕</button>
              </div>

              {availableShipments.length === 0 ? (
                <div className="text-center py-10 text-gray-500">
                  <Truck className="h-12 w-12 mx-auto text-gray-300 mb-3" />
                  <p className="font-semibold">No packed orders waiting for pickup right now.</p>
                  <p className="text-xs mt-1">When a farmer clicks "Pack & Notify Distributor", it will appear here automatically.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {availableShipments.map((s, idx) => (
                    <div key={s.id} className="border border-gray-200 rounded-2xl p-4 flex flex-col md:flex-row justify-between md:items-center gap-4 hover:border-primary/50 transition-colors bg-gray-50/50">
                      <div className="flex-1 space-y-2.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${idx === 0 ? 'bg-amber-500 text-white' : 'bg-gray-200 text-gray-700'}`}>
                            {idx === 0 ? '#1 FIFO · Claim First' : `Queue #${idx + 1}`}
                          </span>
                          <p className="font-bold text-gray-900">Order #{s.order.id.slice(-6).toUpperCase()}</p>
                          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                            ₹{Number(s.order.totalPrice || 0).toFixed(2)}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <div className="bg-white rounded-xl p-2.5 border border-amber-100">
                            <p className="font-bold text-amber-700 uppercase text-[10px]">Pick Up From</p>
                            <p className="font-bold text-gray-900">{s.pickup?.farmName || 'Origin Farm'}</p>
                            <p className="text-gray-600">{s.pickup?.address || (s as any).pickupLocation}</p>
                            {s.pickup?.farmerName && <p className="text-gray-500 mt-0.5">Farmer: {s.pickup.farmerName}</p>}
                            {s.pickup?.farmerPhone && <p className="text-emerald-700 font-medium">📞 {s.pickup.farmerPhone}</p>}
                          </div>
                          <div className="bg-white rounded-xl p-2.5 border border-blue-100">
                            <p className="font-bold text-blue-700 uppercase text-[10px]">Deliver To</p>
                            <p className="font-bold text-gray-900">{s.dropoff?.consumerName || s.order.consumerName || 'Consumer'}</p>
                            <p className="text-gray-600">{s.dropoff?.address || (s as any).deliveryLocation}</p>
                            {s.dropoff?.consumerPhone && <p className="text-blue-700 font-medium">📞 {s.dropoff.consumerPhone}</p>}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {s.order.items.map((item, i) => (
                            <div key={i} className="flex items-center gap-1.5 text-xs bg-white border border-gray-200 text-gray-700 px-2.5 py-1 rounded-full">
                              <img
                                src={getProductImageUrl({ name: item.name, cropType: item.cropType, imageUrl: item.imageUrl })}
                                alt={item.name}
                                className="w-5 h-5 rounded-full object-cover"
                              />
                              <span>{item.quantity}kg {item.name}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <button
                        onClick={() => handleClaimShipment(s.id)}
                        disabled={claiming}
                        className="bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-xl font-bold text-sm whitespace-nowrap transition-colors shadow"
                      >
                        {claiming ? 'Claiming...' : 'Claim Pickup'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <MacDock items={dockItems} />
    </div>
  );
}
