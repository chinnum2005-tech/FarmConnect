import { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Camera, Upload, X, ZoomIn, Trash2, MapPin, Calendar, Tag, Grid, List, Store, ShoppingCart, Shield, MessageCircle, LogOut } from 'lucide-react';
import MacDock, { DockItem } from '../components/ui/MacDock';

interface CropPhoto {
  id: string;
  url: string;
  caption: string;
  cropName: string;
  stage: string;
  location: string;
  uploadedAt: Date;
  tags: string[];
}

// Authentic farm produce & harvest photographs bundled locally for reliable offline demos
const demoPhotos: CropPhoto[] = [
  {
    id: '1',
    url: '/images/products/wheat.jpg',
    caption: 'Organic Sharbati Wheat — Golden grain harvest batch',
    cropName: 'Sharbati Wheat',
    stage: 'HARVESTED',
    location: 'Block 1, Section A',
    uploadedAt: new Date(Date.now() - 2 * 86400000),
    tags: ['grains', 'wheat', 'organic'],
  },
  {
    id: '2',
    url: '/images/products/rice.jpg',
    caption: 'Export Quality Basmati Rice — Long-grain paddy lot',
    cropName: 'Basmati Rice',
    stage: 'HARVESTED',
    location: 'Block 3, Section B',
    uploadedAt: new Date(Date.now() - 3 * 86400000),
    tags: ['grains', 'rice', 'export-grade'],
  },
  {
    id: '3',
    url: '/images/products/maize.jpg',
    caption: 'Rajanukunte Sweet Corn / Maize — Fresh cob harvest',
    cropName: 'Sweet Maize',
    stage: 'READY_FOR_HARVEST',
    location: 'Block 2, North Plot',
    uploadedAt: new Date(Date.now() - 4 * 86400000),
    tags: ['grains', 'maize', 'fresh'],
  },
  {
    id: '4',
    url: '/images/products/tomato.jpg',
    caption: 'Vine-Ripened Organic Tomatoes — Morning harvest crate',
    cropName: 'Organic Tomato',
    stage: 'HARVESTED',
    location: 'Section B, Greenhouse',
    uploadedAt: new Date(Date.now() - 5 * 86400000),
    tags: ['vegetables', 'tomato', 'organic'],
  },
  {
    id: '5',
    url: '/images/products/potato.jpg',
    caption: 'Farm-Fresh Potatoes — Sorted Grade-A tubers',
    cropName: 'Organic Potato',
    stage: 'HARVESTED',
    location: 'Block 4, Loam Plot',
    uploadedAt: new Date(Date.now() - 6 * 86400000),
    tags: ['vegetables', 'potato', 'grade-a'],
  },
  {
    id: '6',
    url: '/images/products/onion.jpg',
    caption: 'Crisp Red Onions — Cured & ready for supply chain',
    cropName: 'Red Onion',
    stage: 'HARVESTED',
    location: 'Block 4, East Bed',
    uploadedAt: new Date(Date.now() - 7 * 86400000),
    tags: ['vegetables', 'onion', 'fresh'],
  },
  {
    id: '7',
    url: '/images/products/vegetables-mix.jpg',
    caption: 'Seasonal Mixed Vegetables — Carrots, spinach & peppers',
    cropName: 'Mixed Vegetables',
    stage: 'HARVESTED',
    location: 'Organic Market Garden',
    uploadedAt: new Date(Date.now() - 8 * 86400000),
    tags: ['vegetables', 'seasonal', 'organic'],
  },
  {
    id: '8',
    url: '/images/products/apple.jpg',
    caption: 'Crisp Red Orchard Apples — Handpicked harvest basket',
    cropName: 'Red Apple',
    stage: 'HARVESTED',
    location: 'Orchard Terrace 1',
    uploadedAt: new Date(Date.now() - 9 * 86400000),
    tags: ['fruits', 'apple', 'orchard'],
  },
  {
    id: '9',
    url: '/images/products/mango.jpg',
    caption: 'Golden Alphonso Mangoes — Naturally ripened batch',
    cropName: 'Alphonso Mango',
    stage: 'HARVESTED',
    location: 'South Orchard Block',
    uploadedAt: new Date(Date.now() - 10 * 86400000),
    tags: ['fruits', 'mango', 'premium'],
  },
  {
    id: '10',
    url: '/images/products/banana.jpg',
    caption: 'Organic Bananas — Sun-ripened plantation bunch',
    cropName: 'Organic Banana',
    stage: 'READY_FOR_HARVEST',
    location: 'Plantation Strip C',
    uploadedAt: new Date(Date.now() - 11 * 86400000),
    tags: ['fruits', 'banana', 'fresh'],
  },
  {
    id: '11',
    url: '/images/products/spices.jpg',
    caption: 'Organic Indian Spices — Turmeric, chili, cumin & cardamom',
    cropName: 'Organic Spices',
    stage: 'HARVESTED',
    location: 'Central Packing House',
    uploadedAt: new Date(Date.now() - 12 * 86400000),
    tags: ['spices', 'turmeric', 'organic'],
  },
  {
    id: '12',
    url: '/images/products/dairy-honey.jpg',
    caption: 'Raw Organic Honey & Fresh Farm Milk — Direct harvest',
    cropName: 'Honey & Dairy',
    stage: 'HARVESTED',
    location: 'Dairy & Apiary Unit',
    uploadedAt: new Date(Date.now() - 13 * 86400000),
    tags: ['honey', 'dairy', 'organic'],
  },
];

const stageColors: Record<string, string> = {
  GERMINATION: 'bg-green-100 text-green-700',
  VEGETATIVE: 'bg-emerald-100 text-emerald-700',
  FLOWERING: 'bg-yellow-100 text-yellow-700',
  MATURING: 'bg-amber-100 text-amber-700',
  READY_FOR_HARVEST: 'bg-green-600 text-white',
  HARVESTED: 'bg-gray-100 text-gray-700',
};

export default function FarmGallery() {
  const [photos, setPhotos] = useState<CropPhoto[]>(demoPhotos);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedPhoto, setSelectedPhoto] = useState<CropPhoto | null>(null);
  const [filterStage, setFilterStage] = useState('All');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const stages = ['All', ...Array.from(new Set(photos.map(p => p.stage)))];

  const filtered = filterStage === 'All' ? photos : photos.filter(p => p.stage === filterStage);

  const handleUpload = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const newPhoto: CropPhoto = {
        id: Date.now().toString(),
        url: e.target?.result as string,
        caption: file.name.replace(/\.[^/.]+$/, ''),
        cropName: 'My Crop',
        stage: 'VEGETATIVE',
        location: 'My Farm',
        uploadedAt: new Date(),
        tags: ['new'],
      };
      setPhotos(prev => [newPhoto, ...prev]);
    };
    reader.readAsDataURL(file);
  };

  const handleDelete = (id: string) => {
    setPhotos(prev => prev.filter(p => p.id !== id));
    if (selectedPhoto?.id === id) setSelectedPhoto(null);
  };

  const isAuthenticated = !!localStorage.getItem('user');

  const dockItems: DockItem[] = [
    { id: 'market',    icon: Store,         label: 'Marketplace',               gradient: 'linear-gradient(135deg,#06b6d4,#0e7490)',  onClick: () => window.location.href='/marketplace' },
    { id: 'orders',    icon: ShoppingCart,  label: 'My Orders',                  gradient: 'linear-gradient(135deg,#f59e0b,#d97706)',  onClick: () => window.location.href='/marketplace' },
    ...(JSON.parse(localStorage.getItem('user') || '{}')?.role === 'ADMIN'
      ? [{ id: 'blockchain', icon: Shield, label: 'Blockchain', gradient: 'linear-gradient(135deg,#8b5cf6,#6d28d9)', onClick: () => window.location.href='/blockchain' }]
      : []),
    { id: 'chatbot',   icon: MessageCircle, label: 'AgroBot AI',                gradient: 'linear-gradient(135deg,#3b82f6,#1d4ed8)',  onClick: () => window.location.href='/chatbot' },
    { id: 'gallery',   icon: Camera,        label: 'Farm Gallery', active: true, gradient: 'linear-gradient(135deg,#0ea5e9,#0369a1)',  onClick: () => window.location.href='/gallery' },
    { id: 'logout',    icon: LogOut,        label: 'Logout',                    gradient: 'linear-gradient(135deg,#ef4444,#b91c1c)',  onClick: () => { localStorage.removeItem('token'); localStorage.removeItem('user'); sessionStorage.clear(); window.location.href='/login'; } },
  ];

  return (
    <div className={`min-h-screen bg-gradient-to-br from-green-50 via-emerald-50 to-teal-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900 p-6 ${isAuthenticated ? 'pb-32' : ''}`}>
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8 bg-gradient-to-r from-emerald-600 to-teal-600 rounded-3xl p-8 text-white shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="p-4 bg-white/20 rounded-2xl">
                <Camera className="h-8 w-8 text-white" />
              </div>
              <div>
                <h1 className="text-3xl font-bold">📸 Farm Photo Gallery</h1>
                <p className="text-emerald-100 mt-1">Timestamped crop photos with GPS metadata</p>
              </div>
            </div>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-2 px-6 py-3 bg-white text-emerald-700 rounded-xl font-bold hover:bg-emerald-50 transition-colors shadow-lg"
            >
              <Upload className="h-5 w-5" />
              Upload Photo
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={e => e.target.files?.[0] && handleUpload(e.target.files[0])}
            />
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-4 mt-6">
            {[
              { label: 'Total Photos', value: photos.length },
              { label: 'Crops Documented', value: new Set(photos.map(p => p.cropName)).size },
              { label: 'This Month', value: photos.filter(p => Date.now() - p.uploadedAt.getTime() < 30 * 86400000).length },
            ].map((stat, i) => (
              <div key={i} className="bg-white/20 backdrop-blur-sm rounded-xl p-3 text-center">
                <p className="text-2xl font-bold text-white">{stat.value}</p>
                <p className="text-emerald-100 text-sm">{stat.label}</p>
              </div>
            ))}
          </div>
        </motion.div>

        {/* Controls */}
        <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            {stages.map(stage => (
              <button
                key={stage}
                onClick={() => setFilterStage(stage)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
                  filterStage === stage
                    ? 'bg-emerald-600 text-white shadow-md'
                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-gray-700 hover:border-emerald-300'
                }`}
              >
                {stage === 'All' ? '🌿 All Photos' : stage.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setViewMode('grid')}
              className={`p-2 rounded-lg transition-colors ${viewMode === 'grid' ? 'bg-emerald-100 text-emerald-600' : 'text-gray-400 hover:text-gray-600'}`}
            >
              <Grid className="h-5 w-5" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`p-2 rounded-lg transition-colors ${viewMode === 'list' ? 'bg-emerald-100 text-emerald-600' : 'text-gray-400 hover:text-gray-600'}`}
            >
              <List className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Photo Grid */}
        <div className={`${viewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6' : 'space-y-4'}`}>
          {filtered.map((photo, index) => (
            <motion.div
              key={photo.id}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: index * 0.05 }}
              className={`bg-white dark:bg-gray-800 rounded-2xl shadow-lg overflow-hidden hover:shadow-xl transition-all group ${viewMode === 'list' ? 'flex items-center gap-4 p-4' : ''}`}
            >
              <div className={`relative overflow-hidden ${viewMode === 'grid' ? 'h-52' : 'w-28 h-24 flex-shrink-0 rounded-xl'}`}>
                <img
                  src={photo.url}
                  alt={photo.caption}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  crossOrigin="anonymous"
                />
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-all flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100">
                  <button
                    onClick={() => setSelectedPhoto(photo)}
                    className="p-2 bg-white/90 rounded-lg hover:bg-white transition-colors"
                  >
                    <ZoomIn className="h-4 w-4 text-gray-700" />
                  </button>
                  <button
                    onClick={() => handleDelete(photo.id)}
                    className="p-2 bg-red-500/90 rounded-lg hover:bg-red-500 transition-colors"
                  >
                    <Trash2 className="h-4 w-4 text-white" />
                  </button>
                </div>
                <span className={`absolute top-2 left-2 px-2 py-0.5 rounded-lg text-xs font-semibold ${stageColors[photo.stage] || 'bg-gray-100 text-gray-700'}`}>
                  {photo.stage.replace(/_/g, ' ')}
                </span>
              </div>

              <div className={viewMode === 'grid' ? 'p-4' : 'flex-1 min-w-0'}>
                <h3 className="font-bold text-gray-900 dark:text-white text-sm truncate">{photo.caption}</h3>
                <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 mt-1">
                  <MapPin className="h-3 w-3" />
                  <span>{photo.location}</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                  <Calendar className="h-3 w-3" />
                  <span>{photo.uploadedAt.toLocaleDateString()}</span>
                </div>
                <div className="flex flex-wrap gap-1 mt-2">
                  {photo.tags.slice(0, 3).map(tag => (
                    <span key={tag} className="flex items-center gap-1 px-2 py-0.5 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 rounded-full text-xs">
                      <Tag className="h-2.5 w-2.5" />
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        {filtered.length === 0 && (
          <div className="text-center py-20 text-gray-400">
            <Camera className="h-16 w-16 mx-auto mb-4 opacity-30" />
            <p className="text-lg font-medium">No photos yet</p>
            <p className="text-sm mt-2">Upload your first crop photo to get started</p>
          </div>
        )}
      </div>

      {/* Lightbox Modal */}
      <AnimatePresence>
        {selectedPhoto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4"
            onClick={() => setSelectedPhoto(null)}
          >
            <motion.div
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.9 }}
              className="max-w-3xl w-full bg-white dark:bg-gray-900 rounded-3xl overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <img
                src={selectedPhoto.url}
                alt={selectedPhoto.caption}
                className="w-full max-h-[60vh] object-cover"
                crossOrigin="anonymous"
              />
              <div className="p-6">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-xl font-bold text-gray-900 dark:text-white">{selectedPhoto.caption}</h3>
                    <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">{selectedPhoto.cropName}</p>
                  </div>
                  <button onClick={() => setSelectedPhoto(null)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl transition-colors">
                    <X className="h-5 w-5 text-gray-500" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-4 mt-4 text-sm">
                  <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400">
                    <MapPin className="h-4 w-4" /> {selectedPhoto.location}
                  </div>
                  <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400">
                    <Calendar className="h-4 w-4" /> {selectedPhoto.uploadedAt.toLocaleString()}
                  </div>
                </div>
                <div className="flex gap-2 mt-3 flex-wrap">
                  {selectedPhoto.tags.map(tag => (
                    <span key={tag} className="px-3 py-1 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 rounded-full text-xs font-medium">
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      
      {/* macOS-style magnification dock */}
      {isAuthenticated && <MacDock items={dockItems} />}
    </div>
  );
}
