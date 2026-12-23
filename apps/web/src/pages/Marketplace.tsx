import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { ShoppingCart, Leaf, Star, Truck, CheckCircle, Search, Filter, IndianRupee, Eye, X, Store, MessageCircle, Shield, Camera, LogOut, Package, RefreshCw, MapPin, Phone, UserCheck, Clock } from 'lucide-react';
import MacDock, { DockItem } from '../components/ui/MacDock';
import Card from '../components/Card';
import { productService, orderService } from '../services';
import {
  getProductCategory,
  getProductImageUrl,
  CATEGORY_IMAGES,
  getCategoryLabel,
} from '../utils/productImages';

interface Product {
  id: string;
  name: string;
  farmName: string;
  farmCount?: number;
  price: number;
  unit: string;
  rating: number;
  image: string;
  imageUrl?: string | null;
  certified: boolean;
  location: string;
  cropType?: string;
  batchNumber?: string;
  availableQuantity?: number;
  isLowStock?: boolean;
  isOutOfStock?: boolean;
  updatedAt?: string;
}

export default function Marketplace() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [cart, setCart] = useState<any[]>([]);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [orderQuantity, setOrderQuantity] = useState(1);
  const [showCart, setShowCart] = useState(false);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [checkoutProcessing, setCheckoutProcessing] = useState(false);
  const [checkoutForm, setCheckoutForm] = useState({
    cardName: '',
    cardNumber: '',
    expiry: '',
    cvc: '',
    address: ''
  });
  const [showMyOrdersModal, setShowMyOrdersModal] = useState(false);
  const [myOrders, setMyOrders] = useState<any[]>([]);

  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [cardQuantities, setCardQuantities] = useState<Record<string, number>>({});
  const productsInFlightRef = useRef(false);

  const getCardQty = (productId: string) => cardQuantities[productId] || 1;
  const setCardQty = (product: Product, nextQty: number) => {
    const clean = Math.max(1, Math.floor(nextQty) || 1);
    const max = product.availableQuantity;
    if (max !== undefined && max <= 0) return;
    if (max !== undefined && clean > max) {
      if (max < 5) {
        showToast(`Out of stock beyond limit! Only ${max} kg of ${product.name} left.`, 'error');
      } else {
        showToast(`Out of stock for ${clean} kg of ${product.name}. Maximum available limit reached.`, 'error');
      }
      setCardQuantities(prev => ({ ...prev, [product.id]: max }));
      return;
    }
    setCardQuantities(prev => ({ ...prev, [product.id]: clean }));
  };

  // Stock badge rule: NEVER expose exact bulk stock; only show exact qty when < 5 kg!
  const renderStockBadge = (product: Product) => {
    const qty = Number(product.availableQuantity ?? 0);
    if (qty <= 0) {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700 border border-red-200">
          Out of Stock
        </span>
      );
    }
    if (qty < 5) {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300 animate-pulse">
          Only {qty} kg left!
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
        ✓ In Stock
      </span>
    );
  };

  const loadMyOrders = async (silent = false) => {
    if (!localStorage.getItem('token')) return;
    try {
      if (!silent) setOrdersLoading(true);
      const response = await orderService.getMyOrders();
      if (response.success && response.data) {
        setMyOrders(response.data);
      }
    } catch (error) {
      if (!silent) console.error('Failed to fetch orders:', error);
    } finally {
      if (!silent) setOrdersLoading(false);
    }
  };

  useEffect(() => {
    // Hydrate instantly from sessionStorage cache so returning consumers see products immediately
    try {
      const cached = sessionStorage.getItem('agrotrace_products_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setProducts(parsed);
          setLoading(false);
        }
      }
    } catch {}

    loadProducts(false);
    if (localStorage.getItem('token')) {
      loadMyOrders(true);
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('orders') === 'open' || params.get('session_id')) {
      setShowMyOrdersModal(true);
      loadMyOrders();
    }
    // Poll every 20s (avoids piling up requests on slow/free-tier backends)
    const interval = setInterval(() => {
      loadProducts(true);
    }, 20000);
    const onFocus = () => {
      loadProducts(true);
      if (localStorage.getItem('token')) loadMyOrders(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadProducts(true);
        if (localStorage.getItem('token')) loadMyOrders(true);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Auto-poll consumer orders & shipment tracking every 8s while My Orders modal is open
  useEffect(() => {
    if (!showMyOrdersModal) return;
    loadMyOrders(true);
    const interval = setInterval(() => loadMyOrders(true), 8000);
    return () => clearInterval(interval);
  }, [showMyOrdersModal]);

  const loadProducts = async (silent = false) => {
    // Prevent overlapping requests if a slow network response is still in flight
    if (productsInFlightRef.current) return;
    productsInFlightRef.current = true;
    try {
      const hasCached = products.length > 0 || Boolean(sessionStorage.getItem('agrotrace_products_cache'));
      if (!silent && !hasCached) setLoading(true);
      else setIsRefreshing(true);
      const response = await productService.getAllProducts();
      if (response.success && response.data) {
        setProducts(response.data);
        setLastSyncedAt(new Date());
        try {
          sessionStorage.setItem('agrotrace_products_cache', JSON.stringify(response.data));
        } catch {}
      } else if (!silent && !hasCached) {
        showToast('Failed to load products. Please try again.', 'error');
        setProducts([]);
      }
    } catch (error) {
      if (!silent) {
        console.error('Failed to load products:', error);
        if (products.length === 0) {
          showToast('Error connecting to server. Products unavailable.', 'error');
        }
      }
    } finally {
      productsInFlightRef.current = false;
      setLoading(false);
      setIsRefreshing(false);
    }
  };



  const categories = [
    { id: 'ALL', name: 'All Products', image: CATEGORY_IMAGES.ALL },
    { id: 'GRAINS', name: 'Grains & Cereals', image: CATEGORY_IMAGES.GRAINS },
    { id: 'VEGETABLES', name: 'Vegetables', image: CATEGORY_IMAGES.VEGETABLES },
    { id: 'FRUITS', name: 'Fruits', image: CATEGORY_IMAGES.FRUITS },
    { id: 'SPICES', name: 'Spices', image: CATEGORY_IMAGES.SPICES },
    { id: 'DAIRY', name: 'Dairy & Honey', image: CATEGORY_IMAGES.DAIRY },
  ];

  const [toast, setToast] = useState<{msg: string; type: 'success'|'error'} | null>(null);

  const showToast = (msg: string, type: 'success'|'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const addToCart = (product: Product, qtyToAdd?: number) => {
    const qty = Math.max(1, Math.floor(qtyToAdd ?? getCardQty(product.id)) || 1);
    const max = Number(product.availableQuantity ?? 0);
    if (max <= 0) {
      showToast(`${product.name} is currently Out of Stock!`, 'error');
      return;
    }
    const existing = cart.find(item => item.id === product.id);
    if (existing) {
      const nextQ = (existing.cartQuantity || 1) + qty;
      if (nextQ > max) {
        showToast(
          max < 5
            ? `Out of stock beyond limit! Only ${max} kg of ${product.name} left.`
            : `Out of stock for ${nextQ} kg of ${product.name}. Maximum available limit reached.`,
          'error'
        );
        setCart(cart.map(item => item.id === product.id ? { ...item, cartQuantity: max, availableQuantity: max } : item));
        return;
      }
      setCart(cart.map(item => item.id === product.id ? { ...item, cartQuantity: nextQ, availableQuantity: max } : item));
      showToast(`Updated ${product.name} in cart to ${nextQ} kg!`);
      return;
    }
    const capped = Math.min(qty, max);
    setCart([...cart, { ...product, cartQuantity: capped }]);
    showToast(`Added ${capped} kg of ${product.name} to cart!`);
  };

  const updateCartQuantity = (productId: string, deltaOrExact: number, isExact = false) => {
    setCart(cart.map(item => {
      if (item.id === productId) {
        const liveProd = products.find(p => p.id === productId);
        const max = Number(liveProd?.availableQuantity ?? item.availableQuantity ?? 0);
        const newQ = isExact ? Math.floor(deltaOrExact) : (item.cartQuantity || 1) + deltaOrExact;
        if (!Number.isFinite(newQ) || newQ < 1) return item;
        if (max <= 0) {
          showToast(`${item.name} is currently Out of Stock!`, 'error');
          return item;
        }
        if (newQ > max) {
          showToast(
            max < 5
              ? `Out of stock beyond limit! Only ${max} kg of ${item.name} left.`
              : `Out of stock for ${newQ} kg of ${item.name}. Maximum available limit reached.`,
            'error'
          );
          return { ...item, cartQuantity: max, availableQuantity: max };
        }
        return { ...item, cartQuantity: newQ, availableQuantity: max };
      }
      return item;
    }));
  };

  const removeFromCart = (productId: string) => {
    setCart(cart.filter(item => item.id !== productId));
  };

  const handleBuyNow = async (product: Product) => {
    const max = Number(product.availableQuantity ?? 0);
    if (max <= 0) {
      showToast(`${product.name} is currently Out of Stock!`, 'error');
      return;
    }
    const chosen = Math.min(getCardQty(product.id), max);
    setOrderQuantity(chosen);
    setSelectedProduct(product);
    setShowOrderModal(true);
  };

  const proceedToCheckoutFromBuyNow = () => {
    if (!localStorage.getItem('token')) {
      showToast('Please login to complete your purchase', 'error');
      navigate('/login');
      return;
    }
    console.log('Proceeding to checkout. Current state:', { showOrderModal, showCheckoutModal });
    setShowOrderModal(false);
    setShowCheckoutModal(true);
  };

  const processCheckout = async () => {
    if (!localStorage.getItem('token')) {
      showToast('Please login to place an order', 'error');
      navigate('/login');
      return;
    }
    if (!checkoutForm.address.trim()) {
      showToast('Please enter a shipping address', 'error');
      return;
    }
    
    setCheckoutProcessing(true);
    
    try {
      if (selectedProduct) {
        // Single Product Checkout
        const response = await orderService.createOrder({
          productId: selectedProduct.id,
          quantity: orderQuantity,
          shippingAddress: checkoutForm.address,
        });
        if (!response.success) throw new Error('Order creation failed');
        
        // Redirect to Stripe Checkout
        if (response.data?.checkoutUrl) {
          window.location.href = response.data.checkoutUrl;
          return;
        }
        
        showToast('Order placed successfully! Payment confirmed.', 'success');
        setSelectedProduct(null);
      } else if (cart.length > 0) {
        // Cart Checkout
        const response = await orderService.createOrder({
          items: cart.map(item => ({ productId: item.id, quantity: item.cartQuantity || 1 })),
          shippingAddress: checkoutForm.address,
        });
        if (!response.success) throw new Error('Order creation failed');
        
        // Redirect to Stripe Checkout
        if (response.data?.checkoutUrl) {
          window.location.href = response.data.checkoutUrl;
          return;
        }

        setCart([]);
        showToast('Order placed successfully! Cart orders confirmed.', 'success');
      } else {
        throw new Error('Nothing to checkout');
      }
      
      setShowCheckoutModal(false);
      setShowCart(false);
      setCheckoutForm({ cardName: '', cardNumber: '', expiry: '', cvc: '', address: '' });
      await loadProducts(true);
      await loadMyOrders();
      setShowMyOrdersModal(true);
      window.dispatchEvent(new Event('agrotrace-refresh'));
    } catch (error: any) {
      console.error('Checkout error:', error);
      showToast(error.response?.data?.message || error.message || 'Payment failed. Please try again.', 'error');
    } finally {
      setCheckoutProcessing(false);
    }
  };

  const handleViewTraceability = (productId: string) => {
    navigate(`/trace/${productId}`);
  };

  const handleTrackOrder = async () => {
    if (!localStorage.getItem('token')) {
      showToast('Please login to view your orders', 'error');
      navigate('/login');
      return;
    }
    setShowMyOrdersModal(true);
    await loadMyOrders();
  };

  const getOrderStepIndex = (order: any): number => {
    const shipStatus = order?.shipment?.status;
    if (shipStatus === 'DELIVERED' || order?.status === 'DELIVERED') return 4;
    if (shipStatus === 'IN_TRANSIT') return 3;
    if (shipStatus === 'PICKED_UP') return 2;
    if (shipStatus === 'ASSIGNED' || order?.status === 'PROCESSING') return 1;
    return 0;
  };

  const getOrderBadgeClasses = (status: string): string => {
    switch (status) {
      case 'DELIVERED':
        return 'bg-green-100 text-green-700';
      case 'IN_TRANSIT':
      case 'PICKED_UP':
        return 'bg-blue-100 text-blue-700';
      case 'PROCESSING':
      case 'ASSIGNED':
        return 'bg-purple-100 text-purple-700';
      case 'PAID':
        return 'bg-emerald-100 text-emerald-700';
      case 'CANCELLED':
      case 'FAILED':
        return 'bg-red-100 text-red-700';
      default:
        return 'bg-yellow-100 text-yellow-700';
    }
  };

  const currentUser = (() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
  })();
  const isAuthenticated = !!(localStorage.getItem('token') && localStorage.getItem('user'));

  const dockItems: DockItem[] = [
    { id: 'market',    icon: Store,         label: t('nav.marketplace'), active: true, gradient: 'linear-gradient(135deg,#06b6d4,#0e7490)',  onClick: () => window.location.href='/marketplace' },
    { id: 'orders',    icon: ShoppingCart,  label: 'My Orders',                  gradient: 'linear-gradient(135deg,#f59e0b,#d97706)',  onClick: handleTrackOrder },
    { id: 'blockchain',icon: Shield,        label: 'Blockchain Ledger',          gradient: 'linear-gradient(135deg,#8b5cf6,#6d28d9)',  onClick: () => window.location.href='/blockchain' },
    { id: 'chatbot',   icon: MessageCircle, label: 'AgroBot AI',                gradient: 'linear-gradient(135deg,#3b82f6,#1d4ed8)',  onClick: () => window.location.href='/chatbot' },
    { id: 'gallery',   icon: Camera,        label: 'Farm Gallery',              gradient: 'linear-gradient(135deg,#0ea5e9,#0369a1)',  onClick: () => window.location.href='/gallery' },
    { id: 'logout',    icon: LogOut,        label: t('nav.logout'),              gradient: 'linear-gradient(135deg,#ef4444,#b91c1c)',  onClick: () => { localStorage.removeItem('token'); localStorage.removeItem('user'); sessionStorage.clear(); window.location.href='/login'; } },
  ];

  const filteredProducts = products
    .filter(product => {
      const matchesSearch = product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                           product.farmName.toLowerCase().includes(searchTerm.toLowerCase());
      const productCategory = getProductCategory(product);
      const matchesCategory = selectedCategory === 'ALL' || productCategory === selectedCategory;
      return matchesSearch && matchesCategory;
    })
    .sort((a, b) => {
      const aOut = (a.availableQuantity ?? 0) <= 0 ? 1 : 0;
      const bOut = (b.availableQuantity ?? 0) <= 0 ? 1 : 0;
      return aOut - bOut;
    });

  // Skeleton loader component
  const SkeletonCard = () => (
    <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-gray-700 animate-pulse">
      <div className="h-24 bg-gray-200 dark:bg-gray-700 rounded-xl mb-4" />
      <div className="h-5 bg-gray-200 dark:bg-gray-700 rounded-full mb-2" />
      <div className="h-4 bg-gray-100 dark:bg-gray-600 rounded-full w-2/3 mb-4" />
      <div className="flex gap-2">
        <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded-lg flex-1" />
        <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded-lg flex-1" />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col pt-16 font-sans">
      {/* Global Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`fixed top-4 right-4 z-[99999] p-4 rounded-xl flex items-center space-x-3 shadow-2xl ${
              toast.type === 'success' 
                ? 'bg-green-100 text-green-800 border border-green-200' 
                : 'bg-red-100 text-red-800 border border-red-200'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle className="w-5 h-5 text-green-600" />
            ) : (
              <div className="w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center font-bold text-xs">!</div>
            )}
            <span className="font-medium">{toast.msg}</span>
          </motion.div>
        )}
      </AnimatePresence>
      <div className={`min-h-screen bg-background ${isAuthenticated ? 'pb-32' : ''}`}>
      
      {/* Hero Section */}
      <section className="bg-gradient-to-r from-primary to-primary-light text-white py-16 relative">
        <div className="absolute top-4 right-4 sm:top-8 sm:right-8 z-10 flex items-center gap-2.5 flex-wrap justify-end">
          {isAuthenticated && (
            <button
              onClick={() => navigate('/blockchain')}
              className="flex items-center gap-2 px-4 py-2.5 bg-indigo-950/90 hover:bg-indigo-900 text-white border border-indigo-300/40 rounded-full font-bold text-sm shadow-lg transition-colors"
            >
              <Shield className="h-4 w-4 text-indigo-300" />
              <span>Blockchain Ledger</span>
            </button>
          )}
          <button
            onClick={handleTrackOrder}
            className="flex items-center gap-2 px-4 py-2.5 bg-white text-emerald-800 hover:bg-emerald-50 rounded-full font-bold text-sm shadow-lg transition-colors"
          >
            <Package className="h-4 w-4 text-emerald-600" />
            <span>My Orders</span>
            {myOrders.length > 0 && (
              <span className="bg-emerald-600 text-white text-[11px] font-bold px-1.5 py-0.5 rounded-full">
                {myOrders.length}
              </span>
            )}
          </button>
          <button 
            onClick={() => setShowCart(true)} 
            className="relative p-3 bg-white/20 hover:bg-white/30 backdrop-blur-md rounded-full transition-colors"
            aria-label="Open Cart"
          >
            <ShoppingCart className="h-6 w-6" />
            {cart.length > 0 && (
              <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs font-bold w-5 h-5 rounded-full flex items-center justify-center">
                {cart.reduce((sum, i) => sum + (i.cartQuantity || 1), 0)}
              </span>
            )}
          </button>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center"
          >
            <h1 className="text-5xl font-bold mb-4">
              🌾 {t('nav.marketplace')}
            </h1>
            <p className="text-xl mb-8">
              Fresh, organic, and blockchain-verified agricultural products
            </p>
            
            {/* Search Bar */}
            <div className="max-w-2xl mx-auto relative">
              <input
                type="text"
                placeholder={t('common.search')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-6 py-4 rounded-full text-gray-900 shadow-lg focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <Search className="absolute right-4 top-4 h-6 w-6 text-gray-400" />
            </div>
          </motion.div>
        </div>
      </section>

      {/* Categories */}
      <section className="py-8 bg-white border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex gap-4 overflow-x-auto pb-4">
            {categories.map((category) => (
              <button
                key={category.id}
                onClick={() => setSelectedCategory(category.id)}
                className={`flex items-center space-x-2.5 pl-2 pr-5 py-2 rounded-full whitespace-nowrap transition-all border ${
                  selectedCategory === category.id
                    ? 'bg-primary text-white shadow-md border-primary'
                    : 'bg-gray-50 text-gray-700 hover:bg-gray-100 border-gray-200'
                }`}
              >
                <img
                  src={category.image}
                  alt={category.name}
                  className="w-8 h-8 rounded-full object-cover ring-2 ring-white/80"
                />
                <span className="font-medium">{category.name}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Products Grid */}
      <section className="py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-8">
            <div>
              <h2 className="text-3xl font-bold text-accent flex items-center gap-3 flex-wrap">
                <span>Featured Products ({filteredProducts.length})</span>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Live Sync
                </span>
              </h2>
              {lastSyncedAt && (
                <p className="text-xs text-gray-500 mt-1">
                  Auto-updates when farmers publish new harvests • Last synced {lastSyncedAt.toLocaleTimeString()}
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => loadProducts(true)}
                className="flex items-center space-x-1.5 bg-white border border-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-50 text-sm font-medium"
              >
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin text-emerald-600' : ''}`} />
                <span>Refresh</span>
              </button>
              <button 
                onClick={handleTrackOrder}
                className="flex items-center space-x-2 bg-green-100 text-green-700 px-4 py-2 rounded-lg hover:bg-green-200"
              >
                <Truck className="h-5 w-5" />
                <span>Track Orders</span>
              </button>
              <button className="flex items-center space-x-2 bg-gray-100 px-4 py-2 rounded-lg hover:bg-gray-200">
                <Filter className="h-5 w-5" />
                <span>{t('common.filter')}</span>
              </button>
            </div>
          </div>


          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {/* Loading skeletons */}
            {loading && [...Array(6)].map((_, i) => <SkeletonCard key={i} />)}
            {/* Actual products */}
            {!loading && filteredProducts.map((product, index) => (
              <motion.div
                key={product.id}
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: index * 0.05 }}
              >
                <Card gradient className="overflow-hidden hover:shadow-2xl transition-all duration-300 transform hover:-translate-y-1 group">
                  {/* Product Photo & Badges */}
                  <div className="relative h-52 w-full overflow-hidden bg-gray-100">
                    <img
                      src={getProductImageUrl(product)}
                      alt={product.name}
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                      onError={(e) => {
                        const img = e.currentTarget;
                        const fallback = CATEGORY_IMAGES[getProductCategory(product)] || CATEGORY_IMAGES.GRAINS;
                        if (img.src !== window.location.origin + fallback) {
                          img.src = fallback;
                        }
                      }}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
                    <span className="absolute bottom-3 left-3 bg-white/90 backdrop-blur-sm text-gray-800 px-2.5 py-1 rounded-full text-xs font-semibold shadow-sm">
                      {getCategoryLabel(getProductCategory(product))}
                    </span>
                    {(product.imageUrl || product.image || '').startsWith('data:image/') && (
                      <span className="absolute top-3 left-3 bg-emerald-700/95 backdrop-blur-sm text-white px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 shadow-md">
                        <Camera className="h-3 w-3" />
                        <span>Live Farm Photo</span>
                      </span>
                    )}
                    {product.certified && (
                      <div className="absolute top-3 right-3 bg-green-600/95 backdrop-blur-sm text-white px-3 py-1 rounded-full text-xs font-semibold flex items-center space-x-1 shadow-md">
                        <CheckCircle className="h-3.5 w-3.5" />
                        <span>Organic Certified</span>
                      </div>
                    )}
                  </div>
                  <div className="p-6">

                    {/* Product Info */}
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <h3 className="text-xl font-bold text-gray-900">
                        {product.name}
                      </h3>
                      {renderStockBadge(product)}
                    </div>
                    
                    <div className="flex items-center space-x-2 mb-3">
                      <Leaf className="h-4 w-4 text-primary" />
                      <span className="text-sm text-gray-600">{product.farmName}</span>
                    </div>

                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center space-x-1">
                        <Star className="h-4 w-4 fill-yellow-400 text-yellow-400" />
                        <span className="font-semibold">{product.rating}</span>
                      </div>
                      <span className="text-sm text-gray-500 flex items-center space-x-1">
                        <Truck className="h-3 w-3" />
                        <span>{product.location}</span>
                      </span>
                    </div>

                    {/* Price & Action Buttons */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-2xl font-bold text-primary">₹{(product.price * 1.05).toFixed(2)}</span>
                          <span className="text-sm text-gray-500 ml-1">/ {product.unit}</span>
                          <div className="text-[10px] text-gray-400 italic leading-tight">
                            Includes 5% distributor fee
                          </div>
                        </div>

                        {/* Inline Quantity Selector */}
                        {(product.availableQuantity ?? 0) > 0 && (
                          <div className="flex items-center border border-gray-200 rounded-xl bg-white shadow-sm overflow-hidden">
                            <button
                              type="button"
                              onClick={() => setCardQty(product, getCardQty(product.id) - 1)}
                              className="w-8 h-8 flex items-center justify-center text-gray-700 hover:bg-gray-100 font-bold"
                              aria-label="Decrease quantity"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min={1}
                              value={getCardQty(product.id)}
                              onChange={(e) => setCardQty(product, Number(e.target.value))}
                              className="w-12 text-center text-sm font-bold text-gray-900 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              aria-label="Quantity in kg"
                            />
                            <button
                              type="button"
                              onClick={() => setCardQty(product, getCardQty(product.id) + 1)}
                              className="w-8 h-8 flex items-center justify-center text-gray-700 hover:bg-gray-100 font-bold"
                              aria-label="Increase quantity"
                            >
                              +
                            </button>
                            <span className="pr-2 text-[11px] font-semibold text-gray-500">kg</span>
                          </div>
                        )}
                      </div>
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <button
                            onClick={() => addToCart(product)}
                            disabled={(product.availableQuantity ?? 0) <= 0}
                            className={`flex-1 px-4 py-2 rounded-lg transition-colors flex items-center justify-center space-x-2 ${
                              (product.availableQuantity ?? 0) <= 0
                                ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                                : 'bg-primary hover:bg-primary-dark text-white'
                            }`}
                          >
                            <ShoppingCart className="h-4 w-4" />
                            <span>{(product.availableQuantity ?? 0) <= 0 ? 'Out of Stock' : 'Add to Cart'}</span>
                          </button>
                          <button
                            onClick={() => handleBuyNow(product)}
                            disabled={(product.availableQuantity ?? 0) <= 0}
                            className={`flex-1 px-4 py-2 rounded-lg transition-colors flex items-center justify-center space-x-2 ${
                              (product.availableQuantity ?? 0) <= 0
                                ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                                : 'bg-accent hover:bg-accent-dark text-white'
                            }`}
                          >
                            <IndianRupee className="h-4 w-4" />
                            <span>Buy Now</span>
                          </button>
                        </div>
                        <button
                          onClick={() => handleViewTraceability(product.id)}
                          className="w-full bg-blue-50 hover:bg-blue-100 text-blue-700 px-4 py-2 rounded-lg transition-colors flex items-center justify-center space-x-2 border border-blue-200"
                        >
                          <Eye className="h-4 w-4" />
                          <span>View Traceability</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </Card>
              </motion.div>
            ))}
        </div>

          {!loading && filteredProducts.length === 0 && (
            <div className="text-center py-20">
              <div className="text-6xl mb-4">🔍</div>
              <p className="text-2xl text-gray-500 dark:text-gray-400 font-semibold">
                {selectedCategory !== 'ALL'
                  ? `No products currently listed in "${categories.find(c => c.id === selectedCategory)?.name || selectedCategory}"`
                  : 'No products found'}
              </p>
              <p className="text-gray-400 mt-2 max-w-md mx-auto">
                {selectedCategory !== 'ALL'
                  ? 'There are currently no active harvest batches under this category. Clear the filter to browse all available harvests.'
                  : 'Try adjusting your search query or clear all filters.'}
              </p>
              <button
                onClick={() => { setSearchTerm(''); setSelectedCategory('ALL'); }}
                className="mt-6 px-6 py-3 bg-green-600 text-white rounded-xl font-semibold hover:bg-green-700 transition-colors shadow-md"
              >
                {t('common.viewAll')}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Order Modal */}
      {showOrderModal && selectedProduct && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl p-8 max-w-md w-full shadow-2xl"
          >
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-2xl font-bold text-accent">Place Order</h3>
              <button
                onClick={() => setShowOrderModal(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                ✕
              </button>
            </div>
            
            <div className="space-y-4">
              <div className="bg-gray-50 p-4 rounded-xl">
                <div className="w-full h-40 rounded-lg overflow-hidden mb-3 bg-gray-200">
                  <img
                    src={getProductImageUrl(selectedProduct)}
                    alt={selectedProduct.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <h4 className="font-bold text-lg text-gray-900 text-center">{selectedProduct.name}</h4>
                <p className="text-sm text-gray-600 text-center">{selectedProduct.farmName}</p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-medium text-gray-700">
                    Quantity (kg)
                  </label>
                  {renderStockBadge(selectedProduct)}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOrderQuantity(q => Math.max(1, q - 1))}
                    className="w-11 h-11 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-lg"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min="1"
                    value={orderQuantity}
                    onChange={(e) => {
                      const val = Math.max(1, Math.floor(Number(e.target.value)) || 1);
                      setOrderQuantity(val);
                    }}
                    className="flex-1 text-center px-4 py-2.5 border border-gray-300 rounded-xl font-bold text-lg focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const max = Number(selectedProduct.availableQuantity ?? 0);
                      const next = orderQuantity + 1;
                      if (max > 0 && next > max) {
                        showToast(
                          max < 5
                            ? `Out of stock beyond limit! Only ${max} kg left.`
                            : `Out of stock for ${next} kg! Maximum available limit reached.`,
                          'error'
                        );
                        setOrderQuantity(max);
                        return;
                      }
                      setOrderQuantity(next);
                    }}
                    className="w-11 h-11 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-lg"
                  >
                    +
                  </button>
                </div>
                {selectedProduct.availableQuantity != null && orderQuantity > Number(selectedProduct.availableQuantity) && (
                  <p className="text-xs font-semibold text-red-600 mt-2">
                    {Number(selectedProduct.availableQuantity) < 5
                      ? `Out of stock for ${orderQuantity} kg — only ${selectedProduct.availableQuantity} kg left.`
                      : `Out of stock for ${orderQuantity} kg — requested quantity exceeds available farm stock.`}
                  </p>
                )}
              </div>

              <div className="bg-blue-50 p-4 rounded-lg">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-gray-700">Price per kg:</span>
                  <span className="font-semibold">₹{selectedProduct.price}</span>
                </div>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-gray-700">Total Quantity:</span>
                  <span className="font-semibold">{orderQuantity} kg</span>
                </div>
                <div className="border-t border-gray-300 my-2"></div>
                <div className="flex justify-between items-center bg-gray-50 p-4 rounded-xl border border-gray-100">
                  <span className="text-gray-600">Total (incl. 5% distributor fee):</span>
                  <span className="text-2xl font-bold text-primary">₹{(selectedProduct.price * 1.05 * orderQuantity).toFixed(2)}</span>
                </div>
              </div>

              <div className="text-sm text-gray-600">
                <p>📦 Delivery in 3-5 business days</p>
                <p>✓ Verified farm-to-table tracking</p>
                <p>✓ Direct from farmer</p>
              </div>
              
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setShowOrderModal(false);
                  setShowCheckoutModal(true);
                }}
                disabled={selectedProduct.availableQuantity != null && orderQuantity > Number(selectedProduct.availableQuantity)}
                className={`w-full py-3 rounded-lg font-semibold transition-colors flex items-center justify-center space-x-2 ${
                  selectedProduct.availableQuantity != null && orderQuantity > Number(selectedProduct.availableQuantity)
                    ? 'bg-red-100 text-red-700 cursor-not-allowed border border-red-200'
                    : 'bg-accent hover:bg-accent-dark text-white'
                } relative z-[100]`}
              >
                {selectedProduct.availableQuantity != null && orderQuantity > Number(selectedProduct.availableQuantity) ? (
                  <span>Out of Stock — Exceeds Available Limit</span>
                ) : (
                  <>
                    <ShoppingCart className="h-5 w-5" />
                    <span>Proceed to Payment</span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* My Orders & Live Shipment Tracking Modal */}
      {showMyOrdersModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[100] p-4">
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl p-6 md:p-8 max-w-4xl w-full shadow-2xl max-h-[88vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center mb-6">
              <div>
                <h3 className="text-2xl font-bold text-accent flex items-center gap-2">
                  <Package className="h-6 w-6" /> My Orders & Live Tracking
                </h3>
                <p className="text-xs text-emerald-700 flex items-center gap-1.5 mt-1 font-medium">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Auto-syncing every 10s with Farmer & Distributor updates
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setShowMyOrdersModal(false);
                    navigate('/blockchain');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold flex items-center gap-1.5 transition border border-indigo-200"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Blockchain Ledger
                </button>
                <button
                  onClick={() => loadMyOrders(false)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  onClick={() => setShowMyOrdersModal(false)}
                  className="text-gray-400 hover:text-gray-600 font-bold text-xl px-2"
                >
                  ✕
                </button>
              </div>
            </div>

            {ordersLoading && myOrders.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-3 text-emerald-600" />
                <p className="font-semibold">Loading your orders and tracking status...</p>
              </div>
            ) : myOrders.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <div className="text-5xl mb-4">📦</div>
                <p className="text-xl font-semibold">No orders yet</p>
                <p>Start shopping to see your orders and live delivery tracking here!</p>
              </div>
            ) : (
              <div className="space-y-6">
                {myOrders.map((order) => {
                  const stepIdx = getOrderStepIndex(order);
                  const steps = [
                    { label: 'Ordered', desc: 'Farmer notified' },
                    { label: 'Packed', desc: 'Ready for pickup' },
                    { label: 'Picked Up', desc: 'From origin farm' },
                    { label: 'In Transit', desc: 'On the way' },
                    { label: 'Delivered', desc: 'Received' },
                  ];
                  const isCancelled = order.status === 'CANCELLED' || order.status === 'FAILED';
                  const origin = order.origin || (order.items[0] ? {
                    farmName: order.items[0].farmName,
                    address: order.items[0].farmAddress,
                    farmerName: order.items[0].farmerName,
                    farmerPhone: order.items[0].farmerPhone,
                  } : null);

                  return (
                    <div key={order.id} className="border border-gray-200 rounded-2xl p-4 md:p-6 hover:border-primary/30 transition-colors bg-gray-50/60">
                      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 pb-4 border-b border-gray-200/80">
                        <div>
                          <p className="font-bold text-gray-900 text-lg">Order #{order.id.slice(-6).toUpperCase()}</p>
                          <p className="text-sm text-gray-500">
                            {new Date(order.createdAt).toLocaleString()} • ₹{Number(order.totalPrice || 0).toFixed(2)}
                            {order.paymentStatus && (
                              <span className="ml-2 text-xs font-semibold text-emerald-700">({order.paymentStatus})</span>
                            )}
                          </p>
                        </div>
                        <div className="mt-2 md:mt-0 flex items-center gap-2">
                          <span className={`px-3 py-1 rounded-full text-xs font-bold ${getOrderBadgeClasses(order.shipment?.status || order.status)}`}>
                            {(order.shipment?.status || order.status).replace('_', ' ')}
                          </span>
                        </div>
                      </div>

                      {/* 5-step visual Shipment Tracking Bar */}
                      {!isCancelled && (
                        <div className="mb-5 bg-white rounded-xl p-4 border border-gray-100">
                          <p className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-3 flex items-center gap-1.5">
                            <Truck className="w-3.5 h-3.5 text-emerald-600" /> Live Delivery Journey
                          </p>
                          <div className="grid grid-cols-5 gap-1 md:gap-2">
                            {steps.map((st, idx) => {
                              const done = idx <= stepIdx;
                              const active = idx === stepIdx;
                              return (
                                <div key={st.label} className="flex flex-col items-center text-center relative">
                                  {idx > 0 && (
                                    <div
                                      className={`absolute top-3.5 -left-1/2 w-full h-1 -z-0 ${
                                        idx <= stepIdx ? 'bg-emerald-500' : 'bg-gray-200'
                                      }`}
                                    />
                                  )}
                                  <div
                                    className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border-2 transition ${
                                      done
                                        ? active
                                          ? 'bg-emerald-600 border-emerald-600 text-white ring-4 ring-emerald-100'
                                          : 'bg-emerald-500 border-emerald-500 text-white'
                                        : 'bg-white border-gray-300 text-gray-400'
                                    }`}
                                  >
                                    {done ? <CheckCircle className="w-3.5 h-3.5" /> : idx + 1}
                                  </div>
                                  <span className={`mt-1.5 text-[11px] font-bold ${done ? 'text-emerald-800' : 'text-gray-400'}`}>
                                    {st.label}
                                  </span>
                                  <span className="hidden sm:block text-[10px] text-gray-400">{st.desc}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Origin / Delivery / Distributor Details */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
                        <div className="bg-white p-3.5 rounded-xl border border-gray-100">
                          <p className="text-[11px] font-bold uppercase text-amber-700 flex items-center gap-1 mb-1">
                            <MapPin className="w-3.5 h-3.5" /> Picked From (Farm)
                          </p>
                          <p className="text-sm font-bold text-gray-900">{origin?.farmName || 'Origin Farm'}</p>
                          <p className="text-xs text-gray-600">{origin?.address || 'Farm address'}</p>
                          {origin?.farmerName && (
                            <p className="text-xs text-gray-500 mt-1">Farmer: {origin.farmerName}</p>
                          )}
                          {origin?.farmerPhone && (
                            <p className="text-xs text-emerald-700 flex items-center gap-1 mt-0.5">
                              <Phone className="w-3 h-3" /> {origin.farmerPhone}
                            </p>
                          )}
                        </div>

                        <div className="bg-white p-3.5 rounded-xl border border-gray-100">
                          <p className="text-[11px] font-bold uppercase text-blue-700 flex items-center gap-1 mb-1">
                            <UserCheck className="w-3.5 h-3.5" /> Distributor / Carrier
                          </p>
                          {order.shipment?.distributor ? (
                            <>
                              <p className="text-sm font-bold text-gray-900">{order.shipment.distributor.name}</p>
                              {order.shipment.distributor.phone && (
                                <p className="text-xs text-blue-700 flex items-center gap-1 mt-0.5">
                                  <Phone className="w-3 h-3" /> {order.shipment.distributor.phone}
                                </p>
                              )}
                              <p className="text-xs text-gray-500 mt-1">
                                Current Location: <span className="font-semibold text-gray-800">{order.shipment.currentLocation || 'Origin Farm'}</span>
                              </p>
                            </>
                          ) : order.shipment?.status === 'ASSIGNED' ? (
                            <>
                              <p className="text-sm font-semibold text-amber-700">Awaiting distributor pickup</p>
                              <p className="text-xs text-gray-500 mt-1">Farmer packed your order and notified nearby distributors.</p>
                            </>
                          ) : (
                            <>
                              <p className="text-sm font-semibold text-gray-700">Being prepared by farmer</p>
                              <p className="text-xs text-gray-500 mt-1">Once packed, a distributor will claim & pick it up.</p>
                            </>
                          )}
                        </div>

                        <div className="bg-white p-3.5 rounded-xl border border-gray-100">
                          <p className="text-[11px] font-bold uppercase text-emerald-700 flex items-center gap-1 mb-1">
                            <Clock className="w-3.5 h-3.5" /> Delivery Destination
                          </p>
                          <p className="text-sm font-semibold text-gray-900">{order.shippingAddress}</p>
                          {order.shipment?.actualDelivery ? (
                            <p className="text-xs text-green-700 font-semibold mt-1">
                              Delivered on {new Date(order.shipment.actualDelivery).toLocaleString()}
                            </p>
                          ) : order.shipment?.estimatedDelivery ? (
                            <p className="text-xs text-gray-500 mt-1">
                              Estimated Arrival: {new Date(order.shipment.estimatedDelivery).toLocaleDateString()}
                            </p>
                          ) : (
                            <p className="text-xs text-gray-500 mt-1">ETA: 3–5 business days</p>
                          )}
                        </div>
                      </div>

                      {/* Ordered items with real / live camera photos */}
                      <div className="space-y-3">
                        {order.items.map((item: any, i: number) => (
                          <div key={i} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3.5 bg-white rounded-xl border border-gray-100">
                            <div className="flex items-center gap-3.5">
                              <img
                                src={getProductImageUrl({ name: item.name, cropType: item.cropType, image: item.image, imageUrl: item.imageUrl })}
                                alt={item.name}
                                className="w-16 h-16 rounded-lg object-cover bg-gray-100 flex-shrink-0"
                              />
                              <div>
                                <p className="font-bold text-gray-900">{item.name}</p>
                                <p className="text-sm text-gray-600">{item.farmName} • {item.quantity} kg • ₹{Number(item.price || 0).toFixed(2)}/kg</p>
                              </div>
                            </div>
                            <button
                              onClick={() => {
                                setShowMyOrdersModal(false);
                                handleViewTraceability(item.productId);
                              }}
                              className="bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 px-4 py-2 rounded-lg font-medium transition-colors flex items-center justify-center gap-2 text-sm whitespace-nowrap"
                            >
                              <Eye className="w-4 h-4" />
                              View Traceability & Certificate
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        </div>
      )}

      {/* Cart Slide-over */}
      <AnimatePresence>
        {showCart && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div 
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black bg-opacity-50" 
              onClick={() => setShowCart(false)}
            />
            <motion.div 
              initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="w-full max-w-md bg-white h-full shadow-2xl relative z-50 flex flex-col"
            >
              <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                <h2 className="text-2xl font-bold flex items-center"><ShoppingCart className="mr-2" /> Your Cart</h2>
                <button onClick={() => setShowCart(false)} className="text-gray-400 hover:text-gray-700">
                  <X className="w-6 h-6" />
                </button>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6">
                {cart.length === 0 ? (
                  <div className="text-center text-gray-500 mt-20">
                    <ShoppingCart className="w-16 h-16 mx-auto mb-4 opacity-30" />
                    <p>Your cart is empty.</p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {cart.map(item => (
                      <div key={item.id} className="flex items-center gap-4 border border-gray-100 p-4 rounded-xl shadow-sm">
                        <img
                          src={getProductImageUrl(item)}
                          alt={item.name}
                          className="w-16 h-16 rounded-lg object-cover bg-gray-100 flex-shrink-0"
                        />
                        <div className="flex-1">
                          <h4 className="font-bold text-gray-900">{item.name}</h4>
                          <p className="text-sm text-gray-500">₹{item.price} / kg</p>
                          <div className="flex items-center gap-2 mt-2">
                            <button onClick={() => updateCartQuantity(item.id, -1)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 font-bold hover:bg-gray-200">-</button>
                            <input
                              type="number"
                              min={1}
                              value={item.cartQuantity}
                              onChange={(e) => updateCartQuantity(item.id, Number(e.target.value), true)}
                              className="w-14 text-center border border-gray-200 rounded-lg py-1 font-semibold text-sm [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            <span className="text-xs font-semibold text-gray-500">kg</span>
                            <button onClick={() => updateCartQuantity(item.id, 1)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 font-bold hover:bg-gray-200">+</button>
                          </div>
                        </div>
                        <div className="text-right flex flex-col justify-between h-full">
                          <button onClick={() => removeFromCart(item.id)} className="text-red-400 hover:text-red-600 self-end mb-4"><X className="w-5 h-5"/></button>
                          <span className="font-bold text-primary">₹{(item.price * item.cartQuantity).toFixed(2)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              
              {cart.length > 0 && (
                <div className="p-6 bg-gray-50 border-t border-gray-100">
                  <div className="flex justify-between mb-2 text-gray-600">
                    <span>Subtotal</span>
                    <span>₹{cart.reduce((sum, item) => sum + (item.price * item.cartQuantity), 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between mb-4 text-gray-600">
                    <span>Platform Fee (5%)</span>
                    <span>₹{cart.reduce((sum, item) => sum + (item.price * item.cartQuantity * 0.05), 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between mb-6 text-xl font-bold">
                    <span>Total</span>
                    <span className="text-primary">₹{cart.reduce((sum, item) => sum + (item.price * item.cartQuantity * 1.05), 0).toFixed(2)}</span>
                  </div>
                  <button 
                    onClick={() => {
                      setSelectedProduct(null); // Ensure we are doing a cart checkout
                      setShowCheckoutModal(true);
                    }} 
                    className="w-full py-4 bg-accent text-white font-bold rounded-xl hover:bg-accent-dark transition-colors shadow-lg"
                  >
                    Proceed to Checkout
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Dummy Checkout Modal */}
      {showCheckoutModal && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4 backdrop-blur-sm" style={{ zIndex: 9999 }}>
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden"
          >
            <div className="bg-gradient-to-r from-gray-800 to-gray-900 p-6 text-white flex justify-between items-center">
              <h3 className="text-2xl font-bold flex items-center"><Shield className="mr-2" /> Secure Checkout</h3>
              <button onClick={() => setShowCheckoutModal(false)} className="text-gray-400 hover:text-white transition-colors"><X/></button>
            </div>
            
            <div className="p-8">
              <div className="space-y-4 mb-8">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Shipping Address</label>
                  <textarea rows={3} value={checkoutForm.address} onChange={e => setCheckoutForm({...checkoutForm, address: e.target.value})} className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none" placeholder="Enter your full shipping address..." required />
                </div>
              </div>

              <div className="border-t border-gray-200 pt-6">
                <div className="flex justify-between items-center mb-6">
                  <span className="text-gray-600 font-medium">Total Amount to Pay:</span>
                  <span className="text-3xl font-black text-gray-900">
                    ₹{selectedProduct 
                      ? (selectedProduct.price * 1.05 * orderQuantity).toFixed(2)
                      : cart.reduce((sum, item) => sum + (item.price * item.cartQuantity * 1.05), 0).toFixed(2)}
                  </span>
                </div>
                
                <button
                  onClick={processCheckout}
                  disabled={checkoutProcessing}
                  className={`w-full py-4 rounded-xl font-bold text-lg transition-all flex justify-center items-center gap-2 ${
                    checkoutProcessing 
                      ? 'bg-gray-400 text-white cursor-wait' 
                      : 'bg-green-600 hover:bg-green-700 text-white shadow-lg hover:shadow-xl transform hover:-translate-y-1'
                  }`}
                >
                  {checkoutProcessing ? (
                    <>
                      <div className="w-6 h-6 border-4 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Processing Payment...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-6 h-6" />
                      <span>Pay Securely</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* Footer CTA */}
      <section className="bg-accent text-white py-12">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-3xl font-bold mb-4">
            Want to sell your products directly?
          </h2>
          <p className="text-xl mb-6">
            Join our farmer community and reach customers nationwide
          </p>
          <button className="bg-white text-accent hover:bg-secondary-light px-8 py-4 rounded-xl font-bold text-lg transition-all transform hover:scale-105">
            Register as Farmer →
          </button>
        </div>
      </section>
      
      {/* macOS-style magnification dock */}
      {isAuthenticated && <MacDock items={dockItems} />}
      </div>
    </div>
  );
}
