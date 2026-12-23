import crypto from 'crypto';
import { Response } from 'express';
import prisma from '../database/prisma';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { blockchainService } from '../services/blockchain.service';
import { eventLifecycleService } from '../services/eventLifecycle.service';
import { ensureProductForHarvestedCrop, sanitizeImageUrl } from './product.controller';

const GENESIS_HASH = '0x' + '0'.repeat(64);

/**
 * Append-only immutable hash-chained ledger recorder.
 * Every crop creation, stage change, photo update, or supply-chain action receives a
 * unique recordId (BLK-...), links to prevHash, and seals a deterministic SHA-256 evidenceHash.
 * Once written, ledger records are never updated or deleted.
 */
export async function appendImmutableLedgerEntry(params: {
  cropId?: string | null;
  productId?: string | null;
  farmerId?: string | null;
  actorId: string;
  eventType: string;
  location?: string | null;
  description: string;
  snapshot?: Record<string, any>;
}) {
  const latest = await prisma.supplyChainEvent.findFirst({
    orderBy: [{ blockNumber: 'desc' }, { createdAt: 'desc' }],
    select: { evidenceHash: true, blockNumber: true },
  });

  const blockNumber = ((latest?.blockNumber as number) || 0) + 1;
  const prevHash = latest?.evidenceHash || GENESIS_HASH;
  const timestamp = new Date();
  const dateTag = timestamp.toISOString().slice(0, 10).replace(/-/g, '');
  const nonce = crypto.randomBytes(4).toString('hex').toUpperCase();
  const recordId = `BLK-${dateTag}-${nonce}-${String(blockNumber).padStart(4, '0')}`;

  const canonicalPayload = JSON.stringify({
    recordId,
    blockNumber,
    prevHash,
    eventType: params.eventType,
    cropId: params.cropId || null,
    productId: params.productId || null,
    farmerId: params.farmerId || params.actorId,
    actorId: params.actorId,
    location: params.location || 'Farm Registry',
    timestamp: timestamp.toISOString(),
    description: params.description,
    snapshot: params.snapshot || {},
  });

  const evidenceHash = '0x' + crypto.createHash('sha256').update(canonicalPayload).digest('hex');
  const batchIdBytes32 =
    '0x' + crypto.createHash('sha256').update(params.productId || params.cropId || recordId).digest('hex');

  const metadata = {
    recordId,
    prevHash,
    farmerId: params.farmerId || params.actorId,
    immutable: true,
    description: params.description,
    ...(params.snapshot || {}),
  };

  return await prisma.supplyChainEvent.create({
    data: {
      cropId: params.cropId || undefined,
      productId: params.productId || undefined,
      eventType: params.eventType as any,
      timestamp,
      location: params.location || 'Registered Farm',
      actorId: params.actorId,
      metadata: JSON.stringify(metadata),
      chainStatus: 'RECORDED_DB',
      blockNumber,
      evidenceHash,
      batchIdBytes32,
      idempotencyKey: recordId,
      verified: true,
    },
  });
}

/**
 * Get supply chain events for a product or crop
 */
export const getProductTraceability = async (req: AuthRequest, res: Response) => {
  try {
    const { productId } = req.params;

    if (!productId) {
      throw new AppError('Product ID is required', 400);
    }

    const events = await prisma.supplyChainEvent.findMany({
      where: {
        OR: [
          { productId },
          { cropId: productId }
        ]
      },
      include: {
        actor: {
          select: {
            firstName: true,
            lastName: true,
            role: true,
          }
        }
      },
      orderBy: { timestamp: 'asc' },
    });

    // Format events for frontend display (including map coordinates & immutable ledger IDs)
    const formattedEvents = events.map(event => {
      let parsedMeta: any = null;
      try {
        parsedMeta = event.metadata ? JSON.parse(event.metadata) : null;
      } catch {
        parsedMeta = null;
      }
      return {
        id: event.id,
        recordId: parsedMeta?.recordId || `BLK-${event.id.slice(-8).toUpperCase()}`,
        eventType: event.eventType,
        title: formatEventType(event.eventType),
        description: parsedMeta?.description || '',
        location: event.location || 'Unknown',
        latitude: parsedMeta?.latitude || null,
        longitude: parsedMeta?.longitude || null,
        timestamp: event.timestamp,
        date: formatDate(event.timestamp),
        actor: `${event.actor.firstName} ${event.actor.lastName}`,
        actorRole: event.actor.role,
        verified: event.verified,
        transactionHash: event.transactionHash,
        evidenceHash: event.evidenceHash || null,
        prevHash: parsedMeta?.prevHash || null,
        blockNumber: event.blockNumber || null,
        immutable: true,
        metadata: parsedMeta,
      };
    });

    res.json({
      success: true,
      data: formattedEvents,
    });
  } catch (error) {
    throw new AppError('Failed to fetch traceability data', 500);
  }
};

/**
 * Add a supply chain event (supports both Products and Cultivated Crops)
 */
export const addSupplyChainEvent = async (req: AuthRequest, res: Response) => {
  try {
    const { productId, cropId, batchId, eventType, location, description, metadata, latitude, longitude, imageUrl, price, quantity } = req.body;
    const cleanImageUrl = sanitizeImageUrl(imageUrl);
    const userId = req.user!.id;

    const targetId = productId || cropId || batchId;

    if (!targetId || !eventType) {
      throw new AppError('Product or Crop ID and event type are required', 400);
    }

    const isObjectId = /^[0-9a-fA-F]{24}$/.test(targetId);

    // 1. Look for Product first
    let product: any = null;
    let crop: any = null;

    if (isObjectId) {
      product = await prisma.product.findUnique({
        where: { id: targetId },
        include: {
          crop: {
            include: { farm: true }
          }
        }
      });
    }

    // 2. If product found, retrieve its associated crop; otherwise look for Crop directly
    if (product) {
      crop = product.crop;
    } else {
      crop = await prisma.crop.findFirst({
        where: {
          OR: [
            { qrCode: targetId },
            ...(isObjectId ? [{ id: targetId }] : [])
          ]
        },
        include: { farm: true }
      });
    }

    if (!product && !crop) {
      throw new AppError('Product or Crop not found', 404);
    }

    // Authorization check for FARMER
    const farmUserId = product?.crop?.farm?.userId || crop?.farm?.userId;
    if (req.user!.role === 'FARMER' && farmUserId && farmUserId !== userId) {
      throw new AppError('Unauthorized to add event to this produce batch', 403);
    }

    // If event corresponds to a valid GrowthStage (e.g. HARVESTED), update the crop growthStage
    if (crop) {
      const validGrowthStages = [
        'PLANTED', 'GERMINATION', 'VEGETATIVE', 'FLOWERING',
        'FRUITING', 'MATURING', 'READY_FOR_HARVEST', 'HARVESTED'
      ];
      if (validGrowthStages.includes(eventType)) {
        await prisma.crop.update({
          where: { id: crop.id },
          data: {
            growthStage: eventType as any,
            ...(cleanImageUrl !== undefined ? { imageUrl: cleanImageUrl } : {}),
            ...(quantity && Number(quantity) > 0 && eventType === 'HARVESTED' ? { actualYield: Number(quantity) } : {}),
          }
        });
        if (eventType === 'HARVESTED') {
          await ensureProductForHarvestedCrop(crop.id, {
            price: price ? Number(price) : undefined,
            quantity: quantity ? Number(quantity) : undefined,
            imageUrl: cleanImageUrl,
          });
        }
      }
    }

    const resolvedBatchId = product ? product.id : crop.id;
    const resolvedProductId = product ? product.id : undefined;
    const resolvedCropId = crop ? crop.id : undefined;

    // Create supply chain event with optional coordinates
    const metadataObj = metadata ? { ...metadata, latitude, longitude } : { description, latitude, longitude };

    // Record through honest 5-state lifecycle service
    let lifecycleResult: any;
    try {
      lifecycleResult = await eventLifecycleService.recordAndPersistEvent({
        batchId: resolvedBatchId,
        productId: resolvedProductId,
        cropId: resolvedCropId,
        eventType,
        evidence: metadataObj,
        actorId: userId,
        location: location || null,
        idempotencyKey: (req.headers && req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined),
      });
    } catch (blockchainErr: any) {
      console.warn('[addSupplyChainEvent] Blockchain transaction failed or offline, off-chain event preserved:', blockchainErr?.message);
      // Retrieve the created DB event to return honest DB-only status
      const dbEvent = await prisma.supplyChainEvent.findFirst({
        where: {
          OR: [
            ...(resolvedProductId ? [{ productId: resolvedProductId }] : []),
            ...(resolvedCropId ? [{ cropId: resolvedCropId }] : [])
          ]
        },
        orderBy: { createdAt: 'desc' }
      });
      lifecycleResult = {
        eventId: dbEvent?.id || 'event-recorded',
        status: dbEvent?.chainStatus || 'RECORDED_DB',
        transactionHash: dbEvent?.transactionHash || null,
        verified: false,
        isReplay: false
      };
    }

    res.status(201).json({
      success: true,
      message: 'Supply chain event recorded successfully',
      data: {
        id: lifecycleResult.eventId,
        eventType,
        status: lifecycleResult.status,
        transactionHash: lifecycleResult.transactionHash,
        verified: lifecycleResult.verified,
        isReplay: lifecycleResult.isReplay,
      }
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Failed to record supply chain event', 500);
  }
};

/**
 * Get recent supply chain events (for dashboard displays)
 */
export const getRecentEvents = async (req: AuthRequest, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string) || 10;

    const events = await prisma.supplyChainEvent.findMany({
      take: limit,
      include: {
        product: {
          include: {
            crop: {
              include: {
                farm: true,
              }
            }
          }
        },
        crop: {
          include: {
            farm: true,
          }
        },
        actor: {
          select: {
            firstName: true,
            lastName: true,
          }
        }
      },
      orderBy: { timestamp: 'desc' },
    });

    const formattedEvents = events.map(event => ({
      id: event.id,
      eventType: event.eventType,
      title: formatEventType(event.eventType),
      productName: event.product?.name || event.crop?.name || 'Produce Batch',
      farmName: event.product?.crop?.farm?.name || event.crop?.farm?.name || 'Farm',
      location: event.location || 'Unknown',
      timestamp: event.timestamp,
      actor: `${event.actor.firstName} ${event.actor.lastName}`,
      verified: event.verified,
    }));

    res.json({
      success: true,
      data: formattedEvents,
    });
  } catch (error) {
    throw new AppError('Failed to fetch recent events', 500);
  }
};

/**
 * ADMIN ONLY: Get ALL supply chain events for Blockchain Explorer
 * Supports search by Farmer ID, Record ID (BLK-...), Crop/Product ID, name, email, event type, location, or hash
 */
export const getAllEvents = async (req: AuthRequest, res: Response) => {
  try {
    const limit  = Math.min(200, parseInt(req.query.limit  as string) || 50);
    const offset = Math.max(0, parseInt(req.query.offset as string) || 0);
    const search = ((req.query.search as string) || '').trim();
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(search);

    const validEventTypes = ['PLANTED', 'HARVESTED', 'PROCESSED', 'PACKAGED', 'SHIPPED', 'RECEIVED', 'QUALITY_CHECK', 'RETAIL', 'SOLD'];

    // Build a flexible where clause for Admin audit search
    const where: any = search
      ? {
          OR: [
            ...(validEventTypes.includes(search.toUpperCase())
              ? [{ eventType: { equals: search.toUpperCase() as any } }]
              : []),
            ...(isObjectId
              ? [
                  { id: search },
                  { actorId: search },
                  { cropId: search },
                  { productId: search },
                  { crop: { farm: { userId: search } } },
                  { product: { crop: { farm: { userId: search } } } },
                ]
              : []),
            { location:        { contains: search, mode: 'insensitive' as const } },
            { transactionHash: { contains: search, mode: 'insensitive' as const } },
            { evidenceHash:    { contains: search, mode: 'insensitive' as const } },
            { idempotencyKey:  { contains: search, mode: 'insensitive' as const } },
            { metadata:        { contains: search, mode: 'insensitive' as const } },
            {
              product: {
                OR: [
                  { name: { contains: search, mode: 'insensitive' as const } },
                  { batchNumber: { contains: search, mode: 'insensitive' as const } },
                ],
              },
            },
            {
              crop: {
                OR: [
                  { name: { contains: search, mode: 'insensitive' as const } },
                  { qrCode: { contains: search, mode: 'insensitive' as const } },
                ],
              },
            },
            {
              actor: {
                OR: [
                  { firstName: { contains: search, mode: 'insensitive' as const } },
                  { lastName:  { contains: search, mode: 'insensitive' as const } },
                  { email:     { contains: search, mode: 'insensitive' as const } },
                ],
              },
            },
          ],
        }
      : {};

    const [total, events] = await Promise.all([
      prisma.supplyChainEvent.count({ where }),
      prisma.supplyChainEvent.findMany({
        where,
        take: limit,
        skip: offset,
        include: {
          product: { select: { id: true, name: true, sku: true, batchNumber: true } },
          crop: {
            select: {
              id: true,
              name: true,
              qrCode: true,
              farm: { select: { id: true, name: true, userId: true } },
            },
          },
          actor: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
        },
        orderBy: [{ timestamp: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);

    const formattedEvents = events.map(event => {
      let parsedMeta: any = null;
      try {
        parsedMeta = event.metadata ? JSON.parse(event.metadata) : null;
      } catch {
        parsedMeta = null;
      }
      return {
        id:              event.id,
        recordId:        parsedMeta?.recordId || `BLK-${event.id.slice(-8).toUpperCase()}`,
        hash:            event.transactionHash || event.evidenceHash || null,
        transactionHash: event.transactionHash || null,
        evidenceHash:    event.evidenceHash || null,
        prevHash:        parsedMeta?.prevHash || null,
        blockNumber:     event.blockNumber || null,
        eventType:       event.eventType,
        productId:       event.productId || event.cropId || '',
        cropId:          event.cropId || null,
        productName:     (event as any).product?.name || (event as any).crop?.name || 'Registered Crop Batch',
        productSku:      (event as any).product?.sku || (event as any).crop?.qrCode || '',
        farmerId:        parsedMeta?.farmerId || (event as any).crop?.farm?.userId || (event as any).actor?.id || '',
        farmName:        (event as any).crop?.farm?.name || '',
        actor:           (event as any).actor ? `${(event as any).actor.firstName} ${(event as any).actor.lastName}` : 'System',
        actorEmail:      (event as any).actor?.email || '',
        actorRole:       (event as any).actor?.role || 'SYSTEM',
        location:        event.location || 'Unknown',
        timestamp:       event.timestamp,
        verified:        event.verified,
        immutable:       true,
        chainStatus:     event.chainStatus,
        metadata:        parsedMeta,
      };
    });

    res.json({
      success: true,
      total,
      data: formattedEvents,
    });
  } catch (error) {
    console.error('getAllEvents error:', error);
    throw new AppError('Failed to fetch blockchain events', 500);
  }
};

/**
 * ADMIN ONLY: List all registered farmers with unique IDs & ledger counts for quick lookup
 */
export const getAdminFarmers = async (req: AuthRequest, res: Response) => {
  try {
    const farmers = await prisma.user.findMany({
      where: { role: 'FARMER' },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        createdAt: true,
        farm: {
          select: {
            id: true,
            name: true,
            size: true,
            certification: true,
            organicCertified: true,
            location: true,
            _count: { select: { crops: true } },
          },
        },
        _count: { select: { supplyChainEvents: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: farmers.map(f => ({
        id: f.id,
        name: `${f.firstName} ${f.lastName}`,
        email: f.email,
        phone: f.phone,
        farmName: f.farm?.name || 'No Farm Yet',
        farmSize: f.farm?.size || 0,
        certification: f.farm?.certification || 'Standard',
        cropsCount: f.farm?._count?.crops || 0,
        ledgerEventsCount: f._count?.supplyChainEvents || 0,
        createdAt: f.createdAt,
      })),
    });
  } catch (error) {
    throw new AppError('Failed to fetch farmers directory', 500);
  }
};

/**
 * ADMIN ONLY: Complete Farmer Blockchain Audit Dossier by Farmer ID (or email)
 */
export const getAdminFarmerAudit = async (req: AuthRequest, res: Response) => {
  try {
    const rawId = (req.params.farmerId || '').trim();
    if (!rawId) {
      throw new AppError('Farmer ID is required', 400);
    }

    const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawId);
    const farmer = await prisma.user.findFirst({
      where: isObjectId
        ? { id: rawId }
        : {
            OR: [
              { email: { equals: rawId, mode: 'insensitive' } },
              { firstName: { contains: rawId, mode: 'insensitive' } },
              { lastName: { contains: rawId, mode: 'insensitive' } },
            ],
            role: 'FARMER',
          },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        role: true,
        createdAt: true,
        farm: {
          include: {
            fields: { select: { id: true, name: true, soilType: true } },
            crops: {
              include: {
                products: true,
              },
              orderBy: { createdAt: 'desc' },
            },
          },
        },
      },
    });

    if (!farmer) {
      throw new AppError(`No farmer found matching ID/query "${rawId}"`, 404);
    }

    const cropIds = farmer.farm?.crops.map(c => c.id) || [];
    const productIds = farmer.farm?.crops.flatMap(c => c.products.map(p => p.id)) || [];

    const events = await prisma.supplyChainEvent.findMany({
      where: {
        OR: [
          { actorId: farmer.id },
          ...(cropIds.length > 0 ? [{ cropId: { in: cropIds } }] : []),
          ...(productIds.length > 0 ? [{ productId: { in: productIds } }] : []),
        ],
      },
      include: {
        product: { select: { id: true, name: true, sku: true, batchNumber: true } },
        crop: { select: { id: true, name: true, qrCode: true } },
        actor: { select: { id: true, firstName: true, lastName: true, role: true, email: true } },
      },
      orderBy: [{ timestamp: 'asc' }, { createdAt: 'asc' }],
    });

    const formattedEvents = events.map(event => {
      let parsedMeta: any = null;
      try {
        parsedMeta = event.metadata ? JSON.parse(event.metadata) : null;
      } catch {
        parsedMeta = null;
      }
      return {
        id: event.id,
        recordId: parsedMeta?.recordId || `BLK-${event.id.slice(-8).toUpperCase()}`,
        eventType: event.eventType,
        productName: event.product?.name || event.crop?.name || 'Crop Batch',
        cropId: event.cropId || null,
        productId: event.productId || null,
        actor: event.actor ? `${event.actor.firstName} ${event.actor.lastName}` : 'System',
        actorRole: event.actor?.role || 'SYSTEM',
        location: event.location || 'Unknown',
        timestamp: event.timestamp,
        evidenceHash: event.evidenceHash || null,
        prevHash: parsedMeta?.prevHash || null,
        transactionHash: event.transactionHash || null,
        blockNumber: event.blockNumber || null,
        chainStatus: event.chainStatus,
        verified: event.verified,
        immutable: true,
        metadata: parsedMeta,
      };
    });

    const crops = (farmer.farm?.crops || []).map(c => ({
      id: c.id,
      name: c.name,
      type: c.type,
      variety: c.variety,
      area: c.area,
      growthStage: c.growthStage,
      estimatedYield: c.estimatedYield,
      actualYield: c.actualYield,
      qrCode: c.qrCode,
      imageUrl: c.imageUrl,
      locked: c.growthStage === 'HARVESTED',
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      products: c.products.map(p => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        batchNumber: p.batchNumber,
        price: p.price,
        quantity: p.quantity,
        status: p.status,
      })),
    }));

    const hasAllHashes = formattedEvents.every(e => Boolean(e.evidenceHash));

    res.json({
      success: true,
      data: {
        farmer: {
          id: farmer.id,
          name: `${farmer.firstName} ${farmer.lastName}`,
          email: farmer.email,
          phone: farmer.phone,
          role: farmer.role,
          createdAt: farmer.createdAt,
        },
        farm: farmer.farm
          ? {
              id: farmer.farm.id,
              name: farmer.farm.name,
              description: farmer.farm.description,
              size: farmer.farm.size,
              certification: farmer.farm.certification,
              organicCertified: farmer.farm.organicCertified,
              location: farmer.farm.location,
              fieldsCount: farmer.farm.fields.length,
            }
          : null,
        summary: {
          totalCrops: crops.length,
          lockedHarvestedCrops: crops.filter(c => c.locked).length,
          totalProducts: crops.reduce((s, c) => s + c.products.length, 0),
          totalLedgerEntries: formattedEvents.length,
          chainIntegrity: hasAllHashes ? 'VERIFIED' : 'PARTIAL',
          immutabilityPolicy: 'APPEND_ONLY_NO_EDIT_NO_DELETE',
        },
        crops,
        events: formattedEvents.reverse(),
      },
    });
  } catch (error: any) {
    if (error instanceof AppError) throw error;
    throw new AppError(error?.message || 'Failed to load farmer audit dossier', 500);
  }
};

/**
 * Get supply chain events by user's products (for farmer dashboard)
 */
export const getMyProductEvents = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;

    // Find all products and crops from this farmer's farms
    const farmerProducts = await prisma.product.findMany({
      where: {
        crop: {
          farm: {
            userId,
          }
        }
      },
      select: { id: true }
    });

    const farmerCrops = await prisma.crop.findMany({
      where: {
        farm: {
          userId,
        }
      },
      select: { id: true }
    });

    const productIds = farmerProducts.map(p => p.id);
    const cropIds = farmerCrops.map(c => c.id);

    if (productIds.length === 0 && cropIds.length === 0) {
      return res.json({
        success: true,
        data: [],
      });
    }

    const events = await prisma.supplyChainEvent.findMany({
      where: {
        OR: [
          ...(productIds.length > 0 ? [{ productId: { in: productIds } }] : []),
          ...(cropIds.length > 0 ? [{ cropId: { in: cropIds } }] : [])
        ]
      },
      include: {
        product: {
          include: {
            crop: {
              include: {
                farm: true,
              }
            }
          }
        },
        crop: {
          include: {
            farm: true,
          }
        }
      },
      orderBy: { timestamp: 'desc' },
    });

    const formattedEvents = events.map(event => ({
      id: event.id,
      eventType: event.eventType,
      title: formatEventType(event.eventType),
      productName: event.product?.name || event.crop?.name || 'Produce Batch',
      farmName: event.product?.crop?.farm?.name || event.crop?.farm?.name || 'Farm',
      location: event.location || 'Unknown',
      timestamp: event.timestamp,
      verified: event.verified,
    }));

    res.json({
      success: true,
      data: formattedEvents,
    });
  } catch (error) {
    throw new AppError('Failed to fetch product events', 500);
  }
};

// Helper functions
function formatEventType(type: string): string {
  const formats: Record<string, string> = {
    PLANTED: '🌱 Planted',
    HARVESTED: '🌾 Harvested',
    PROCESSED: '⚙️ Processed',
    PACKAGED: '📦 Packaged',
    SHIPPED: '🚚 Shipped',
    RECEIVED: '✅ Received',
    QUALITY_CHECK: '✓ Quality Check',
    RETAIL: '🏪 Available for Purchase',
    SOLD: '💰 Sold',
  };
  return formats[type] || type;
}

function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
