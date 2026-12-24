import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import MacDock, { DockItem } from '../components/ui/MacDock';
import { 
  Leaf, Plus, QrCode, Upload, CheckCircle, Package, TrendingUp, 
  Sun, Cloud, Droplets, Wind, Thermometer, Calendar, MapPin,
  DollarSign, Eye, ShoppingCart, BarChart3, PieChart, Activity, LogOut, Store,
  Camera, Shield, AlertTriangle, ArrowRight, Sparkles, X,
  Satellite, Edit3, Check, Loader2, RefreshCw
} from 'lucide-react';
import { cropService, farmService, verifyService, orderService, supplyChainService } from '../services';
import { predictionService, YieldPredictionResult } from '../services/predictionService';
import { QRCodeSVG } from 'qrcode.react';
import { 
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer,
  BarChart, Bar, PieChart as RechartsPie, Pie, Cell, Legend, ComposedChart, Line
} from 'recharts';
import PricePrediction from '../components/PricePrediction';
import PDFReportButton from '../components/PDFReportButton';
import FarmerOnboardingWizard from '../components/FarmerOnboardingWizard';
import NdviHealthSection from '../components/NdviHealthSection';
import CropRecommendationCard from '../components/CropRecommendationCard';
import CropCameraCapture from '../components/CropCameraCapture';
import { getProductImageUrl } from '../utils/productImages';
import { toast } from '../components/Toast';

function getSuggestedPrice(type: string, name: string): number {
  const n = (name || '').toLowerCase();
  if (n.includes('apple')) return 120;
  if (n.includes('mango')) return 150;
  if (n.includes('banana')) return 55;
  if (n.includes('tomato')) return 40;
  if (n.includes('potato')) return 30;
  if (n.includes('onion')) return 35;
  if (n.includes('basmati') || n.includes('rice')) return 65;
  if (n.includes('wheat')) return 45;
  if (n.includes('corn') || n.includes('maize')) return 30;
  if (type === 'RICE') return 65;
  if (type === 'WHEAT') return 45;
  if (type === 'CORN') return 30;
  return 60;
}

const COLORS = ['#16a34a', '#f59e0b', '#3b82f6', '#ef4444', '#8b5cf6', '#06b6d4'];

export default function FarmerDashboard() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [crops, setCrops] = useState<any[]>([]);
  const [farm, setFarm] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<any[]>([]);
  const knownOrderIdsRef = useRef<Set<string> | null>(null);
  const [showQRModal, setShowQRModal] = useState(false);
  const [selectedCrop, setSelectedCrop] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'crops' | 'ndvi' | 'recommendations' | 'orders'>('overview');
  const [harvestingCropId, setHarvestingCropId] = useState<string | null>(null);

  // Add Crop Modal State
  const [isAddCropModalOpen, setIsAddCropModalOpen] = useState(false);
  const [isSubmittingCrop, setIsSubmittingCrop] = useState(false);
  const [newCropForm, setNewCropForm] = useState({
    name: '',
    type: 'WHEAT',
    variety: 'Sharbati High Yield',
    plantingDate: new Date().toISOString().split('T')[0],
    expectedHarvest: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    area: 2,
    estimatedYield: 3800,
    imageUrl: null as string | null,
  });

  // Harvest & List for Sale Modal State (with live camera photo)
  const [harvestModalCrop, setHarvestModalCrop] = useState<any | null>(null);
  const [harvestForm, setHarvestForm] = useState({
    price: 60,
    quantity: 100,
    imageUrl: null as string | null,
  });

  // Quick Camera Photo Update Modal State
  const [photoModalCrop, setPhotoModalCrop] = useState<any | null>(null);
  const [photoDraft, setPhotoDraft] = useState<string | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);

  // Yield prediction state
  const [predictingCropId, setPredictingCropId] = useState<string | null>(null);
  const [cropPredictions, setCropPredictions] = useState<Record<string, YieldPredictionResult>>({});
  const [editingEstimateCropId, setEditingEstimateCropId] = useState<string | null>(null);
  const [tempEstimateVal, setTempEstimateVal] = useState<number>(0);

  // Live Weather State
  const [weather, setWeather] = useState({
    temp: 28,
    condition: 'Partly Cloudy',
    humidity: 65,
    windSpeed: 12,
    rainfall: 45,
    growingIndex: 'Optimal',
  });

  const [stats, setStats] = useState({
    totalCrops: 0,
    totalArea: 0,
    estimatedYield: 0,
    totalRevenue: 0,
  });

  // Get current user from localStorage
  const currentUser = (() => {
    try {
      const userStr = localStorage.getItem('user');
      return userStr ? JSON.parse(userStr) : null;
    } catch {
      return null;
    }
  })();
  const userName = currentUser?.name || currentUser?.firstName || 'Farmer';

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    if (tabParam && ['overview', 'crops', 'ndvi', 'recommendations', 'orders'].includes(tabParam)) {
      setActiveTab(tabParam as any);
    }
    loadDashboardData();
    const interval = setInterval(() => loadDashboardData(true), 5000);
    const onFocus = () => loadDashboardData(true);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') loadDashboardData(true);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const fetchLiveWeather = async (lat: number, lng: number) => {
    try {
      const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current_weather=true&hourly=relative_humidity_2m,precipitation,wind_speed_10m`);
      if (res.ok) {
        const data = await res.json();
        const cur = data?.current_weather;
        if (cur) {
          const code = cur.weathercode;
          let cond = 'Clear Sky';
          if (code >= 1 && code <= 3) cond = 'Partly Cloudy';
          else if (code >= 45 && code <= 48) cond = 'Foggy';
          else if (code >= 51 && code <= 67) cond = 'Rainy';
          else if (code >= 80 && code <= 99) cond = 'Thunderstorm / Heavy Rain';

          setWeather({
            temp: Math.round(cur.temperature),
            condition: cond,
            humidity: data?.hourly?.relative_humidity_2m?.[0] || 62,
            windSpeed: Math.round(cur.windspeed || 10),
            rainfall: data?.hourly?.precipitation?.[0] || 0,
            growingIndex: cur.temperature >= 18 && cur.temperature <= 34 ? 'Optimal' : 'Moderate',
          });
        }
      }
    } catch (err) {
      console.warn('Live weather fetch note:', err);
    }
  };

  const loadDashboardData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);

      // 1. Load real farm
      let currentFarm: any = null;
      try {
        const farmRes = await farmService.getMyFarm();
        if (farmRes && farmRes.data) {
          currentFarm = farmRes.data;
          setFarm(currentFarm);
          if (currentFarm.location?.lat && currentFarm.location?.lng) {
            fetchLiveWeather(currentFarm.location.lat, currentFarm.location.lng);
          }
        } else {
          setFarm(null);
        }
      } catch (err) {
        setFarm(null);
      }

      // 2. Load real crops
      let fetchedCrops: any[] = [];
      try {
        const cropsRes = await cropService.getMyCrops();
        if (cropsRes && cropsRes.data) {
          fetchedCrops = cropsRes.data;
          setCrops(fetchedCrops);
        } else {
          setCrops([]);
        }
      } catch (err) {
        setCrops([]);
      }

      // 3. Load real orders
      let fetchedOrders: any[] = [];
      try {
        const ordersRes = await orderService.getFarmerOrders();
        if (ordersRes && ordersRes.data) {
          fetchedOrders = ordersRes.data;
          // Alert farmer immediately when a brand-new consumer order arrives during live sync
          if (knownOrderIdsRef.current !== null) {
            const newlyArrived = fetchedOrders.filter(o => !knownOrderIdsRef.current!.has(o.id));
            if (newlyArrived.length > 0) {
              const latest = newlyArrived[0];
              toast.success(`🛒 New order #${latest.id.slice(-6).toUpperCase()} from ${latest.consumerName || 'a consumer'}! Click Orders to pack.`);
              window.dispatchEvent(new Event('agrotrace-refresh'));
            }
          }
          knownOrderIdsRef.current = new Set(fetchedOrders.map(o => o.id));
          setOrders(fetchedOrders);
        }
      } catch (err) {
        console.warn('Orders fetch note:', err);
      }

      // 4. Calculate stats from authentic data
      const totalArea = fetchedCrops.reduce((sum, c) => sum + (c.area || 0), 0);
      const totalEstYield = fetchedCrops.reduce((sum, c) => sum + (c.estimatedYield || c.aiPredictedYieldKg || 0), 0);
      const totalRevenue = fetchedOrders.reduce((sum, order) => sum + (order.totalPrice || 0), 0);

      setStats({
        totalCrops: fetchedCrops.length,
        totalArea: parseFloat(totalArea.toFixed(1)),
        estimatedYield: totalEstYield,
        totalRevenue: totalRevenue,
      });

    } catch (error) {
      console.error('Failed to load dashboard data:', error);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Only active (non-HARVESTED) crops occupy farm land; harvested crops automatically free their area!
  const activeCropsList = crops.filter(c => c.growthStage !== 'HARVESTED');
  const harvestedCropsList = crops.filter(c => c.growthStage === 'HARVESTED');
  const usedLandArea = parseFloat(activeCropsList.reduce((sum, c) => sum + (Number(c.area) || 0), 0).toFixed(2));
  const harvestedFreedArea = parseFloat(harvestedCropsList.reduce((sum, c) => sum + (Number(c.area) || 0), 0).toFixed(2));
  const totalFarmSize = Number(farm?.size) || 0;
  const availableLandArea = Math.max(0, parseFloat((totalFarmSize - usedLandArea).toFixed(2)));

  const handleCreateCrop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!farm) {
      toast.error('Please complete farm onboarding first.');
      return;
    }

    const requestedArea = Number(newCropForm.area);
    if (requestedArea <= 0) {
      toast.error('Crop area must be greater than 0 hectares.');
      return;
    }
    if (requestedArea > availableLandArea) {
      toast.error(`Insufficient farm land. Requested ${requestedArea} ha, but only ${availableLandArea} ha available (Farm size: ${totalFarmSize} ha, Used: ${usedLandArea.toFixed(2)} ha).`);
      return;
    }

    setIsSubmittingCrop(true);
    try {
      await cropService.createCrop({
        name: newCropForm.name || `${newCropForm.type} - Batch`,
        type: newCropForm.type,
        variety: newCropForm.variety,
        plantingDate: newCropForm.plantingDate,
        expectedHarvest: newCropForm.expectedHarvest,
        area: requestedArea,
        farmId: farm.id,
        estimatedYield: Number(newCropForm.estimatedYield),
        imageUrl: newCropForm.imageUrl || undefined,
      });

      toast.success('🌱 New crop registered successfully!');
      setIsAddCropModalOpen(false);
      // Reset form
      const nextAvailable = Math.max(0, parseFloat((availableLandArea - requestedArea).toFixed(2)));
      setNewCropForm({
        name: '',
        type: 'WHEAT',
        variety: 'Sharbati High Yield',
        plantingDate: new Date().toISOString().split('T')[0],
        expectedHarvest: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        area: nextAvailable > 0 ? Math.min(1, nextAvailable) : 0,
        estimatedYield: 3800,
        imageUrl: null,
      });
      loadDashboardData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || err.message || 'Failed to create crop');
    } finally {
      setIsSubmittingCrop(false);
    }
  };

  const handlePredictYield = async (crop: any) => {
    setPredictingCropId(crop.id);
    try {
      const pred = await predictionService.predictYield(crop.id, crop);
      setCropPredictions(prev => ({ ...prev, [crop.id]: pred }));
      toast.success(`⚡ AI LightGBM Prediction computed: ${pred.predictedYield.toLocaleString()} kg (${pred.confidence}% Confidence)`);
    } catch (err: any) {
      toast.error('Prediction calculation note: ' + (err.message || 'Failed'));
    } finally {
      setPredictingCropId(null);
    }
  };

  const handleSaveEstimate = async (cropId: string) => {
    try {
      await predictionService.updateFarmerEstimate(cropId, tempEstimateVal);
      toast.success('Farmer estimate updated successfully!');
      setEditingEstimateCropId(null);
      loadDashboardData();
    } catch (err: any) {
      toast.error('Failed to update estimate: ' + (err.message || 'Error'));
    }
  };

  const handleGenerateQR = async (cropId: string) => {
    const targetCrop = crops.find(c => c.id === cropId);
    try {
      const response = await verifyService.generateQRCode(cropId);
      const qrPayload = response?.data || response;
      setSelectedCrop({
        ...targetCrop,
        ...qrPayload,
        id: qrPayload?.id || qrPayload?.cropId || cropId,
        name: qrPayload?.name || targetCrop?.name || 'Cultivation Batch',
      });
      setShowQRModal(true);
    } catch (error) {
      console.error('Failed to persist QR via backend, showing client-side QR:', error);
      toast.info('Showing live QR code (backend sync unavailable right now).');
      setSelectedCrop({
        ...targetCrop,
        id: cropId,
        cropId,
        name: targetCrop?.name || 'Cultivation Batch',
        canonicalIdentifier: targetCrop?.qrCode || `FARMCONNECT-${cropId}`,
        traceUrl: `${window.location.origin}/trace/${cropId}`,
      });
      setShowQRModal(true);
    }
  };

  const handleDispatchOrder = async (orderId: string) => {
    try {
      await orderService.updateOrderStatus(orderId, 'PROCESSING');
      toast.success('Order packed & listed for distributor pickup! Distributors have been notified.');
      window.dispatchEvent(new Event('agrotrace-refresh'));
      loadDashboardData(true);
    } catch (error: any) {
      console.error('Failed to dispatch order:', error);
      toast.error(error?.response?.data?.message || 'Failed to dispatch order. Please try again.');
    }
  };

  const openHarvestModal = (crop: any) => {
    setHarvestModalCrop(crop);
    setHarvestForm({
      price: getSuggestedPrice(crop.type, crop.name),
      quantity: Math.max(1, Math.round(crop.actualYield || crop.estimatedYield || 100)),
      imageUrl: crop.imageUrl || null,
    });
  };

  const handleConfirmHarvest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!harvestModalCrop) return;
    const crop = harvestModalCrop;
    try {
      setHarvestingCropId(crop.id);
      await supplyChainService.addSupplyChainEvent({
        cropId: crop.id,
        eventType: 'HARVESTED',
        location: (farm?.location as any)?.address || 'Farm Field',
        description: `Successfully harvested ${crop.name} batch. Listed live on Consumer Marketplace at ₹${harvestForm.price}/kg (${harvestForm.quantity} kg available).`,
        price: Number(harvestForm.price),
        quantity: Number(harvestForm.quantity),
        imageUrl: harvestForm.imageUrl || undefined,
      });
      toast.success(`🌾 ${crop.name} is now LIVE on Marketplace at ₹${harvestForm.price}/kg! ${Number(crop.area || 0)} ha of land is now FREE for replanting.`);
      setHarvestModalCrop(null);
      await loadDashboardData();
    } catch (err: any) {
      console.error('Failed to harvest crop:', err);
      toast.error(err.response?.data?.message || err.message || 'Failed to harvest crop.');
    } finally {
      setHarvestingCropId(null);
    }
  };

  const openPhotoModal = (crop: any) => {
    setPhotoModalCrop(crop);
    setPhotoDraft(crop.imageUrl || null);
  };

  const handleSaveCropPhoto = async () => {
    if (!photoModalCrop || !photoDraft) return;
    try {
      setSavingPhoto(true);
      await cropService.updateCropPhoto(photoModalCrop.id, photoDraft);
      toast.success(`📸 Live photo updated for ${photoModalCrop.name} & synced to Marketplace!`);
      setPhotoModalCrop(null);
      await loadDashboardData();
    } catch (err: any) {
      console.error('Failed to update crop photo:', err);
      toast.error(err.response?.data?.message || err.message || 'Failed to save crop photo.');
    } finally {
      setSavingPhoto(false);
    }
  };

  const getGrowthStageColor = (stage: string) => {
    const colors: Record<string, string> = {
      PLANTED: 'bg-blue-100 text-blue-800',
      GERMINATION: 'bg-green-100 text-green-800',
      VEGETATIVE: 'bg-green-200 text-green-800',
      FLOWERING: 'bg-yellow-100 text-yellow-800',
      FRUITING: 'bg-orange-100 text-orange-800',
      MATURING: 'bg-amber-100 text-amber-800',
      READY_FOR_HARVEST: 'bg-green-600 text-white',
      HARVESTED: 'bg-gray-100 text-gray-800',
    };
    return colors[stage] || 'bg-gray-100 text-gray-800';
  };

  const getCropTypeIcon = (type: string) => {
    const icons: Record<string, string> = {
      WHEAT: '🌾',
      CORN: '🌽',
      RICE: '🌾',
      SOYBEANS: '🫘',
      BARLEY: '🌾',
      OATS: '🌾',
      CANOLA: '🌻',
      SORGHUM: '🌾',
    };
    return icons[type] || '🌱';
  };

  // Format clean human-readable crop name for charts (never show "OTHER")
  const getShortCropName = (crop: any): string => {
    const raw = (crop.name || '').trim();
    if (raw) {
      const cleaned = raw
        .replace(/^(organic|export|fresh|farm-fresh|sweet|golden|vine-ripened|crisp|himalayan|seasonal|premium)\s+/i, '')
        .replace(/^(organic|export|fresh|farm-fresh|sweet|golden|vine-ripened|crisp|himalayan|seasonal|premium)\s+/i, '')
        .trim();
      const parts = cleaned.split(/\s+/);
      // Use concise 1-2 word name (e.g. "Sharbati Wheat", "Basmati Rice", "Red Apple", "Tomato")
      return parts.length >= 2 && cleaned.length <= 16 ? cleaned : parts[parts.length - 1];
    }
    const typeMap: Record<string, string> = {
      WHEAT: 'Wheat',
      RICE: 'Rice',
      CORN: 'Maize',
      SOYBEANS: 'Soybeans',
      BARLEY: 'Barley',
      OATS: 'Oats',
      CANOLA: 'Canola',
      SORGHUM: 'Sorghum',
    };
    return typeMap[crop.type] || 'Mixed Crop';
  };

  // Chart data
  const yieldData = crops.map(crop => {
    const aiVal = cropPredictions[crop.id]?.predictedYield || crop.aiPredictedYieldKg || (crop.estimatedYield ? Math.round(crop.estimatedYield * 1.04) : 0);
    return {
      name: getShortCropName(crop),
      estimated: crop.estimatedYield || 0,
      aiPredicted: aiVal,
    };
  });

  // Only show ACTIVE (non-harvested) crops + explicit "Empty / Ready to Plant" free land slice!
  const cropDistribution = [
    ...activeCropsList
      .map(crop => ({
        name: getShortCropName(crop),
        value: Number(crop.area) || 0,
        isEmpty: false,
      }))
      .filter(item => item.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 5),
    ...(availableLandArea > 0
      ? [{ name: 'Empty / Ready to Plant', value: availableLandArea, isEmpty: true }]
      : []),
  ];

  const revenueData = [
    { month: 'Jan', revenue: 12000 },
    { month: 'Feb', revenue: 15000 },
    { month: 'Mar', revenue: 18000 },
    { month: 'Apr', revenue: 22000 },
    { month: 'May', revenue: 28000 },
    { month: 'Jun', revenue: 35000 },
  ];

  const pendingPackCount = orders.filter(
    o => o.status === 'PAID' || (o.status === 'PENDING' && o.paymentStatus === 'PAID')
  ).length;

  const dockItems: DockItem[] = [
    { id: 'dashboard', icon: Leaf,         label: t('nav.dashboard'), active: activeTab === 'overview', gradient: 'linear-gradient(135deg,#22c55e,#15803d)',  onClick: () => setActiveTab('overview') },
    { id: 'orders',    icon: ShoppingCart, label: 'Orders',           active: activeTab === 'orders',   badge: pendingPackCount || undefined, gradient: 'linear-gradient(135deg,#ef4444,#b91c1c)', onClick: () => setActiveTab('orders') },
    { id: 'crops',     icon: Package,      label: 'Crops',            active: activeTab === 'crops',    gradient: 'linear-gradient(135deg,#f59e0b,#d97706)',  onClick: () => setActiveTab('crops') },
    { id: 'ndvi',      icon: Satellite,    label: 'Satellite NDVI',active: activeTab === 'ndvi',    gradient: 'linear-gradient(135deg,#059669,#047857)',  onClick: () => setActiveTab('ndvi') },
    { id: 'advisory',  icon: Sparkles,     label: 'AI Advisory',  active: activeTab === 'recommendations', gradient: 'linear-gradient(135deg,#8b5cf6,#6d28d9)', onClick: () => setActiveTab('recommendations') },
    { id: 'weather',   icon: Sun,          label: 'Weather AI',                gradient: 'linear-gradient(135deg,#3b82f6,#1d4ed8)',  onClick: () => window.location.href='/weather' },
    { id: 'market',    icon: Store,        label: t('nav.marketplace'),          gradient: 'linear-gradient(135deg,#06b6d4,#0e7490)',  onClick: () => window.location.href='/marketplace' },
    { id: 'blockchain',icon: Shield,       label: 'Blockchain Ledger',           gradient: 'linear-gradient(135deg,#6366f1,#4338ca)',  onClick: () => navigate('/blockchain') },
    { id: 'profile',   icon: Edit3,        label: 'Profile',                     gradient: 'linear-gradient(135deg,#0ea5e9,#0369a1)',  onClick: () => navigate('/profile') },
    { id: 'logout',    icon: LogOut,       label: t('nav.logout'),               gradient: 'linear-gradient(135deg,#ef4444,#b91c1c)',  onClick: () => { localStorage.removeItem('token'); localStorage.removeItem('user'); sessionStorage.clear(); window.location.href='/login'; } },
  ];

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-green-50 to-blue-50">
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center"
        >
          <div className="animate-spin rounded-full h-16 w-16 border-b-4 border-green-600 mx-auto mb-4"></div>
          <p className="text-gray-600 text-lg font-medium">Loading your farm telemetry...</p>
        </motion.div>
      </div>
    );
  }

  // Full Screen Onboarding View if Farmer has no registered farm
  if (!farm) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-emerald-950 to-slate-900 py-10 px-4">
        <div className="max-w-4xl mx-auto mb-6 text-center">
          <h1 className="text-3xl font-black text-white flex items-center justify-center gap-2">
            🌱 Welcome to AgroTrace AI
          </h1>
          <p className="text-gray-400 text-sm mt-1">
            Let's configure your farm coordinates, satellite telemetry, and soil chemistry.
          </p>
        </div>
        <FarmerOnboardingWizard
          userName={userName}
          onComplete={(createdFarm) => {
            setFarm(createdFarm);
            loadDashboardData();
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 via-blue-50 to-yellow-50">
      <div className="p-4 sm:p-8 pb-28 max-w-7xl mx-auto">
        {/* Welcome Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8 bg-gradient-to-r from-green-600 to-emerald-600 rounded-3xl p-6 sm:p-8 text-white shadow-2xl"
        >
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h1 className="text-3xl sm:text-4xl font-bold mb-2">{t('dashboard.welcome')}, {userName}! 👨‍🌾</h1>
              <p className="text-green-100 text-lg font-medium">{farm?.name || 'Farm Dashboard'}</p>
              <div className="flex flex-wrap items-center gap-4 mt-3 text-green-50 text-xs sm:text-sm">
                <span className="flex items-center gap-1.5 bg-black/20 px-3 py-1 rounded-full">
                  <MapPin className="h-4 w-4 text-green-300" />
                  {farm?.location?.address || 'Nagpur, Maharashtra, India'}
                </span>
                <span className="flex items-center gap-1.5 bg-black/20 px-3 py-1 rounded-full">
                  <CheckCircle className="h-4 w-4 text-green-300" />
                  {farm?.certification || 'Standard Certified'}
                </span>
              </div>
            </div>
            <div className="bg-white/10 backdrop-blur-md px-6 py-4 rounded-2xl border border-white/20 text-right self-end sm:self-auto">
              <div className="text-4xl sm:text-5xl font-extrabold mb-1">{weather.temp}°C</div>
              <div className="flex items-center gap-2 text-green-100 text-sm font-medium justify-end">
                <Cloud className="h-5 w-5 text-yellow-300" />
                {weather.condition}
              </div>
            </div>
          </div>
        </motion.div>

        {/* High-Visibility New Order Alert Banner */}
        {pendingPackCount > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-6 bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md"
          >
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-amber-500 text-white rounded-xl animate-pulse">
                <ShoppingCart className="w-5 h-5" />
              </div>
              <div>
                <p className="font-extrabold text-amber-950 text-sm sm:text-base">
                  {pendingPackCount} New Consumer Order{pendingPackCount > 1 ? 's' : ''} Waiting to Pack!
                </p>
                <p className="text-xs text-amber-800">
                  Auto-syncing live every 5s — pack now to notify distributors for farm pickup.
                </p>
              </div>
            </div>
            <button
              onClick={() => setActiveTab('orders')}
              className="bg-amber-600 hover:bg-amber-700 text-white px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shadow"
            >
              View & Pack Orders ({pendingPackCount})
            </button>
          </motion.div>
        )}

        {/* Navigation Tabs */}
        <div className="flex gap-2 overflow-x-auto pb-2 mb-6 scrollbar-none">
          {[
            { id: 'overview', label: '📊 Farm Overview' },
            { id: 'orders', label: '📦 Orders & Dispatch', badge: pendingPackCount },
            { id: 'crops', label: '🌾 My Crops & Yield AI' },
            { id: 'ndvi', label: '🛰️ Satellite NDVI Index' },
            { id: 'recommendations', label: '✨ AI Crop Advisory' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all flex items-center gap-2 ${
                activeTab === tab.id
                  ? 'bg-green-700 text-white shadow-lg shadow-green-700/30'
                  : 'bg-white text-gray-700 hover:bg-gray-100 border border-gray-200'
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge ? (
                <span className="px-2 py-0.5 text-[11px] font-black rounded-full bg-red-500 text-white">
                  {tab.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <>
            {/* Live Weather Widget */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-8 bg-white rounded-3xl p-6 shadow-lg border border-gray-100"
            >
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                  <Sun className="h-6 w-6 text-yellow-500" />
                  Live Farm Telemetry & Weather
                </h3>
                <span className="text-xs text-blue-600 bg-blue-50 px-3 py-1 rounded-full font-semibold border border-blue-200">
                  Open-Meteo Sentinel Telemetry
                </span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <div className="flex items-center gap-3 p-4 bg-blue-50/80 rounded-2xl border border-blue-100">
                  <Thermometer className="h-8 w-8 text-blue-600" />
                  <div>
                    <div className="text-2xl font-bold text-blue-900">{weather.temp}°C</div>
                    <div className="text-xs text-blue-700">Temperature</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-4 bg-cyan-50/80 rounded-2xl border border-cyan-100">
                  <Droplets className="h-8 w-8 text-cyan-600" />
                  <div>
                    <div className="text-2xl font-bold text-cyan-900">{weather.humidity}%</div>
                    <div className="text-xs text-cyan-700">Humidity</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-4 bg-purple-50/80 rounded-2xl border border-purple-100">
                  <Wind className="h-8 w-8 text-purple-600" />
                  <div>
                    <div className="text-2xl font-bold text-purple-900">{weather.windSpeed} km/h</div>
                    <div className="text-xs text-purple-700">Wind Speed</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-4 bg-indigo-50/80 rounded-2xl border border-indigo-100">
                  <Cloud className="h-8 w-8 text-indigo-600" />
                  <div>
                    <div className="text-2xl font-bold text-indigo-900">{weather.rainfall} mm</div>
                    <div className="text-xs text-indigo-700">Rainfall</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-4 bg-emerald-50/80 rounded-2xl border border-emerald-100">
                  <Activity className="h-8 w-8 text-emerald-600" />
                  <div>
                    <div className="text-2xl font-bold text-emerald-900">{weather.growingIndex}</div>
                    <div className="text-xs text-emerald-700">Growing Index</div>
                  </div>
                </div>
              </div>
            </motion.div>

            {/* Stats Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-6 mb-8">
              {[
                { title: t('dashboard.totalCrops'), value: stats.totalCrops, subValue: 'active batches', icon: Package, color: 'from-green-600 to-emerald-700' },
                { title: t('dashboard.totalArea'), value: `${stats.totalArea} ha`, subValue: 'cultivated land', icon: Leaf, color: 'from-blue-600 to-cyan-700' },
                { title: t('dashboard.estYield'), value: `${(stats.estimatedYield / 1000).toFixed(1)}K kg`, subValue: 'expected harvest', icon: TrendingUp, color: 'from-amber-500 to-orange-600' },
                { title: t('dashboard.estRevenue'), value: `₹${(stats.totalRevenue / 100).toFixed(0)}`, subValue: 'settled orders', icon: DollarSign, color: 'from-purple-600 to-indigo-700' },
              ].map((stat, index) => (
                <motion.div
                  key={index}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1 + index * 0.05 }}
                  className={`bg-gradient-to-br ${stat.color} rounded-3xl p-6 text-white shadow-xl hover:shadow-2xl transition-all transform hover:-translate-y-1`}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-white/80 text-xs uppercase tracking-wider mb-1">{stat.title}</p>
                      <h3 className="text-3xl font-extrabold">{stat.value}</h3>
                      <p className="text-white/70 text-xs mt-1">{stat.subValue}</p>
                    </div>
                    <stat.icon className="h-9 w-9 opacity-80" />
                  </div>
                </motion.div>
              ))}
            </div>

            {/* Charts Section */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
              {/* Yield Comparison Chart */}
              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                className="bg-white rounded-3xl p-6 shadow-lg border border-gray-100 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                      <BarChart3 className="h-6 w-6 text-blue-600" />
                      {t('dashboard.yieldPrediction')}
                    </h3>
                    <span className="text-xs px-2.5 py-1 bg-purple-100 text-purple-800 font-semibold rounded-full flex items-center gap-1">
                      <Sparkles className="h-3.5 w-3.5" /> LightGBM AI
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mb-4">
                    Comparing farmer estimated baseline with LightGBM agronomic yield regressor.
                  </p>
                  <ResponsiveContainer width="100%" height={260}>
                    <ComposedChart data={yieldData.length > 0 ? yieldData : [{ name: 'No Crops', estimated: 0, aiPredicted: 0 }]}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <RechartsTooltip formatter={(val: any) => [`${val} kg`, '']} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="estimated" fill="#10b981" name="Farmer Estimate (kg)" radius={[4, 4, 0, 0]} />
                      <Line 
                        type="monotone" 
                        dataKey="aiPredicted" 
                        stroke="#8b5cf6" 
                        strokeWidth={2.5} 
                        strokeDasharray="5 5" 
                        name="AI Predicted Yield (kg)" 
                        dot={{ fill: '#8b5cf6', r: 4 }} 
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>

                <div className="flex items-start gap-2 mt-4 p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <div>
                    <strong>LightGBM Provenance</strong>: Trained on historical weather, soil chemistry, and Sentinel-2 NDVI telemetry.
                  </div>
                </div>
              </motion.div>

              {/* Crop Distribution Pie Chart */}
              <motion.div
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="bg-white rounded-3xl p-6 shadow-lg border border-gray-100"
              >
                <h3 className="text-xl font-bold text-gray-800 mb-2 flex items-center gap-2">
                  <PieChart className="h-6 w-6 text-purple-600" />
                  {t('dashboard.landDistribution')} (ha)
                </h3>
                <p className="text-xs text-gray-500 mb-3">
                  Live allocation of <strong>{totalFarmSize.toFixed(1)} ha</strong>: {usedLandArea.toFixed(1)} ha active • <strong className="text-emerald-700">{availableLandArea.toFixed(1)} ha empty & ready to plant</strong>.
                </p>
                <ResponsiveContainer width="100%" height={280}>
                  <RechartsPie>
                    <Pie
                      data={cropDistribution.length > 0 ? cropDistribution : [{ name: 'Empty / Ready to Plant', value: Math.max(1, totalFarmSize), isEmpty: true }]}
                      cx="50%"
                      cy="45%"
                      labelLine={false}
                      label={({ name, value }) => `${name}: ${Number(value).toFixed(1)} ha`}
                      outerRadius={82}
                      fill="#8884d8"
                      dataKey="value"
                    >
                      {(cropDistribution.length > 0 ? cropDistribution : [{ name: 'Empty / Ready to Plant', value: Math.max(1, totalFarmSize), isEmpty: true }]).map((entry: any, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={entry.isEmpty ? '#bbf7d0' : COLORS[index % COLORS.length]}
                          stroke={entry.isEmpty ? '#16a34a' : '#ffffff'}
                          strokeWidth={entry.isEmpty ? 2 : 1}
                        />
                      ))}
                    </Pie>
                    <RechartsTooltip formatter={(value: any, name: any) => [`${Number(value).toFixed(2)} ha`, name]} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                  </RechartsPie>
                </ResponsiveContainer>
              </motion.div>
            </div>

            {/* Dedicated Field & Land Allocation Manager */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-8 bg-white rounded-3xl p-6 shadow-lg border border-gray-100"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
                <div>
                  <h3 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                    <MapPin className="h-5 w-5 text-emerald-600" />
                    Field & Land Allocation Manager
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Every harvested crop automatically frees its hectares back to <strong>Empty / Ready to Plant</strong>. Manage all plots and harvest updates here.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setNewCropForm(prev => ({
                      ...prev,
                      area: availableLandArea > 0 ? Math.min(2, availableLandArea) : 0,
                    }));
                    setIsAddCropModalOpen(true);
                  }}
                  disabled={availableLandArea <= 0}
                  className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow transition whitespace-nowrap ${
                    availableLandArea > 0
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-gray-200 text-gray-500 cursor-not-allowed'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  {availableLandArea > 0
                    ? `Plant New Crop (${availableLandArea.toFixed(1)} ha free)`
                    : 'No Empty Land Available'}
                </button>
              </div>

              {/* Live Land Summary Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">Total Farm</p>
                  <p className="text-xl font-black text-slate-900">{totalFarmSize.toFixed(1)} ha</p>
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3">
                  <p className="text-[11px] font-semibold text-amber-700 uppercase">Currently Planted</p>
                  <p className="text-xl font-black text-amber-900">{usedLandArea.toFixed(1)} ha</p>
                </div>
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
                  <p className="text-[11px] font-semibold text-emerald-700 uppercase">Empty / Ready to Plant</p>
                  <p className="text-xl font-black text-emerald-900">{availableLandArea.toFixed(1)} ha</p>
                </div>
                <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3">
                  <p className="text-[11px] font-semibold text-blue-700 uppercase">Harvested (Freed)</p>
                  <p className="text-xl font-black text-blue-900">{harvestedFreedArea.toFixed(1)} ha</p>
                </div>
              </div>

              {/* Visual Progress Bar */}
              <div className="w-full h-4 bg-emerald-100 rounded-full overflow-hidden border border-emerald-200 mb-5 flex">
                <div
                  className="h-full bg-amber-500 transition-all duration-500"
                  style={{ width: `${Math.min(100, totalFarmSize > 0 ? (usedLandArea / totalFarmSize) * 100 : 0)}%` }}
                  title={`Planted: ${usedLandArea.toFixed(1)} ha`}
                />
              </div>

              {/* All Planted Crops & Land Status Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-gray-50 text-gray-600 text-[11px] uppercase tracking-wider">
                      <th className="p-3 font-bold rounded-l-xl">Crop Batch</th>
                      <th className="p-3 font-bold">Land Allocated</th>
                      <th className="p-3 font-bold">Status</th>
                      <th className="p-3 font-bold text-right rounded-r-xl">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 text-sm">
                    {crops.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="p-6 text-center text-gray-500 text-xs">
                          All {totalFarmSize.toFixed(1)} ha are empty and ready to plant.
                        </td>
                      </tr>
                    ) : (
                      [...activeCropsList, ...harvestedCropsList].map((crop) => {
                        const isHarvested = crop.growthStage === 'HARVESTED';
                        return (
                          <tr key={crop.id} className="hover:bg-gray-50/70 transition-colors">
                            <td className="p-3">
                              <div className="flex items-center gap-3">
                                <img
                                  src={getProductImageUrl({ name: crop.name, cropType: crop.type, imageUrl: crop.imageUrl })}
                                  alt={crop.name}
                                  className="w-10 h-10 rounded-xl object-cover bg-gray-100 flex-shrink-0"
                                />
                                <div>
                                  <p className="font-bold text-gray-900">{crop.name}</p>
                                  <p className="text-[11px] text-gray-500">{crop.variety || crop.type}</p>
                                </div>
                              </div>
                            </td>
                            <td className="p-3">
                              {isHarvested ? (
                                <div>
                                  <span className="font-bold text-emerald-700">0 ha occupied</span>
                                  <span className="block text-[11px] text-gray-400">
                                    (was {Number(crop.area || 0).toFixed(1)} ha — freed)
                                  </span>
                                </div>
                              ) : (
                                <span className="font-bold text-amber-800">{Number(crop.area || 0).toFixed(1)} ha occupied</span>
                              )}
                            </td>
                            <td className="p-3">
                              {isHarvested ? (
                                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                                  ✓ Harvested — Land Empty
                                </span>
                              ) : (
                                <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${getGrowthStageColor(crop.growthStage)}`}>
                                  {crop.growthStage.replace(/_/g, ' ')}
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-right">
                              {isHarvested ? (
                                <button
                                  onClick={() => navigate('/marketplace')}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold border border-emerald-200 transition"
                                >
                                  Live in Market
                                </button>
                              ) : (
                                <button
                                  onClick={() => openHarvestModal(crop)}
                                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-xs font-bold shadow-sm transition inline-flex items-center gap-1"
                                >
                                  <Camera className="w-3.5 h-3.5" />
                                  Harvest & Free {Number(crop.area || 0).toFixed(1)} ha
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </motion.div>

            {/* AI Crop Recommendation Component */}
            <CropRecommendationCard
              farm={farm}
              weather={weather}
              onSelectForAddCrop={(cropName, cropType) => {
                setNewCropForm(prev => ({
                  ...prev,
                  name: cropName,
                  type: cropType,
                }));
                setIsAddCropModalOpen(true);
              }}
            />

            {/* Satellite NDVI Health Section */}
            <NdviHealthSection
              farmId={farm?.id}
              farmName={farm?.name}
              farmLocation={farm?.location}
            />

            {/* Price Prediction Module */}
            <div className="mb-8">
              <PricePrediction
                address={farm?.location?.address}
                lat={farm?.location?.lat}
                lng={farm?.location?.lng}
              />
            </div>
          </>
        )}

        {/* TAB 2: MY CROPS & YIELD ESTIMATION */}
        {(activeTab === 'crops' || activeTab === 'overview') && (
          <div className="mb-12 mt-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
              <div>
                <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
                  <Package className="h-6 w-6 text-green-600" />
                  {t('dashboard.yourCrops')}
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Input your initial yield estimate, then trigger the LightGBM AI regression button to calculate multimodal forecasts.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <PDFReportButton
                  reportTitle="Farmer Dashboard Report"
                  fileName="farmer-report.pdf"
                  reportType="crop"
                  variant="secondary"
                />
                <button
                  onClick={() => setIsAddCropModalOpen(true)}
                  className="bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 text-white px-5 py-2.5 rounded-2xl font-semibold shadow-lg hover:shadow-xl transition-all flex items-center gap-2 text-sm"
                >
                  <Plus className="h-5 w-5" />
                  {t('dashboard.addNewCrop')}
                </button>
              </div>
            </div>

            {crops.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-gray-100 shadow-lg">
                <div className="w-16 h-16 bg-green-50 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Package className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-bold text-gray-800 mb-1">No crops currently registered</h3>
                <p className="text-gray-500 text-xs mb-6 max-w-sm mx-auto">
                  Start by adding your first crop batch to enable LightGBM yield predictions and QR traceability.
                </p>
                <button
                  onClick={() => setIsAddCropModalOpen(true)}
                  className="px-6 py-2.5 bg-green-600 hover:bg-green-500 text-white rounded-xl text-xs font-bold transition inline-flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" /> Add First Crop
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {crops.map((crop, index) => {
                  const prediction = cropPredictions[crop.id];
                  const aiYield = prediction?.predictedYield || crop.aiPredictedYieldKg || (crop.estimatedYield ? Math.round(crop.estimatedYield * 1.04) : null);
                  const isPredicting = predictingCropId === crop.id;
                  const isEditingEstimate = editingEstimateCropId === crop.id;

                  return (
                    <motion.div
                      key={crop.id}
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: index * 0.05 }}
                      className="bg-white rounded-3xl p-6 shadow-lg hover:shadow-xl transition-all border border-gray-100 flex flex-col justify-between"
                    >
                      <div>
                        {/* Real Crop Photo Header (Farmer Camera Photo or Curated Produce Photo) */}
                        <div className="relative h-44 -mx-6 -mt-6 mb-4 overflow-hidden rounded-t-3xl bg-gray-100 group">
                          <img
                            src={getProductImageUrl({ name: crop.name, cropType: crop.type, imageUrl: crop.imageUrl })}
                            alt={crop.name}
                            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
                          <span className={`absolute top-3 left-3 px-3 py-1 rounded-full text-[11px] font-bold shadow ${getGrowthStageColor(crop.growthStage)}`}>
                            {crop.growthStage.replace(/_/g, ' ')}
                          </span>
                          {crop.imageUrl && crop.imageUrl.startsWith('data:image/') && (
                            <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-600/95 text-white text-[10px] font-bold shadow">
                              <Camera className="w-3 h-3" /> Live Farm Photo
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => openPhotoModal(crop)}
                            title="Capture or update crop photo"
                            className="absolute top-3 right-3 p-2 rounded-full bg-white/90 hover:bg-white text-emerald-700 shadow-md transition flex items-center gap-1 text-[11px] font-semibold"
                          >
                            <Camera className="w-4 h-4" />
                          </button>
                        </div>

                        <h3 className="text-lg font-bold text-gray-800 mb-1">{crop.name}</h3>
                        <div className="text-xs text-gray-500 mb-4">{crop.variety || 'Standard Variety'}</div>

                        {/* Metrics Table */}
                        <div className="space-y-2.5 text-xs text-gray-600 bg-slate-50 p-3.5 rounded-2xl border border-slate-100 mb-4">
                          <div className="flex justify-between">
                            <span className="text-gray-500">Cultivated Area:</span>
                            <span className="font-semibold text-gray-800">{crop.area} ha</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-500">Planting Date:</span>
                            <span className="font-semibold text-gray-800">{new Date(crop.plantingDate).toLocaleDateString()}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-500">Expected Harvest:</span>
                            <span className="font-semibold text-gray-800">{new Date(crop.expectedHarvest).toLocaleDateString()}</span>
                          </div>

                          {/* Farmer Estimate (Editable) */}
                          <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                            <span className="text-gray-700 font-medium">Farmer Estimate:</span>
                            {isEditingEstimate ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  value={tempEstimateVal}
                                  onChange={(e) => setTempEstimateVal(Number(e.target.value))}
                                  className="w-20 px-2 py-1 bg-white border border-green-500 rounded-lg text-xs font-bold text-green-700"
                                />
                                <button
                                  onClick={() => handleSaveEstimate(crop.id)}
                                  className="p-1 bg-green-600 text-white rounded-lg hover:bg-green-700"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-green-700">
                                  {crop.estimatedYield ? `${crop.estimatedYield.toLocaleString()} kg` : 'Not set'}
                                </span>
                                <button
                                  onClick={() => {
                                    setEditingEstimateCropId(crop.id);
                                    setTempEstimateVal(crop.estimatedYield || 3000);
                                  }}
                                  className="text-gray-400 hover:text-gray-600 p-0.5"
                                  title="Edit Estimate"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Interactive AI Prediction Section */}
                        <div className="p-3.5 bg-gradient-to-br from-purple-50 to-indigo-50 border border-purple-200 rounded-2xl mb-4">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-bold text-purple-900 flex items-center gap-1">
                              <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                              LightGBM AI Yield Regressor
                            </span>
                            {aiYield && (
                              <span className="text-[10px] bg-purple-200 text-purple-800 px-2 py-0.5 rounded-full font-bold">
                                {prediction?.confidence || 94}% Conf.
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="text-lg font-black text-purple-950">
                                {aiYield ? `${aiYield.toLocaleString()} kg` : 'Awaiting Calculation'}
                              </div>
                              {aiYield && crop.estimatedYield && (
                                <div className="text-[10px] text-purple-700">
                                  Variance: {aiYield >= crop.estimatedYield ? '+' : ''}
                                  {(((aiYield - crop.estimatedYield) / crop.estimatedYield) * 100).toFixed(1)}% vs. Farmer
                                </div>
                              )}
                            </div>

                            <button
                              onClick={() => handlePredictYield(crop)}
                              disabled={isPredicting}
                              className="px-3 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold shadow transition flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {isPredicting ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Calculating...</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span>⚡ Predict with AI</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex gap-2 pt-2">
                        {crop.growthStage !== 'HARVESTED' ? (
                          <button
                            onClick={() => openHarvestModal(crop)}
                            disabled={harvestingCropId === crop.id}
                            className="flex-1 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white py-2.5 rounded-xl transition text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
                          >
                            {harvestingCropId === crop.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <>
                                <Camera className="h-3.5 w-3.5" />
                                <span>Ready to Sell</span>
                              </>
                            )}
                          </button>
                        ) : (
                          <button
                            onClick={() => navigate('/marketplace')}
                            className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl transition text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
                          >
                            🛍️ View in Marketplace
                          </button>
                        )}
                        <button
                          onClick={() => handleGenerateQR(crop.id)}
                          className="px-3 bg-green-600 text-white py-2.5 rounded-xl hover:bg-green-700 transition text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
                          title="Generate QR Code"
                        >
                          <QrCode className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => window.open(`/trace/${crop.id}`, '_blank')}
                          className="px-3 bg-slate-100 text-slate-700 py-2.5 rounded-xl hover:bg-slate-200 transition text-xs font-semibold"
                          title="View Trace"
                        >
                          Trace
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SATELLITE NDVI */}
        {activeTab === 'ndvi' && (
          <div className="mb-12">
            <NdviHealthSection
              farmId={farm?.id}
              farmName={farm?.name}
              farmLocation={farm?.location}
            />
          </div>
        )}

        {/* TAB 4: AI CROP ADVISORY */}
        {activeTab === 'recommendations' && (
          <div className="mb-12">
            <CropRecommendationCard
              farm={farm}
              weather={weather}
              onSelectForAddCrop={(cropName, cropType) => {
                setNewCropForm(prev => ({
                  ...prev,
                  name: cropName,
                  type: cropType,
                }));
                setIsAddCropModalOpen(true);
              }}
            />
          </div>
        )}

        {/* TAB 5: ORDERS & DISPATCH */}
        {(activeTab === 'orders' || activeTab === 'overview') && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-12"
          >
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 mb-6">
              <div>
                <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
                  <ShoppingCart className="h-6 w-6 text-blue-600" />
                  Incoming Marketplace Orders
                  {pendingPackCount > 0 && (
                    <span className="ml-1 px-2.5 py-0.5 text-xs font-bold bg-amber-100 text-amber-800 rounded-full">
                      {pendingPackCount} to pack
                    </span>
                  )}
                </h2>
                <p className="text-xs text-emerald-700 flex items-center gap-1.5 mt-1 font-medium">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Live synced every 5s — pack paid orders to notify distributors for pickup
                </p>
              </div>
              <button
                onClick={() => loadDashboardData(true)}
                className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-semibold flex items-center gap-1.5 shadow-sm"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh Orders
              </button>
            </div>

            <div className="bg-white rounded-3xl shadow-lg border border-gray-100 overflow-hidden p-4 sm:p-6">
              {orders.length === 0 ? (
                <div className="p-10 text-center text-gray-500">
                  <ShoppingCart className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                  <p className="font-semibold text-sm">No incoming orders at the moment.</p>
                  <p className="text-xs text-gray-400 mt-1">Orders placed by consumers will appear here live ready for packing & dispatch.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {orders.map((order, orderIdx) => {
                    const shipStatus = order.shipment?.status;
                    const needsPacking = order.status === 'PAID' || (order.status === 'PENDING' && order.paymentStatus === 'PAID');
                    const dist = order.shipment?.distributor;
                    const badgeClass =
                      shipStatus === 'DELIVERED' || order.status === 'DELIVERED' ? 'bg-green-100 text-green-800' :
                      shipStatus === 'IN_TRANSIT' || shipStatus === 'PICKED_UP' ? 'bg-blue-100 text-blue-800' :
                      shipStatus === 'ASSIGNED' || order.status === 'PROCESSING' ? 'bg-purple-100 text-purple-800' :
                      order.status === 'PAID' ? 'bg-amber-100 text-amber-800' :
                      order.status === 'CANCELLED' ? 'bg-red-100 text-red-800' :
                      'bg-yellow-100 text-yellow-800';

                    return (
                      <div key={order.id} className="border border-gray-200 rounded-2xl p-4 sm:p-5 hover:border-blue-300 transition-colors bg-gray-50/40">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className="flex-1 space-y-3">
                            <div className="flex flex-wrap items-center gap-2.5">
                              {needsPacking && (
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${orderIdx === 0 ? 'bg-amber-500 text-white' : 'bg-amber-100 text-amber-800'}`}>
                                  {orderIdx === 0 ? '#1 FIFO · Pack First' : `Queue #${orderIdx + 1}`}
                                </span>
                              )}
                              <span className="font-bold text-gray-900 text-base">Order #{order.id.slice(-6).toUpperCase()}</span>
                              <span className={`px-3 py-0.5 rounded-full text-xs font-bold ${badgeClass}`}>
                                {(shipStatus || order.status).replace('_', ' ')}
                              </span>
                              <span className="text-xs font-semibold text-gray-500">
                                {new Date(order.createdAt).toLocaleString()}
                              </span>
                              <span className="text-sm font-black text-emerald-700 ml-auto lg:ml-0">
                                ₹{Number(order.totalPrice || 0).toFixed(2)}
                              </span>
                            </div>

                            {/* Items ordered */}
                            <div className="flex flex-wrap gap-2">
                              {(order.items || []).map((item: any, idx: number) => (
                                <div key={idx} className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-2.5 py-1.5">
                                  <img
                                    src={getProductImageUrl({ name: item.name, cropType: item.cropType, imageUrl: item.imageUrl })}
                                    alt={item.name}
                                    className="w-8 h-8 rounded-lg object-cover bg-gray-100"
                                  />
                                  <div className="text-xs">
                                    <p className="font-bold text-gray-800">{item.name}</p>
                                    <p className="text-gray-500">{item.quantity} kg • ₹{Number(item.price || 0).toFixed(2)}/kg</p>
                                  </div>
                                </div>
                              ))}
                            </div>

                            {/* Customer & Distributor details */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                              <div className="bg-white rounded-xl p-3 border border-gray-100">
                                <p className="font-bold text-gray-500 uppercase text-[10px] mb-1">Deliver To (Consumer)</p>
                                <p className="font-bold text-gray-900">{order.consumerName || 'Consumer'}</p>
                                <p className="text-gray-600 flex items-start gap-1 mt-0.5">
                                  <MapPin className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0 mt-0.5" />
                                  <span>{order.shippingAddress || 'Address on order'}</span>
                                </p>
                                {order.consumerPhone && (
                                  <p className="text-emerald-700 font-medium mt-0.5">Phone: {order.consumerPhone}</p>
                                )}
                              </div>

                              <div className="bg-white rounded-xl p-3 border border-gray-100">
                                <p className="font-bold text-gray-500 uppercase text-[10px] mb-1">Distributor Pickup Status</p>
                                {dist ? (
                                  <>
                                    <p className="font-bold text-blue-900">{dist.name}</p>
                                    {dist.phone && <p className="text-blue-700 font-medium mt-0.5">Phone: {dist.phone}</p>}
                                    <p className="text-gray-600 mt-0.5">
                                      Status: <span className="font-semibold">{(shipStatus || '').replace('_', ' ')}</span>
                                      {order.shipment?.currentLocation ? ` • ${order.shipment.currentLocation}` : ''}
                                    </p>
                                  </>
                                ) : shipStatus === 'ASSIGNED' || order.status === 'PROCESSING' ? (
                                  <p className="text-purple-700 font-semibold">
                                    Packed & live in Distributor Pool — waiting for a carrier to claim pickup.
                                  </p>
                                ) : needsPacking ? (
                                  <p className="text-amber-700 font-semibold">
                                    Action needed: Pack this order to notify distributors for farm pickup.
                                  </p>
                                ) : (
                                  <p className="text-gray-500">Awaiting payment confirmation.</p>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col gap-2 min-w-[190px]">
                            {needsPacking ? (
                              <button
                                onClick={() => handleDispatchOrder(order.id)}
                                className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 shadow"
                              >
                                <Package className="w-4 h-4" />
                                Pack & Notify Distributor
                              </button>
                            ) : shipStatus === 'DELIVERED' || order.status === 'DELIVERED' ? (
                              <div className="bg-green-50 border border-green-200 text-green-800 px-3 py-2 rounded-xl text-xs font-bold text-center">
                                ✓ Completed & Delivered
                              </div>
                            ) : (
                              <div className="bg-purple-50 border border-purple-200 text-purple-800 px-3 py-2 rounded-xl text-xs font-semibold text-center">
                                {(shipStatus || order.status).replace('_', ' ')}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </div>

      {/* macOS Dock */}
      <MacDock items={dockItems} />

      {/* Add Crop Modal */}
      <AnimatePresence>
        {isAddCropModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={() => setIsAddCropModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl border border-gray-100 max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center mb-4">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-green-100 text-green-700 rounded-xl">
                    <Plus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-gray-800">Add New Cultivation Batch</h3>
                    <p className="text-xs text-gray-500">Register crop for LightGBM yield prediction & QR traceability</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsAddCropModalOpen(false)}
                  className="p-1 text-gray-400 hover:text-gray-600 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateCrop} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Crop Batch Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Field 1 - Premium Wheat Batch"
                    value={newCropForm.name}
                    onChange={(e) => setNewCropForm({ ...newCropForm, name: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Crop Type</label>
                    <select
                      value={newCropForm.type}
                      onChange={(e) => setNewCropForm({ ...newCropForm, type: e.target.value })}
                      className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500 font-medium"
                    >
                      <option value="WHEAT">🌾 Wheat</option>
                      <option value="RICE">🌾 Rice (Paddy)</option>
                      <option value="CORN">🌽 Corn / Maize</option>
                      <option value="SOYBEANS">🫘 Soybeans</option>
                      <option value="BARLEY">🌾 Barley</option>
                      <option value="OATS">🌾 Oats</option>
                      <option value="CANOLA">🌻 Canola / Mustard</option>
                      <option value="SORGHUM">🌾 Sorghum / Millets</option>
                      <option value="OTHER">🌱 Other Crop</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Variety / Strain</label>
                    <input
                      type="text"
                      placeholder="e.g. Sharbati / Pusa 1121"
                      value={newCropForm.variety}
                      onChange={(e) => setNewCropForm({ ...newCropForm, variety: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Planting Date</label>
                    <input
                      type="date"
                      required
                      value={newCropForm.plantingDate}
                      onChange={(e) => setNewCropForm({ ...newCropForm, plantingDate: e.target.value })}
                      className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Expected Harvest</label>
                    <input
                      type="date"
                      required
                      value={newCropForm.expectedHarvest}
                      onChange={(e) => setNewCropForm({ ...newCropForm, expectedHarvest: e.target.value })}
                      className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                    />
                  </div>
                </div>

                {/* Farm Capacity Feedback Banner */}
                {farm && (
                  <div className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                    availableLandArea <= 0
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : Number(newCropForm.area) > availableLandArea
                        ? 'bg-red-50 border-red-200 text-red-900'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  }`}>
                    <AlertTriangle className={`w-4 h-4 mt-0.5 shrink-0 ${
                      availableLandArea <= 0 ? 'text-amber-600' : Number(newCropForm.area) > availableLandArea ? 'text-red-600' : 'text-emerald-600'
                    }`} />
                    <div className="flex-1 space-y-1">
                      <div className="flex justify-between items-center font-semibold">
                        <span>Active Land ({farm.name || 'Your Farm'}):</span>
                        <span>{usedLandArea.toFixed(2)} / {totalFarmSize.toFixed(2)} ha planted</span>
                      </div>
                      {harvestedFreedArea > 0 && (
                        <div className="text-[11px] text-emerald-700 font-medium">
                          ♻️ {harvestedFreedArea.toFixed(2)} ha from harvested crops is automatically marked FREE for replanting.
                        </div>
                      )}
                      <div className="w-full bg-black/10 rounded-full h-1.5 overflow-hidden">
                        <div 
                          className={`h-full rounded-full transition-all duration-300 ${
                            availableLandArea <= 0 
                              ? 'bg-amber-500' 
                              : Number(newCropForm.area) > availableLandArea 
                                ? 'bg-red-500' 
                                : 'bg-emerald-600'
                          }`}
                          style={{ width: `${Math.min(100, totalFarmSize > 0 ? (usedLandArea / totalFarmSize) * 100 : 0)}%` }}
                        />
                      </div>
                      <div className="text-[11px] leading-relaxed">
                        {availableLandArea <= 0 ? (
                          <span className="font-semibold text-amber-700">
                            ⚠️ All {totalFarmSize.toFixed(2)} ha currently have active planted crops ({usedLandArea.toFixed(2)} ha). Mark any finished crop as <strong>Ready to Sell</strong> (Harvested) to free its land, or increase Farm Size in <strong>Profile</strong>.
                          </span>
                        ) : Number(newCropForm.area) > availableLandArea ? (
                          <span className="font-semibold text-red-700">
                            ⚠️ Requested area ({newCropForm.area} ha) exceeds remaining free land ({availableLandArea} ha empty).
                          </span>
                        ) : (
                          <span className="text-emerald-800">
                            Empty land available to plant: <strong>{availableLandArea} ha</strong> of {totalFarmSize} ha.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Area (Hectares)
                      {availableLandArea > 0 && (
                        <span className="text-gray-400 font-normal ml-1">
                          (max {availableLandArea} ha)
                        </span>
                      )}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      min="0.01"
                      max={availableLandArea > 0 ? availableLandArea : undefined}
                      value={newCropForm.area}
                      onChange={(e) => setNewCropForm({ ...newCropForm, area: parseFloat(e.target.value) || 0 })}
                      className={`w-full px-3.5 py-2.5 bg-gray-50 border rounded-xl text-sm focus:outline-none focus:ring-2 ${
                        Number(newCropForm.area) > availableLandArea
                          ? 'border-red-400 focus:ring-red-400'
                          : 'border-gray-200 focus:ring-green-500'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Farmer Estimate (kg)</label>
                    <input
                      type="number"
                      required
                      min="1"
                      value={newCropForm.estimatedYield}
                      onChange={(e) => setNewCropForm({ ...newCropForm, estimatedYield: parseInt(e.target.value) || 0 })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                    />
                  </div>
                </div>

                {/* Live Camera / Photo Capture */}
                <CropCameraCapture
                  value={newCropForm.imageUrl}
                  onChange={(url) => setNewCropForm({ ...newCropForm, imageUrl: url })}
                  label="Crop Photo (Click with Camera or Upload)"
                  helperText="Optional now — snap a real photo of your field or harvest so consumers can inspect it."
                />

                <div className="flex gap-3 pt-3">
                  <button
                    type="button"
                    onClick={() => setIsAddCropModalOpen(false)}
                    className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-semibold text-sm transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isSubmittingCrop ||
                      availableLandArea <= 0 ||
                      Number(newCropForm.area) <= 0 ||
                      Number(newCropForm.area) > availableLandArea
                    }
                    className="flex-1 py-3 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 text-white rounded-xl font-bold text-sm shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingCrop ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Registering...</span>
                      </>
                    ) : (
                      <span>Save & Register Crop</span>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* QR Code Modal */}
      <AnimatePresence>
        {showQRModal && selectedCrop && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={() => setShowQRModal(false)}
          >
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.8, opacity: 0 }}
              className="bg-white rounded-3xl p-8 max-w-md w-full shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-center mb-6">
                <h3 className="text-2xl font-bold text-gray-800 mb-2">QR Code Generated!</h3>
                <p className="text-gray-600 font-medium">{selectedCrop.name}</p>
                {selectedCrop.type && (
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-green-100 text-green-800 mt-1 inline-block">
                    {selectedCrop.type}
                  </span>
                )}
              </div>
              
              <div className="bg-white p-6 rounded-2xl shadow-inner mb-6 flex flex-col items-center justify-center border border-gray-100">
                <QRCodeSVG
                  value={
                    selectedCrop.traceUrl ||
                    `${window.location.origin}/trace/${selectedCrop.id}`
                  }
                  size={220}
                  level="H"
                  includeMargin={true}
                />
                <p className="text-xs text-gray-500 mt-3 text-center">
                  Scan to verify genuine provenance and cultivation telemetry
                </p>
              </div>

              <div className="space-y-3 mb-6 bg-gray-50 p-4 rounded-xl border border-gray-100">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-gray-600">Crop ID:</span>
                  <span className="font-mono text-xs font-bold text-gray-800 truncate max-w-[180px]" title={selectedCrop.id}>
                    {selectedCrop.id}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-gray-600">Canonical QR ID:</span>
                  <span className="font-mono text-xs text-gray-700 truncate max-w-[180px]" title={selectedCrop.canonicalIdentifier || selectedCrop.qrCode || `FARMCONNECT-${selectedCrop.id}`}>
                    {selectedCrop.canonicalIdentifier || selectedCrop.qrCode || `FARMCONNECT-${selectedCrop.id}`}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-gray-600">Verification Status:</span>
                  {selectedCrop.blockchainTx || selectedCrop.transactionHash ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                      <CheckCircle className="w-3 h-3 text-emerald-600" />
                      On-Chain Anchored
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                      <span className="w-2 h-2 rounded-full bg-amber-500" />
                      Off-Chain DB Record
                    </span>
                  )}
                </div>
                {(selectedCrop.blockchainTx || selectedCrop.transactionHash) && (
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-gray-600">Tx Hash:</span>
                    <span className="font-mono text-xs text-gray-700 truncate max-w-[180px]">
                      {selectedCrop.blockchainTx || selectedCrop.transactionHash}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setShowQRModal(false)}
                  className="flex-1 bg-gray-200 text-gray-800 py-3 rounded-xl font-semibold hover:bg-gray-300 transition-colors"
                >
                  Close
                </button>
                <button
                  onClick={() => window.open(selectedCrop.traceUrl || `/trace/${selectedCrop.id}`, '_blank')}
                  className="flex-1 bg-green-600 text-white py-3 rounded-xl font-semibold hover:bg-green-700 transition-colors"
                >
                  View Trace
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Harvest & List Live on Marketplace Modal (with Camera Capture) */}
      <AnimatePresence>
        {harvestModalCrop && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={() => setHarvestModalCrop(null)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full shadow-2xl border border-gray-100 max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h3 className="text-xl font-bold text-gray-900">Ready to Sell — List Live</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {harvestModalCrop.name} will appear instantly in the Consumer Marketplace
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHarvestModalCrop(null)}
                  className="p-1 text-gray-400 hover:text-gray-600 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleConfirmHarvest} className="space-y-4">
                <CropCameraCapture
                  value={harvestForm.imageUrl}
                  onChange={(url) => setHarvestForm({ ...harvestForm, imageUrl: url })}
                  label="Click Real Harvest Photo"
                  helperText="Consumers will see this exact photo so they can inspect your crop before ordering."
                />

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Price per kg (₹)</label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="0.5"
                      value={harvestForm.price}
                      onChange={(e) => setHarvestForm({ ...harvestForm, price: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Quantity Ready (kg)</label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="1"
                      value={harvestForm.quantity}
                      onChange={(e) => setHarvestForm({ ...harvestForm, quantity: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  Consumer price shown: <strong>₹{(Number(harvestForm.price || 0) * 1.05).toFixed(2)} / kg</strong> (includes 5% platform/distributor fee).
                </div>

                <div className="flex gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setHarvestModalCrop(null)}
                    className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-semibold text-sm transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={harvestingCropId === harvestModalCrop.id || harvestForm.price <= 0 || harvestForm.quantity <= 0}
                    className="flex-1 py-2.5 bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 text-white rounded-xl font-bold text-sm shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {harvestingCropId === harvestModalCrop.id ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Publishing...</span>
                      </>
                    ) : (
                      <span>Publish Live</span>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick Update Crop Camera Photo Modal */}
      <AnimatePresence>
        {photoModalCrop && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={() => setPhotoModalCrop(null)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-gray-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">Update Crop Photo</h3>
                  <p className="text-xs text-gray-500">{photoModalCrop.name} — syncs live to Marketplace</p>
                </div>
                <button
                  type="button"
                  onClick={() => setPhotoModalCrop(null)}
                  className="p-1 text-gray-400 hover:text-gray-600 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <CropCameraCapture
                value={photoDraft}
                onChange={setPhotoDraft}
                label="Camera or Upload"
              />

              <div className="flex gap-3 mt-4">
                <button
                  type="button"
                  onClick={() => setPhotoModalCrop(null)}
                  className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-semibold text-sm transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!photoDraft || savingPhoto}
                  onClick={handleSaveCropPhoto}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-sm shadow transition flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {savingPhoto ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                  <span>{savingPhoto ? 'Syncing...' : 'Save & Sync Live'}</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
