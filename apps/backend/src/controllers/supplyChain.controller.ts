import crypto from 'crypto';
import { Response } from 'express';
import prisma from '../database/prisma';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { blockchainService } from '../services/blockchain.service';
import { eventLifecycleService } from '../services/eventLifecycle.service';
import { ensureProductForHarvestedCrop, sanitizeImageUrl } from './product.controller';

const GENESIS_HASH = '0x' + '0'.repeat(64);

// In-process promise chain mutex so concurrent writes keep strict monotonic blockNumber & prevHash links
let _ledgerAppendLock: Promise<unknown> = Promise.resolve();

/**
 * Deterministic Ledger Account ID derived from user ID (for blockchain-style UX identity).
 * Note: This is an internal hash-chain account identifier, not an Ethereum private-key wallet.
 */
export function deriveLedgerAddress(userId: string): string {
  const digest = crypto.createHash('sha256').update(`agrotrace-ledger-account:${userId}`).digest('hex');
  return '0x' + digest.slice(0, 40);
}

/**
 * Append-only immutable hash-chained ledger recorder.
 * Every user action (account registration, farm/crop creation, stage change, photo update,
 * order placed, payment confirmed, packing, shipment claim, pickup, transit, delivery, cancellation)
 * receives a unique recordId (BLK-...), links to prevHash, and seals a deterministic SHA-256 evidenceHash.
 * Once written, ledger records are never updated or deleted.
 */
export async function appendImmutableLedgerEntry(params: {
  cropId?: string | null;
  productId?: string | null;
  farmerId?: string | null;
  consumerId?: string | null;
  distributorId?: string | null;
  orderId?: string | null;
  shipmentId?: string | null;
  action?: string | null;
  amountInr?: number | null;
  actorId: string;
  eventType: string;
  location?: string | null;
  description: string;
  snapshot?: Record<string, any>;
}) {
  const execute = async () => {
    const latest = await prisma.supplyChainEvent.findFirst({
      where: { blockNumber: { not: null } },
      orderBy: [{ blockNumber: 'desc' }, { createdAt: 'desc' }],
      select: { evidenceHash: true, blockNumber: true },
    });

    const blockNumber = ((latest?.blockNumber as number) || 0) + 1;
    const prevHash = latest?.evidenceHash || GENESIS_HASH;
    const timestamp = new Date();
    const dateTag = timestamp.toISOString().slice(0, 10).replace(/-/g, '');
    const nonce = crypto.randomBytes(4).toString('hex').toUpperCase();
    const recordId = `BLK-${dateTag}-${nonce}-${String(blockNumber).padStart(4, '0')}`;

    const mergedSnapshot = {
      ...(params.snapshot || {}),
      ...(params.action ? { action: params.action } : {}),
      ...(params.orderId ? { orderId: params.orderId } : {}),
      ...(params.shipmentId ? { shipmentId: params.shipmentId } : {}),
      ...(params.amountInr !== undefined && params.amountInr !== null ? { amountInr: params.amountInr } : {}),
    };

    const canonicalPayload = JSON.stringify({
      recordId,
      blockNumber,
      prevHash,
      eventType: params.eventType,
      action: mergedSnapshot.action || params.eventType,
      cropId: params.cropId || null,
      productId: params.productId || null,
      orderId: params.orderId || mergedSnapshot.orderId || null,
      shipmentId: params.shipmentId || mergedSnapshot.shipmentId || null,
      farmerId: params.farmerId || null,
      consumerId: params.consumerId || null,
      distributorId: params.distributorId || null,
      actorId: params.actorId,
      location: params.location || 'Farm Registry',
      timestamp: timestamp.toISOString(),
      description: params.description,
      snapshot: mergedSnapshot,
    });

    const evidenceHash = '0x' + crypto.createHash('sha256').update(canonicalPayload).digest('hex');
    const batchIdBytes32 =
      '0x' + crypto.createHash('sha256').update(params.productId || params.cropId || params.orderId || recordId).digest('hex');

    const metadata = {
      recordId,
      prevHash,
      farmerId: params.farmerId || undefined,
      consumerId: params.consumerId || undefined,
      distributorId: params.distributorId || undefined,
      orderId: params.orderId || mergedSnapshot.orderId || undefined,
      shipmentId: params.shipmentId || mergedSnapshot.shipmentId || undefined,
      amountInr: params.amountInr ?? mergedSnapshot.amountInr ?? undefined,
      actorAccountTag: deriveLedgerAddress(params.actorId),
      immutable: true,
      description: params.description,
      ...mergedSnapshot,
    };

    return await prisma.supplyChainEvent.create({
      data: {
        cropId: params.cropId || undefined,
        productId: params.productId || undefined,
        eventType: params.eventType as any,
        timestamp,
        location: params.location || 'AgroTrace Network',
        actorId: params.actorId,
        metadata: JSON.stringify(metadata),
        // Omit transactionHash (do NOT pass null) so MongoDB sparse unique index allows multiple DB-chained entries
        chainStatus: 'RECORDED_DB',
        blockNumber,
        evidenceHash,
        batchIdBytes32,
        idempotencyKey: recordId,
        verified: true,
      },
    });
  };

  const run = _ledgerAppendLock.then(execute, execute);
  _ledgerAppendLock = run.catch(() => {});
  return run;
}

function parseMeta(raw?: string | null): any {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function formatLedgerEvent(event: any) {
  const parsedMeta = parseMeta(event.metadata);
  const actorId = event.actor?.id || event.actorId || '';
  const subjectName =
    event.product?.name ||
    event.crop?.name ||
    parsedMeta?.cropName ||
    parsedMeta?.productName ||
    parsedMeta?.farmName ||
    (parsedMeta?.orderId ? `Order #${String(parsedMeta.orderId).slice(-6).toUpperCase()}` : null) ||
    (parsedMeta?.action === 'USER_REGISTERED' ? `Account (${parsedMeta?.userEmail || 'Member'})` : null) ||
    'AgroTrace Transaction';

  return {
    id: event.id,
    recordId: parsedMeta?.recordId || `BLK-${event.id.slice(-8).toUpperCase()}`,
    hash: event.transactionHash || event.evidenceHash || null,
    transactionHash: event.transactionHash || null,
    evidenceHash: event.evidenceHash || null,
    prevHash: parsedMeta?.prevHash || null,
    blockNumber: event.blockNumber ?? null,
    eventType: event.eventType,
    action: parsedMeta?.action || event.eventType,
    productId: event.productId || event.cropId || '',
    cropId: event.cropId || null,
    orderId: parsedMeta?.orderId || null,
    shipmentId: parsedMeta?.shipmentId || null,
    amountInr: parsedMeta?.amountInr !== undefined ? Number(parsedMeta.amountInr) : null,
    productName: subjectName,
    productSku: event.product?.sku || event.crop?.qrCode || '',
    farmerId: parsedMeta?.farmerId || event.crop?.farm?.userId || '',
    consumerId: parsedMeta?.consumerId || '',
    distributorId: parsedMeta?.distributorId || '',
    farmName: event.crop?.farm?.name || parsedMeta?.farmName || '',
    actorId,
    actorAccountTag: parsedMeta?.actorAccountTag || (actorId ? deriveLedgerAddress(actorId) : null),
    actor: event.actor ? `${event.actor.firstName} ${event.actor.lastName}` : 'System',
    actorEmail: event.actor?.email || '',
    actorRole: event.actor?.role || 'SYSTEM',
    location: event.location || 'AgroTrace Network',
    timestamp: event.timestamp,
    verified: event.verified,
    immutable: true,
    chainStatus: event.chainStatus || 'RECORDED_DB',
    confirmations: event.confirmations || 0,
    metadata: parsedMeta,
  };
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

    const formattedEvents = events.map(formatLedgerEvent);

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

/**
 * Build a Prisma where filter matching EVERY blockchain ledger transaction belonging to a given user
 * (as actor, originating farmer, consumer buyer, or assigned distributor).
 */
async function buildUserLedgerWhere(userId: string, role: string) {
  if (role === 'ADMIN') {
    return {};
  }

  const orConditions: any[] = [
    { actorId: userId },
    { metadata: { contains: userId } },
  ];

  // Farmer: include all events on their farm's crops & products
  if (role === 'FARMER') {
    const [farmerCrops, farmerProducts] = await Promise.all([
      prisma.crop.findMany({ where: { farm: { userId } }, select: { id: true } }),
      prisma.product.findMany({ where: { crop: { farm: { userId } } }, select: { id: true } }),
    ]);
    const cropIds = farmerCrops.map(c => c.id);
    const productIds = farmerProducts.map(p => p.id);
    if (cropIds.length > 0) orConditions.push({ cropId: { in: cropIds } });
    if (productIds.length > 0) orConditions.push({ productId: { in: productIds } });
  }

  // Consumer: include events tied to any of their orders (by orderId inside metadata)
  if (role === 'CONSUMER') {
    const consumerOrders = await prisma.order.findMany({
      where: { consumerId: userId },
      select: { id: true },
    });
    for (const order of consumerOrders) {
      orConditions.push({ metadata: { contains: order.id } });
    }
  }

  // Distributor: include events tied to any shipment assigned to them
  if (role === 'DISTRIBUTOR') {
    const distShipments = await prisma.shipment.findMany({
      where: { distributorId: userId },
      select: { id: true, orderId: true },
    });
    for (const s of distShipments) {
      orConditions.push({ metadata: { contains: s.id } });
      orConditions.push({ metadata: { contains: s.orderId } });
    }
  }

  return { OR: orConditions };
}

/**
 * AUTHENTICATED (ALL ROLES): Get EVERY blockchain transaction belonging to the logged-in user.
 * Strictly scoped to req.user.id on the backend (ADMIN sees global ledger).
 */
export const getMyLedgerTransactions = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const role = req.user!.role;
    const limit = Math.min(200, parseInt(req.query.limit as string) || 30);
    const offset = Math.max(0, parseInt(req.query.offset as string) || 0);
    const search = ((req.query.search as string) || '').trim();
    const eventTypeFilter = ((req.query.eventType as string) || '').trim().toUpperCase();

    const validEventTypes = ['PLANTED', 'HARVESTED', 'PROCESSED', 'PACKAGED', 'SHIPPED', 'RECEIVED', 'QUALITY_CHECK', 'RETAIL', 'SOLD'];
    const baseWhere = await buildUserLedgerWhere(userId, role);

    const andFilters: any[] = [];
    if (Object.keys(baseWhere).length > 0) andFilters.push(baseWhere);
    if (eventTypeFilter && validEventTypes.includes(eventTypeFilter)) {
      andFilters.push({ eventType: eventTypeFilter as any });
    }
    if (search) {
      const isObjectId = /^[0-9a-fA-F]{24}$/.test(search);
      andFilters.push({
        OR: [
          ...(validEventTypes.includes(search.toUpperCase())
            ? [{ eventType: { equals: search.toUpperCase() as any } }]
            : []),
          ...(isObjectId
            ? [{ id: search }, { cropId: search }, { productId: search }, { actorId: search }]
            : []),
          { location: { contains: search, mode: 'insensitive' as const } },
          { transactionHash: { contains: search, mode: 'insensitive' as const } },
          { evidenceHash: { contains: search, mode: 'insensitive' as const } },
          { idempotencyKey: { contains: search, mode: 'insensitive' as const } },
          { metadata: { contains: search, mode: 'insensitive' as const } },
          { product: { name: { contains: search, mode: 'insensitive' as const } } },
          { crop: { name: { contains: search, mode: 'insensitive' as const } } },
        ],
      });
    }

    const where = andFilters.length > 0 ? { AND: andFilters } : {};

    const [total, events, latestBlock, onChainConfirmedCount, allScopedForStats] = await Promise.all([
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
        orderBy: [{ blockNumber: 'desc' }, { timestamp: 'desc' }],
      }),
      prisma.supplyChainEvent.findFirst({
        where: { blockNumber: { not: null } },
        orderBy: [{ blockNumber: 'desc' }, { createdAt: 'desc' }],
        select: { blockNumber: true, evidenceHash: true },
      }),
      prisma.supplyChainEvent.count({
        where: {
          ...where,
          transactionHash: { not: null },
        },
      }),
      prisma.supplyChainEvent.findMany({
        where: Object.keys(baseWhere).length > 0 ? baseWhere : {},
        select: { actorId: true, evidenceHash: true, transactionHash: true, metadata: true },
      }),
    ]);

    const formatted = events.map(formatLedgerEvent);
    const asActorCount = allScopedForStats.filter(e => e.actorId === userId).length;
    const hashChainedCount = allScopedForStats.filter(e => Boolean(e.evidenceHash)).length;
    const seenOrderIds = new Set<string>();
    let totalVolumeInr = 0;
    for (const e of allScopedForStats) {
      const meta = parseMeta(e.metadata);
      const amt = Number(meta?.amountInr);
      if (Number.isFinite(amt) && amt > 0) {
        const oid = meta?.orderId ? String(meta.orderId) : null;
        if (!oid || !seenOrderIds.has(oid)) {
          if (oid) seenOrderIds.add(oid);
          totalVolumeInr += amt;
        }
      }
    }

    res.json({
      success: true,
      total,
      data: formatted,
      summary: {
        userId,
        role,
        ledgerAccountTag: deriveLedgerAddress(userId),
        totalTransactions: allScopedForStats.length,
        asActorCount,
        hashChainedCount,
        onChainConfirmedCount,
        totalVolumeInr: parseFloat(totalVolumeInr.toFixed(2)),
        chainIntegrity: allScopedForStats.length === 0 || hashChainedCount === allScopedForStats.length ? 'VERIFIED' : 'PARTIAL',
        latestBlockNumber: latestBlock?.blockNumber ?? 0,
        latestHash: latestBlock?.evidenceHash ?? GENESIS_HASH,
      },
    });
  } catch (error) {
    console.error('getMyLedgerTransactions error:', error);
    throw new AppError('Failed to fetch blockchain transactions', 500);
  }
};

/**
 * Verify hash-chain linkage across all chained blocks (prevHash === previous.evidenceHash).
 */
export const verifyChainIntegrity = async (req: AuthRequest, res: Response) => {
  try {
    const [chainedEvents, totalEvents] = await Promise.all([
      prisma.supplyChainEvent.findMany({
        where: { blockNumber: { not: null } },
        orderBy: [{ blockNumber: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          blockNumber: true,
          evidenceHash: true,
          metadata: true,
          timestamp: true,
          eventType: true,
        },
      }),
      prisma.supplyChainEvent.count(),
    ]);

    const brokenLinks: Array<{ blockNumber: number | null; id: string; reason: string }> = [];
    let prevEvidenceHash: string | null = null;
    let prevBlockNumber = 0;

    for (const ev of chainedEvents) {
      const meta = parseMeta(ev.metadata);
      const recordedPrev = meta?.prevHash || null;

      if (!ev.evidenceHash) {
        brokenLinks.push({
          blockNumber: ev.blockNumber,
          id: ev.id,
          reason: 'Missing evidenceHash on chained block',
        });
      } else if (prevEvidenceHash !== null && recordedPrev && recordedPrev !== prevEvidenceHash) {
        brokenLinks.push({
          blockNumber: ev.blockNumber,
          id: ev.id,
          reason: `prevHash mismatch after block #${prevBlockNumber}`,
        });
      }

      if (ev.evidenceHash) prevEvidenceHash = ev.evidenceHash;
      if (ev.blockNumber) prevBlockNumber = ev.blockNumber;
    }

    const legacyBlocks = Math.max(0, totalEvents - chainedEvents.length);
    const latest = chainedEvents[chainedEvents.length - 1];

    res.json({
      success: true,
      data: {
        status: chainedEvents.length === 0 ? 'EMPTY' : brokenLinks.length === 0 ? 'VERIFIED' : 'BROKEN',
        totalBlocks: totalEvents,
        chainedBlocks: chainedEvents.length,
        legacyBlocks,
        brokenLinksCount: brokenLinks.length,
        brokenLinks: brokenLinks.slice(0, 10),
        latestBlockNumber: latest?.blockNumber ?? 0,
        latestHash: latest?.evidenceHash ?? GENESIS_HASH,
        verifiedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error('verifyChainIntegrity error:', error);
    throw new AppError('Failed to verify chain integrity', 500);
  }
};

/**
 * ADMIN ONLY: List ALL registered users (FARMER, DISTRIBUTOR, CONSUMER, ADMIN) with ledger counts.
 */
export const getAdminUsers = async (req: AuthRequest, res: Response) => {
  try {
    const roleFilter = ((req.query.role as string) || '').trim().toUpperCase();
    const validRoles = ['ADMIN', 'FARMER', 'DISTRIBUTOR', 'CONSUMER'];
    const where: any = roleFilter && validRoles.includes(roleFilter) ? { role: roleFilter as any } : {};

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        role: true,
        createdAt: true,
        farm: { select: { name: true, size: true, certification: true, _count: { select: { crops: true } } } },
        _count: {
          select: {
            supplyChainEvents: true,
            orders: true,
            distributorShipments: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: users.map(u => ({
        id: u.id,
        name: `${u.firstName} ${u.lastName}`,
        email: u.email,
        phone: u.phone,
        role: u.role,
        ledgerAccountTag: deriveLedgerAddress(u.id),
        farmName: u.farm?.name || null,
        farmSize: u.farm?.size || 0,
        cropsCount: u.farm?._count?.crops || 0,
        ordersCount: u._count?.orders || 0,
        shipmentsCount: u._count?.distributorShipments || 0,
        ledgerEventsCount: u._count?.supplyChainEvents || 0,
        createdAt: u.createdAt,
      })),
    });
  } catch (error) {
    throw new AppError('Failed to fetch users ledger directory', 500);
  }
};

/**
 * ADMIN ONLY: Full Blockchain Transaction Audit Dossier for ANY user by User ID, email, or name.
 */
export const getAdminUserAudit = async (req: AuthRequest, res: Response) => {
  try {
    const rawId = (req.params.userId || '').trim();
    if (!rawId) {
      throw new AppError('User ID is required', 400);
    }

    const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawId);
    const user = await prisma.user.findFirst({
      where: isObjectId
        ? { id: rawId }
        : {
            OR: [
              { email: { equals: rawId, mode: 'insensitive' } },
              { firstName: { contains: rawId, mode: 'insensitive' } },
              { lastName: { contains: rawId, mode: 'insensitive' } },
            ],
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
              include: { products: true },
              orderBy: { createdAt: 'desc' },
            },
          },
        },
      },
    });

    if (!user) {
      throw new AppError(`No user found matching ID/query "${rawId}"`, 404);
    }

    const where = await buildUserLedgerWhere(user.id, user.role);
    const events = await prisma.supplyChainEvent.findMany({
      where: Object.keys(where).length > 0 ? where : { actorId: user.id },
      include: {
        product: { select: { id: true, name: true, sku: true, batchNumber: true } },
        crop: { select: { id: true, name: true, qrCode: true, farm: { select: { id: true, name: true, userId: true } } } },
        actor: { select: { id: true, firstName: true, lastName: true, role: true, email: true } },
      },
      orderBy: [{ blockNumber: 'desc' }, { timestamp: 'desc' }],
    });

    const formattedEvents = events.map(formatLedgerEvent);
    const hasAllHashes = formattedEvents.every(e => Boolean(e.evidenceHash));

    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          name: `${user.firstName} ${user.lastName}`,
          email: user.email,
          phone: user.phone,
          role: user.role,
          ledgerAccountTag: deriveLedgerAddress(user.id),
          createdAt: user.createdAt,
        },
        farm: user.farm
          ? {
              id: user.farm.id,
              name: user.farm.name,
              size: user.farm.size,
              certification: user.farm.certification,
              organicCertified: user.farm.organicCertified,
              location: user.farm.location,
              fieldsCount: user.farm.fields.length,
            }
          : null,
        summary: {
          totalCrops: user.farm?.crops.length || 0,
          lockedHarvestedCrops: (user.farm?.crops || []).filter(c => c.growthStage === 'HARVESTED').length,
          totalProducts: (user.farm?.crops || []).reduce((s, c) => s + c.products.length, 0),
          totalLedgerEntries: formattedEvents.length,
          chainIntegrity: formattedEvents.length === 0 || hasAllHashes ? 'VERIFIED' : 'PARTIAL',
          immutabilityPolicy: 'APPEND_ONLY_NO_EDIT_NO_DELETE',
        },
        crops: (user.farm?.crops || []).map(c => ({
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
          products: c.products.map(p => ({
            id: p.id,
            name: p.name,
            sku: p.sku,
            batchNumber: p.batchNumber,
            price: p.price,
            quantity: p.quantity,
            status: p.status,
          })),
        })),
        events: formattedEvents,
      },
    });
  } catch (error: any) {
    if (error instanceof AppError) throw error;
    throw new AppError(error?.message || 'Failed to load user blockchain audit', 500);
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
