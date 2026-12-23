import { Response } from 'express';
import prisma from '../database/prisma';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { generateQRCode } from '../services/qrService';

// Helper function to get default market price per kg
export function getDefaultCropPrice(cropType: string, name: string): number {
  const n = (name || '').toLowerCase();
  if (n.includes('tomato')) return 40;
  if (n.includes('potato')) return 30;
  if (n.includes('onion')) return 35;
  if (n.includes('wheat')) return 45;
  if (n.includes('rice') || n.includes('basmati')) return 65;
  if (n.includes('corn') || n.includes('maize')) return 30;
  if (n.includes('apple')) return 120;
  if (n.includes('mango')) return 150;
  if (n.includes('spice') || n.includes('chili') || n.includes('turmeric')) return 180;
  if (cropType === 'WHEAT') return 45;
  if (cropType === 'RICE') return 60;
  if (cropType === 'CORN') return 30;
  if (cropType === 'SOYBEANS') return 55;
  if (cropType === 'BARLEY') return 40;
  return 50;
}

// Helper function to get emoji for crop type and name
export function getEmojiForCrop(cropType: string, name?: string): string {
  const n = (name || '').toLowerCase();
  if (n.includes('tomato')) return '🍅';
  if (n.includes('potato')) return '🥔';
  if (n.includes('onion')) return '🧅';
  if (n.includes('apple')) return '🍎';
  if (n.includes('mango')) return '🥭';
  if (n.includes('banana')) return '🍌';
  if (n.includes('orange')) return '🍊';
  if (n.includes('carrot')) return '🥕';
  if (n.includes('chili') || n.includes('pepper')) return '🌶️';
  if (n.includes('corn') || n.includes('maize')) return '🌽';
  if (n.includes('rice') || n.includes('basmati') || n.includes('paddy')) return '🌾';
  if (n.includes('wheat')) return '🌾';
  if (n.includes('honey')) return '🍯';
  if (n.includes('milk') || n.includes('dairy')) return '🥛';

  const emojis: Record<string, string> = {
    RICE: '🌾',
    WHEAT: '🌾',
    CORN: '🌽',
    SOYBEANS: '🫘',
    BARLEY: '🌾',
    OATS: '🌾',
    CANOLA: '🌻',
    SORGHUM: '🌾',
    OTHER: '🥬',
  };
  return emojis[cropType] || '🥬';
}

// Validate incoming crop/product image URLs (supports compressed camera data URLs, local paths, or https)
export function sanitizeImageUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed.length > 3_000_000) return undefined;
  if (
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/jpg;base64,') ||
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/webp;base64,') ||
    trimmed.startsWith('/images/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  ) {
    return trimmed;
  }
  return undefined;
}

// Ensure an active Product listing exists for any harvested crop (and keep photo/price/qty in sync)
export async function ensureProductForHarvestedCrop(
  cropId: string,
  overrides?: { price?: number; quantity?: number; imageUrl?: string | null; name?: string }
) {
  try {
    const crop = await prisma.crop.findUnique({
      where: { id: cropId },
      include: {
        farm: {
          include: {
            user: true,
          }
        },
        products: {
          where: { status: 'ACTIVE' }
        }
      }
    });

    if (!crop || crop.growthStage !== 'HARVESTED') return null;

    const cleanOverrideImage = sanitizeImageUrl(overrides?.imageUrl);
    const resolvedImageUrl =
      cleanOverrideImage !== undefined ? cleanOverrideImage : (crop.imageUrl || null);

    if (crop.products && crop.products.length > 0) {
      const existing = crop.products[0];
      const patch: any = {};
      if (overrides?.price && Number(overrides.price) > 0) {
        patch.price = Number(overrides.price);
      }
      if (overrides?.quantity && Number(overrides.quantity) > 0) {
        patch.quantity = Number(overrides.quantity);
      }
      if (overrides?.name && overrides.name.trim()) {
        patch.name = overrides.name.trim();
      }
      if (resolvedImageUrl && resolvedImageUrl !== existing.imageUrl) {
        patch.imageUrl = resolvedImageUrl;
      }
      if (Object.keys(patch).length > 0) {
        const updated = await prisma.product.update({
          where: { id: existing.id },
          data: patch,
        });
        invalidateProductsCache();
        return updated;
      }
      return existing;
    }

    const defaultPrice =
      overrides?.price && Number(overrides.price) > 0
        ? Number(overrides.price)
        : getDefaultCropPrice(crop.type, crop.name);
    const quantity =
      overrides?.quantity && Number(overrides.quantity) > 0
        ? Number(overrides.quantity)
        : (crop.actualYield || crop.estimatedYield || 100);
    const sku = `PROD-${crop.id.slice(-6).toUpperCase()}-${Date.now().toString(36).slice(-4)}`;

    const product = await prisma.product.create({
      data: {
        name: overrides?.name?.trim() || crop.name,
        sku,
        cropId: crop.id,
        quantity: Number(quantity) || 100,
        price: defaultPrice,
        rating: 5.0,
        packagingDate: new Date(),
        batchNumber: crop.qrCode || `BATCH-${crop.id.slice(0, 8).toUpperCase()}`,
        storageLocation: (crop.farm?.location as any)?.address || 'Farm Warehouse',
        imageUrl: resolvedImageUrl,
        status: 'ACTIVE',
      }
    });

    invalidateProductsCache();
    return product;
  } catch (err: any) {
    console.error(`Failed to auto-provision product for crop ${cropId}:`, err);
    return null;
  }
}

// Short-TTL in-memory cache for consumer marketplace listing (invalidated on product creation/sync)
let _productsCache: { data: any[]; expiresAt: number } | null = null;
const PRODUCTS_CACHE_TTL_MS = 10_000;

export function invalidateProductsCache() {
  _productsCache = null;
}

// Get all products (for consumer marketplace)
export const getAllProducts = async (req: AuthRequest, res: Response) => {
  try {
    // Serve fast from short-TTL cache unless caller explicitly requests fresh bypass
    if (req.query.fresh !== 'true' && _productsCache && Date.now() < _productsCache.expiresAt) {
      return res.json({
        success: true,
        data: _productsCache.data,
      });
    }

    // 1. Auto-sync ONLY harvested crops that do NOT yet have an active Product (eliminates N+1 loop!)
    const unsyncedHarvestedCrops = await prisma.crop.findMany({
      where: {
        growthStage: 'HARVESTED',
        products: {
          none: {
            status: 'ACTIVE',
          },
        },
      },
      select: { id: true },
    });

    if (unsyncedHarvestedCrops.length > 0) {
      await Promise.all(
        unsyncedHarvestedCrops.map((crop) => ensureProductForHarvestedCrop(crop.id))
      );
    }

    // 2. Fetch all active products with minimal projection (avoids loading unused user/farm fields)
    const products = await prisma.product.findMany({
      where: {
        status: 'ACTIVE',
      },
      select: {
        id: true,
        name: true,
        cropId: true,
        quantity: true,
        price: true,
        rating: true,
        batchNumber: true,
        storageLocation: true,
        imageUrl: true,
        createdAt: true,
        updatedAt: true,
        crop: {
          select: {
            type: true,
            imageUrl: true,
            farm: {
              select: {
                id: true,
                name: true,
                userId: true,
                certification: true,
                user: {
                  select: {
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    // Group products across multiple farmers by normalized crop/product name
    // so e.g. Farmer 1 (100kg) + Farmer 2 (80kg) pool into 180kg combined availability.
    const grouped = new Map<string, any[]>();
    for (const product of products) {
      const key = (product.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(product);
    }

    const formattedProducts = Array.from(grouped.values()).map((group) => {
      // Strict FIFO supplier ordering: in-stock batches sorted oldest-listed first (first-in, first-out)
      const sorted = [...group].sort((a, b) => {
        const aInStock = (a.quantity || 0) > 0 ? 0 : 1;
        const bInStock = (b.quantity || 0) > 0 ? 0 : 1;
        if (aInStock !== bInStock) return aInStock - bInStock;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });

      const primary = sorted[0];
      const totalAvailable = parseFloat(
        group.reduce((sum, p) => sum + Math.max(0, Number(p.quantity) || 0), 0).toFixed(2)
      );

      // Prefer a real farmer camera photo if any supplier uploaded one
      const livePhotoProd = group.find((p) => {
        const img = p.imageUrl || p.crop?.imageUrl || '';
        return typeof img === 'string' && img.startsWith('data:image/');
      });
      const resolvedImageUrl =
        (livePhotoProd ? (livePhotoProd.imageUrl || livePhotoProd.crop?.imageUrl) : null) ||
        primary.imageUrl ||
        primary.crop?.imageUrl ||
        null;

      const distinctFarmIds = new Set(
        group.map((p) => p.crop?.farm?.id || p.crop?.farm?.userId || p.id)
      );
      const farmCount = distinctFarmIds.size;
      const farmerFirstName = primary.crop?.farm?.user?.firstName || 'Local';
      const farmerLastName = primary.crop?.farm?.user?.lastName || 'Farmer';
      const displayFarmName = farmCount > 1
        ? `${farmCount} Verified Farms`
        : `${farmerFirstName} ${farmerLastName}'s Farm`;

      const latestUpdated = group.reduce((latest, p) => {
        const t = new Date(p.updatedAt).getTime();
        return t > latest ? t : latest;
      }, 0);

      return {
        id: primary.id,
        cropId: primary.cropId,
        name: primary.name,
        farmName: displayFarmName,
        farmCount,
        price: primary.price,
        unit: `1 kg`,
        availableQuantity: totalAvailable,
        isLowStock: totalAvailable > 0 && totalAvailable < 5,
        isOutOfStock: totalAvailable <= 0,
        rating: primary.rating,
        image: resolvedImageUrl || getEmojiForCrop(primary.crop?.type || 'OTHER', primary.name),
        imageUrl: resolvedImageUrl,
        certified: group.some((p) => Boolean(p.crop?.farm?.certification)),
        location: farmCount > 1 ? 'Multiple Farms' : (primary.storageLocation || 'Available now'),
        cropType: primary.crop?.type || 'OTHER',
        batchNumber: primary.batchNumber,
        updatedAt: new Date(latestUpdated || Date.now()).toISOString(),
        suppliers: sorted.map((p) => ({
          productId: p.id,
          farmName: p.crop?.farm?.name || `${p.crop?.farm?.user?.firstName || 'Local'}'s Farm`,
          price: p.price,
          availableQuantity: Math.max(0, Number(p.quantity) || 0),
        })),
      };
    });

    // Always sort in-stock products first and push out-of-stock products to the bottom
    formattedProducts.sort((a, b) => {
      if (a.isOutOfStock !== b.isOutOfStock) return a.isOutOfStock ? 1 : -1;
      if (a.isLowStock !== b.isLowStock) return a.isLowStock ? -1 : 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

    // Cache formatted marketplace payload for 10s so concurrent consumer loads return instantly
    _productsCache = {
      data: formattedProducts,
      expiresAt: Date.now() + PRODUCTS_CACHE_TTL_MS,
    };

    res.json({
      success: true,
      data: formattedProducts,
    });
  } catch (error) {
    console.error('Failed to fetch products:', error);
    throw new AppError('Failed to fetch products', 500);
  }
};

// Create a new product (from harvested crop)
export const createProduct = async (req: AuthRequest, res: Response) => {
  try {
    const { name, cropId, quantity, batchNumber, expiryDate, storageLocation, price, imageUrl } = req.body;
    const cleanImageUrl = sanitizeImageUrl(imageUrl);

    // Verify crop belongs to user
    const crop = await prisma.crop.findUnique({
      where: { id: cropId },
      include: { farm: true }
    });

    if (!crop) {
      throw new AppError('Crop not found', 404);
    }

    if (crop.farm.userId !== req.user?.id) {
      throw new AppError('Unauthorized to create product from this crop', 403);
    }

    // Generate SKU
    const sku = `PROD-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    // Generate verification URL for QR code
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const verificationUrl = `${frontendUrl}/verify/${cropId}`;

    // Generate QR code as base64
    const qrCode = await generateQRCode(verificationUrl, {
      width: 400,
      margin: 2,
      errorCorrectionLevel: 'H',
    });

    const product = await prisma.product.create({
      data: {
        name,
        sku,
        cropId,
        quantity,
        price: price ? parseFloat(price) : 0.0,
        rating: 5.0, // default rating for new products
        packagingDate: new Date(),
        expiryDate: expiryDate ? new Date(expiryDate) : null,
        batchNumber,
        storageLocation,
        imageUrl: cleanImageUrl ?? crop.imageUrl ?? null,
        status: 'ACTIVE',
        // Store QR code in metadata (you can add this field to schema if needed)
      },
      include: {
        crop: true
      }
    });

    invalidateProductsCache();

    res.status(201).json({
      success: true,
      message: 'Product created with QR code',
      data: {
        ...product,
        qrCode,
        verificationUrl,
      },
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Failed to create product', 500);
  }
};

// Get farmer's products
export const getMyProducts = async (req: AuthRequest, res: Response) => {
  try {
    const products = await prisma.product.findMany({
      where: {
        crop: {
          farm: {
            userId: req.user?.id
          }
        }
      },
      include: {
        crop: {
          include: {
            farm: true
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    res.json({
      success: true,
      data: products,
    });
  } catch (error) {
    throw new AppError('Failed to fetch your products', 500);
  }
};
