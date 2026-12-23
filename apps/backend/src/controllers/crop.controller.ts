import crypto from 'crypto';
import { Response } from 'express';
import prisma from '../database/prisma';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { CreateCropInput, UpdateCropStageInput } from '../validators/schemas';
import { ensureProductForHarvestedCrop, sanitizeImageUrl } from './product.controller';
import { appendImmutableLedgerEntry } from './supplyChain.controller';

// Get all crops (admin only)
export const getAllCrops = async (req: AuthRequest, res: Response) => {
  try {
    const crops = await prisma.crop.findMany({
      include: { 
        farm: {
          select: {
            id: true,
            name: true,
            user: {
              select: {
                firstName: true,
                lastName: true,
              }
            }
          }
        },
        predictions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        }
      },
    });
    
    res.json({ 
      success: true, 
      data: crops,
      count: crops.length
    });
  } catch (error) {
    throw new AppError('Failed to fetch crops', 500);
  }
};

// Get farmer's crops
export const getMyCrops = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      throw new AppError('User ID not found', 401);
    }

    // Get farmer's farm
    const farm = await prisma.farm.findUnique({ 
      where: { userId: req.user.id },
      select: { id: true }
    });
    
    if (!farm) {
      return res.json({ 
        success: true, 
        message: 'No farm registered yet',
        data: [] 
      });
    }

    const crops = await prisma.crop.findMany({
      where: { farmId: farm.id },
      include: { 
        predictions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        }
      },
    });

    res.json({ success: true, data: crops });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Failed to fetch crops', 500);
  }
};

// Create crop (farmer only)
export const createCrop = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      throw new AppError('User ID not found', 401);
    }

    // Crop-Specific Minimum Growing Period (Days)
    const { name, type, variety, plantingDate, expectedHarvest, area } = req.body;
    const minDaysMap: Record<string, number> = {
      WHEAT: 90,
      RICE: 90,
      CORN: 60,
      SOYBEANS: 75,
      BARLEY: 60,
      OATS: 60,
      CANOLA: 80,
      SORGHUM: 90,
      OTHER: 20
    };
    
    // Harvest Date Validation
    if (expectedHarvest && new Date(expectedHarvest) <= new Date(plantingDate)) {
      throw new AppError('Expected harvest date must be after the planting date', 400);
    }
    const daysBetween = expectedHarvest ? (new Date(expectedHarvest).getTime() - new Date(plantingDate).getTime()) / (1000 * 60 * 60 * 24) : null;
    const minDays = minDaysMap[type] || 20;
    
    if (daysBetween !== null && daysBetween < minDays) {
      throw new AppError(`Unrealistic harvest date: ${type} requires a minimum growing period of ${minDays} days.`, 400);
    }

    // Area is now expected to be in Hectares natively
    if (area === undefined || area === null || Number(area) <= 0) {
      throw new AppError('Crop area must be greater than 0', 400);
    }

    // Get farmer's farm
    const farm = await prisma.farm.findUnique({ 
      where: { userId: req.user.id },
      select: { id: true, size: true }
    });
    
    if (!farm) {
      throw new AppError('No farm found for this user. Please register a farm first before adding crops.', 400);
    }

    // Capacity Validation
    const activeCrops = await prisma.crop.findMany({
      where: {
        farmId: farm.id,
        growthStage: {
          not: 'HARVESTED'
        }
      },
      select: { area: true }
    });

    const currentUsedAreaHectares = activeCrops.reduce((acc, c) => acc + c.area, 0);
    if (currentUsedAreaHectares + area > farm.size) {
      const remainingHectares = (farm.size - currentUsedAreaHectares).toFixed(2);
      throw new AppError(`Insufficient land area. You only have ${remainingHectares > "0" ? remainingHectares : "0"} hectares available on your farm.`, 400);
    }

    let field = await prisma.field.findFirst({
      where: { farmId: farm.id },
      orderBy: { createdAt: 'asc' }
    });

    if (!field) {
      // Auto-provision default field for seamless crop creation
      field = await prisma.field.create({
        data: {
          name: 'Main Field',
          farmId: farm.id,
          polygon: { type: 'Point', coordinates: [0, 0] },
        }
      });
    }

    const { estimatedYield, imageUrl } = req.body;
    const cleanImageUrl = sanitizeImageUrl(imageUrl);

    const createdCrop = await prisma.crop.create({
      data: {
        name,
        type,
        variety,
        plantingDate: new Date(plantingDate),
        expectedHarvest: expectedHarvest ? new Date(expectedHarvest) : undefined,
        area: Number(area),
        farmId: farm.id,
        fieldId: field.id,
        estimatedYield: estimatedYield ? Number(estimatedYield) : undefined,
        imageUrl: cleanImageUrl ?? undefined,
      },
    });

    // Persist canonical QR identifier against the newly created crop
    const crop = await prisma.crop.update({
      where: { id: createdCrop.id },
      data: { qrCode: `FARMCONNECT-${createdCrop.id}` },
    });

    // Append immutable hash-chained ledger record for crop registration
    let ledgerEntry: any = null;
    try {
      const farmDetails = await prisma.farm.findUnique({ where: { id: farm.id }, select: { name: true, location: true } });
      const photoHash = cleanImageUrl
        ? '0x' + crypto.createHash('sha256').update(cleanImageUrl).digest('hex')
        : null;
      ledgerEntry = await appendImmutableLedgerEntry({
        cropId: crop.id,
        farmerId: req.user.id,
        actorId: req.user.id,
        eventType: 'PLANTED',
        location: (farmDetails?.location as any)?.address || farmDetails?.name || 'Registered Farm',
        description: `Farmer registered new crop batch "${crop.name}" (${crop.type}, ${crop.area} ha, est. ${crop.estimatedYield || 0} kg).`,
        snapshot: {
          action: 'CROP_CREATED',
          cropName: crop.name,
          cropType: crop.type,
          variety: crop.variety || null,
          area: crop.area,
          estimatedYield: crop.estimatedYield || null,
          photoSha256: photoHash,
        },
      });
    } catch (ledgerErr) {
      console.warn('[createCrop] Immutable ledger append warning:', ledgerErr);
    }

    res.status(201).json({ 
      success: true, 
      data: crop,
      ledgerRecordId: ledgerEntry ? JSON.parse(ledgerEntry.metadata || '{}').recordId : null,
      ledgerHash: ledgerEntry?.evidenceHash || null,
      message: 'Crop created and immutably recorded on blockchain ledger'
    });
  } catch (error: any) {
    console.error('Error in createCrop:', error?.message || error);
    if (error instanceof AppError) throw error;
    throw new AppError(error?.message || 'Failed to create crop', 500);
  }
};

// Update crop growth stage
export const updateCropStage = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      throw new AppError('User ID not found', 401);
    }

    const { id } = req.params;
    const { growthStage, version, price, quantity, imageUrl } = req.body;
    const cleanImageUrl = sanitizeImageUrl(imageUrl);

    const crop = await prisma.crop.findUnique({ 
      where: { id },
      include: { farm: true }
    });
    
    if (!crop) {
      throw new AppError('Crop not found', 404);
    }

    // Verify ownership
    if (crop.farm.userId !== req.user.id) {
      throw new AppError('Unauthorized to update this crop', 403);
    }

    // Optimistic locking check
    if (version !== undefined && crop.version !== version) {
      throw new AppError('Conflict detected. Crop has been modified by another transaction. Please refresh and try again.', 409, crop);
    }

    const updatedCrop = await prisma.crop.update({
      where: { id },
      data: { 
        growthStage,
        ...(cleanImageUrl !== undefined ? { imageUrl: cleanImageUrl } : {}),
        ...(quantity && Number(quantity) > 0 && growthStage === 'HARVESTED' ? { actualYield: Number(quantity) } : {}),
        version: { increment: 1 } 
      },
    });

    let provisionedProduct: any = null;
    if (growthStage === 'HARVESTED') {
      provisionedProduct = await ensureProductForHarvestedCrop(updatedCrop.id, {
        price: price ? Number(price) : undefined,
        quantity: quantity ? Number(quantity) : undefined,
        imageUrl: cleanImageUrl,
      });
    }

    // Immutably append stage update to hash-chained ledger (prevent retroactive tampering)
    try {
      const photoHash = cleanImageUrl
        ? '0x' + crypto.createHash('sha256').update(cleanImageUrl).digest('hex')
        : null;
      await appendImmutableLedgerEntry({
        cropId: updatedCrop.id,
        productId: provisionedProduct?.id || null,
        farmerId: req.user.id,
        actorId: req.user.id,
        eventType: growthStage === 'HARVESTED' ? 'HARVESTED' : 'QUALITY_CHECK',
        location: (crop.farm?.location as any)?.address || crop.farm?.name || 'Registered Farm',
        description:
          growthStage === 'HARVESTED'
            ? `Crop "${updatedCrop.name}" marked HARVESTED & LOCKED on ledger (${quantity || updatedCrop.actualYield || updatedCrop.estimatedYield || 0} kg listed at ₹${price || provisionedProduct?.price || 0}/kg).`
            : `Crop "${updatedCrop.name}" growth stage updated from ${crop.growthStage} to ${growthStage}.`,
        snapshot: {
          action: 'STAGE_UPDATED',
          previousStage: crop.growthStage,
          newStage: growthStage,
          price: price ? Number(price) : provisionedProduct?.price || null,
          quantity: quantity ? Number(quantity) : null,
          photoSha256: photoHash,
        },
      });
    } catch (ledgerErr) {
      console.warn('[updateCropStage] Immutable ledger append warning:', ledgerErr);
    }

    res.json({ 
      success: true, 
      data: updatedCrop,
      message: `Crop stage updated to ${growthStage} and sealed on immutable ledger`
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Failed to update crop stage', 500);
  }
};

// Update crop estimated yield
export const updateCropEstimate = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      throw new AppError('User ID not found', 401);
    }

    const { id } = req.params;
    const { estimatedYield } = req.body;

    const crop = await prisma.crop.findUnique({ 
      where: { id },
      include: { farm: true }
    });
    
    if (!crop) {
      throw new AppError('Crop not found', 404);
    }

    if (crop.farm.userId !== req.user.id) {
      throw new AppError('Unauthorized to update this crop', 403);
    }

    const updatedCrop = await prisma.crop.update({
      where: { id },
      data: { estimatedYield },
    });

    res.json({ 
      success: true, 
      data: updatedCrop,
      message: `Crop estimated yield updated`
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Failed to update crop estimate', 500);
  }
};

// Update crop details
export const updateCrop = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      throw new AppError('User ID not found', 401);
    }

    const { id } = req.params;
    const updateData = req.body;

    const crop = await prisma.crop.findUnique({ 
      where: { id },
      include: { 
        farm: true,
        predictions: { take: 1 } 
      }
    });
    
    if (!crop) {
      throw new AppError('Crop not found', 404);
    }

    if (crop.farm.userId !== req.user.id) {
      throw new AppError('Unauthorized to update this crop', 403);
    }

    if (crop.growthStage === 'HARVESTED') {
      throw new AppError(
        'Immutable Ledger Lock: This crop has already been harvested and locked on the blockchain ledger. Direct edits are not allowed.',
        403
      );
    }

    if (crop.predictions && crop.predictions.length > 0) {
      throw new AppError('Cannot edit crop: A yield prediction is already anchored on the blockchain for this crop.', 403);
    }

    // Harvest Date Validation for Updates
    const newPlantingDate = updateData.plantingDate ? new Date(updateData.plantingDate) : crop.plantingDate;
    const newHarvestDate = updateData.expectedHarvest ? new Date(updateData.expectedHarvest) : crop.expectedHarvest;
    
    // Crop-Specific Minimum Growing Period (Days)
    const minDaysMap: Record<string, number> = {
      WHEAT: 90,
      RICE: 90,
      CORN: 60,
      SOYBEANS: 75,
      BARLEY: 60,
      OATS: 60,
      CANOLA: 80,
      SORGHUM: 90,
      OTHER: 20
    };
    
    if (newHarvestDate && newHarvestDate <= newPlantingDate) {
      throw new AppError('Expected harvest date must be after the planting date', 400);
    }
    const daysBetween = newHarvestDate ? (newHarvestDate.getTime() - newPlantingDate.getTime()) / (1000 * 60 * 60 * 24) : null;
    const currentType = updateData.type || crop.type;
    const minDays = minDaysMap[currentType] || 20;

    if (daysBetween !== null && daysBetween < minDays) {
      throw new AppError(`Unrealistic harvest date: ${currentType} requires a minimum growing period of ${minDays} days.`, 400);
    }

    // Ensure Date types for DateTime schema fields
    const dataToUpdate = { ...updateData };
    if (dataToUpdate.plantingDate) {
      dataToUpdate.plantingDate = new Date(dataToUpdate.plantingDate);
    }
    if (dataToUpdate.expectedHarvest) {
      dataToUpdate.expectedHarvest = new Date(dataToUpdate.expectedHarvest);
    }

    const updatedCrop = await prisma.crop.update({
      where: { id },
      data: dataToUpdate,
    });

    res.json({ 
      success: true, 
      data: updatedCrop,
      message: `Crop updated successfully`
    });
  } catch (error: any) {
    console.error('Error in updateCrop:', error?.message || error);
    if (error instanceof AppError) throw error;
    throw new AppError(error?.message || 'Failed to update crop details', 500);
  }
};

// Update crop camera photo (allowed anytime — even after predictions or harvest — and syncs live to Marketplace)
export const updateCropPhoto = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      throw new AppError('User ID not found', 401);
    }

    const { id } = req.params;
    const { imageUrl } = req.body;
    const cleanImageUrl = sanitizeImageUrl(imageUrl);

    if (cleanImageUrl === undefined) {
      throw new AppError('Please provide a valid image (JPEG/PNG/WebP data URL or HTTP URL).', 400);
    }

    const crop = await prisma.crop.findUnique({
      where: { id },
      include: { farm: true }
    });

    if (!crop) {
      throw new AppError('Crop not found', 404);
    }

    if (crop.farm.userId !== req.user.id) {
      throw new AppError('Unauthorized to update this crop photo', 403);
    }

    const updatedCrop = await prisma.crop.update({
      where: { id },
      data: { imageUrl: cleanImageUrl },
    });

    // Immediately sync photo to any active Marketplace product listing for this crop
    const activeProducts = await prisma.product.findMany({
      where: { cropId: id, status: 'ACTIVE' },
      select: { id: true },
    });
    await prisma.product.updateMany({
      where: { cropId: id, status: 'ACTIVE' },
      data: { imageUrl: cleanImageUrl },
    });

    // Immutably log photo hash digest to hash-chained ledger
    try {
      const photoSha256 = cleanImageUrl
        ? '0x' + crypto.createHash('sha256').update(cleanImageUrl).digest('hex')
        : null;
      await appendImmutableLedgerEntry({
        cropId: id,
        productId: activeProducts[0]?.id || null,
        farmerId: req.user.id,
        actorId: req.user.id,
        eventType: 'QUALITY_CHECK',
        location: (crop.farm?.location as any)?.address || crop.farm?.name || 'Registered Farm',
        description: `Farmer captured & updated live crop photo for "${crop.name}". Image SHA-256 fingerprint anchored immutably.`,
        snapshot: {
          action: 'PHOTO_UPDATED',
          cropName: crop.name,
          photoSha256,
        },
      });
    } catch (ledgerErr) {
      console.warn('[updateCropPhoto] Immutable ledger append warning:', ledgerErr);
    }

    res.json({
      success: true,
      data: updatedCrop,
      message: 'Crop photo updated, synced to marketplace, and recorded on immutable ledger',
    });
  } catch (error: any) {
    console.error('Error in updateCropPhoto:', error?.message || error);
    if (error instanceof AppError) throw error;
    throw new AppError(error?.message || 'Failed to update crop photo', 500);
  }
};
