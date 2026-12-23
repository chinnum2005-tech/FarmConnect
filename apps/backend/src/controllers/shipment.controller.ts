import { Response } from 'express';
import prisma from '../database/prisma';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { blockchainService } from '../services/blockchain.service';
import { eventLifecycleService } from '../services/eventLifecycle.service';
import { appendImmutableLedgerEntry } from './supplyChain.controller';

function getFarmAddress(farm: any): string {
  if (!farm) return 'Origin Farm';
  const loc = farm.location;
  if (loc && typeof loc === 'object' && loc.address) return String(loc.address);
  if (typeof loc === 'string' && loc.trim()) return loc.trim();
  return farm.name || 'Origin Farm';
}

/**
 * Get all shipments assigned to distributor
 */
export const getMyShipments = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;

    if (req.user!.role !== 'DISTRIBUTOR' && req.user!.role !== 'ADMIN') {
      throw new AppError('Access restricted to distributors', 403);
    }

    const shipments = await prisma.shipment.findMany({
      where: req.user!.role === 'ADMIN' ? {} : { distributorId: userId },
      include: {
        distributor: {
          select: { id: true, firstName: true, lastName: true, phone: true, email: true },
        },
        order: {
          include: {
            items: {
              include: {
                product: {
                  include: {
                    crop: {
                      include: {
                        farm: {
                          include: {
                            user: {
                              select: { firstName: true, lastName: true, phone: true, email: true },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            consumer: {
              select: {
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
              },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const formattedShipments = shipments.map(shipment => {
      const originFarm = shipment.order.items[0]?.product?.crop?.farm;
      const originFarmer = originFarm?.user;
      return {
        id: shipment.id,
        status: shipment.status,
        currentLocation: shipment.currentLocation,
        estimatedDelivery: shipment.estimatedDelivery,
        actualDelivery: shipment.actualDelivery,
        createdAt: shipment.createdAt,
        updatedAt: shipment.updatedAt,
        pickup: {
          farmName: originFarm?.name || 'Origin Farm',
          address: getFarmAddress(originFarm),
          farmerName: originFarmer ? `${originFarmer.firstName} ${originFarmer.lastName}` : 'Farmer',
          farmerPhone: originFarmer?.phone || null,
          farmerEmail: originFarmer?.email || null,
        },
        dropoff: {
          consumerName: `${shipment.order.consumer.firstName} ${shipment.order.consumer.lastName}`,
          address: shipment.order.shippingAddress,
          consumerPhone: shipment.order.consumer.phone || null,
          consumerEmail: shipment.order.consumer.email || null,
        },
        distributor: shipment.distributor ? {
          id: shipment.distributor.id,
          name: `${shipment.distributor.firstName} ${shipment.distributor.lastName}`,
          phone: shipment.distributor.phone || null,
          email: shipment.distributor.email || null,
        } : null,
        order: {
          id: shipment.order.id,
          status: shipment.order.status,
          paymentStatus: shipment.order.paymentStatus,
          totalPrice: shipment.order.totalPrice,
          shippingAddress: shipment.order.shippingAddress,
          consumerName: `${shipment.order.consumer.firstName} ${shipment.order.consumer.lastName}`,
          consumerPhone: shipment.order.consumer.phone || null,
          items: shipment.order.items.map(item => ({
            productId: item.productId,
            name: item.product?.name || 'Unknown Product',
            quantity: item.quantity,
            imageUrl: item.product?.imageUrl || item.product?.crop?.imageUrl || null,
            cropType: item.product?.crop?.type || 'OTHER',
            farmName: item.product?.crop?.farm?.name || 'Unknown Farm',
            farmAddress: getFarmAddress(item.product?.crop?.farm),
          })),
        },
      };
    });

    res.json({
      success: true,
      data: formattedShipments,
    });
  } catch (error) {
    throw new AppError('Failed to fetch shipments', 500);
  }
};

/**
 * Valid shipment state transitions
 */
const VALID_SHIPMENT_TRANSITIONS: Record<string, string[]> = {
  'PENDING_FARMER': ['ASSIGNED'], // Farmer prepares package and marks assigned to distributor pool
  'ASSIGNED': ['PICKED_UP'],       // Assigned distributor picks up from farm
  'PICKED_UP': ['IN_TRANSIT'],     // Assigned distributor starts transit
  'IN_TRANSIT': ['DELIVERED'],     // Assigned distributor delivers to consumer
  'DELIVERED': []                  // Terminal state
};

/**
 * Update shipment status
 */
export const updateShipmentStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { shipmentId, status, currentLocation, version } = req.body;
    const userId = req.user!.id;
    const userRole = req.user!.role;

    if (!shipmentId || !status) {
      throw new AppError('Shipment ID and status are required', 400);
    }

    // P0 Gate 3: Consumers are never authorized to update shipment status
    if (userRole === 'CONSUMER') {
      throw new AppError('Consumers are not authorized to update shipment status', 403);
    }

    // Verify shipment existence
    const existingShipment = await prisma.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: {
                  include: { crop: { include: { farm: true } } }
                }
              }
            }
          }
        }
      }
    });
    
    if (!existingShipment) {
      throw new AppError('Shipment not found', 404);
    }

    // Enforce valid state transitions
    const allowedNext = VALID_SHIPMENT_TRANSITIONS[existingShipment.status] || [];
    if (!allowedNext.includes(status)) {
      throw new AppError(`Invalid shipment status transition from '${existingShipment.status}' to '${status}'`, 400);
    }

    // Transition-specific role & ownership validation
    if (existingShipment.status === 'PENDING_FARMER' && status === 'ASSIGNED') {
      // Farmer must own crops in this order (or admin)
      if (userRole !== 'ADMIN') {
        const isFarmerProduct = existingShipment.order.items.some(
          item => item.product?.crop?.farm?.userId === userId
        );
        if (!isFarmerProduct) {
          throw new AppError('Unauthorized: Only the originating farmer can prepare and mark shipment as ASSIGNED', 403);
        }
      }
    } else if (['PICKED_UP', 'IN_TRANSIT', 'DELIVERED'].includes(status)) {
      // Logistics updates require assigned distributor or admin
      if (userRole !== 'ADMIN') {
        if (userRole !== 'DISTRIBUTOR') {
          throw new AppError('Only distributors are authorized to perform logistics updates', 403);
        }
        if (!existingShipment.distributorId) {
          throw new AppError('Shipment must be claimed by a distributor before status can be updated', 400);
        }
        if (existingShipment.distributorId !== userId) {
          throw new AppError('Unauthorized: Shipment is assigned to another distributor', 403);
        }
      }
    }

    // Concurrency-safe atomic database update wrapped in transaction
    const shipment = await prisma.$transaction(async (tx) => {
      const wherePredicate: any = {
        id: shipmentId,
        status: existingShipment.status, // Enforce exact current state in DB predicate to prevent state skipping or overwriting
      };

      // Verify distributor ownership is enforced directly in the database update predicate
      if (userRole !== 'ADMIN' && ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED'].includes(status)) {
        wherePredicate.distributorId = userId;
      }

      if (version !== undefined) {
        wherePredicate.version = version;
      }

      const updateResult = await tx.shipment.updateMany({
        where: wherePredicate,
        data: {
          status,
          currentLocation: currentLocation || existingShipment.currentLocation || null,
          actualDelivery: status === 'DELIVERED' ? new Date() : null,
          version: { increment: 1 }
        },
      });

      if (updateResult.count === 0) {
        throw new AppError('Conflict detected. Shipment state was modified or claimed by another transaction.', 409);
      }

      // Synchronize Order status atomically within the same database transaction
      if (status === 'PICKED_UP' || status === 'IN_TRANSIT') {
        await tx.order.update({
          where: { id: existingShipment.orderId },
          data: { status: 'IN_TRANSIT', version: { increment: 1 } },
        });
      } else if (status === 'DELIVERED') {
        await tx.order.update({
          where: { id: existingShipment.orderId },
          data: { status: 'DELIVERED', version: { increment: 1 } },
        });
      }

      return tx.shipment.findUnique({
        where: { id: shipmentId },
        include: {
          distributor: {
            select: { id: true, firstName: true, lastName: true, phone: true, email: true },
          },
        },
      });
    });

    if (!shipment) {
      throw new AppError('Shipment not found after update', 404);
    }

    // Record immutable hash-chained ledger entries for every real logistics milestone
    const order = await prisma.order.findUnique({
      where: { id: shipment.orderId },
      include: {
        items: {
          include: {
            product: { include: { crop: { include: { farm: true } } } },
          },
        },
      },
    });

    if (order) {
      const originFarm = order.items[0]?.product?.crop?.farm;
      const effectiveLoc = currentLocation || existingShipment.currentLocation || (status === 'DELIVERED' ? order.shippingAddress : getFarmAddress(originFarm));

      if (status === 'PICKED_UP' || status === 'IN_TRANSIT') {
        for (const item of order.items) {
          appendImmutableLedgerEntry({
            cropId: item.product?.cropId || null,
            productId: item.productId,
            farmerId: originFarm?.userId || null,
            consumerId: order.consumerId,
            distributorId: req.user!.id,
            orderId: order.id,
            shipmentId: shipment.id,
            action: status === 'PICKED_UP' ? 'SHIPMENT_PICKED_UP' : 'IN_TRANSIT_UPDATE',
            amountInr: parseFloat((item.price * item.quantity).toFixed(2)),
            actorId: req.user!.id,
            eventType: 'SHIPPED',
            location: effectiveLoc,
            description: status === 'PICKED_UP'
              ? `Picked up ${item.quantity}kg ${item.product?.name || 'produce'} from ${originFarm?.name || 'origin farm'} for Order #${order.id.slice(-6).toUpperCase()}.`
              : `Order #${order.id.slice(-6).toUpperCase()} (${item.product?.name || 'produce'}) in transit at ${effectiveLoc}.`,
            snapshot: {
              orderId: order.id,
              shipmentId: shipment.id,
              shipmentStatus: status,
              location: effectiveLoc,
              productName: item.product?.name || 'produce',
            },
          }).catch((err) => {
            console.warn('[Shipment] Immutable SHIPPED ledger note:', err?.message || err);
          });
        }
      } else if (status === 'DELIVERED') {
        const hasRpcConfigured = Boolean(
          process.env.POLYGON_RPC_URL || process.env.RPC_URL || process.env.BLOCKCHAIN_NETWORK
        );
        for (const item of order.items) {
          const metadata = {
            orderId: order.id,
            shipmentId: shipment.id,
            deliveredAt: new Date().toISOString(),
            productName: item.product?.name || 'produce',
          };

          appendImmutableLedgerEntry({
            cropId: item.product?.cropId || null,
            productId: item.productId,
            farmerId: originFarm?.userId || null,
            consumerId: order.consumerId,
            distributorId: req.user!.id,
            orderId: order.id,
            shipmentId: shipment.id,
            action: 'ORDER_DELIVERED',
            amountInr: parseFloat((item.price * item.quantity).toFixed(2)),
            actorId: req.user!.id,
            eventType: 'RECEIVED',
            location: effectiveLoc,
            description: `Delivered ${item.quantity}kg ${item.product?.name || 'produce'} for Order #${order.id.slice(-6).toUpperCase()} to ${order.shippingAddress}.`,
            snapshot: metadata,
          }).catch((err) => {
            console.warn('[Shipment] Immutable RECEIVED ledger note:', err?.message || err);
          });

          // Route delivery event through eventLifecycleService only when RPC is configured (avoids duplicate unchained rows)
          if (hasRpcConfigured) {
            eventLifecycleService.recordAndPersistEvent({
              batchId: item.productId,
              productId: item.productId,
              eventType: 'RECEIVED',
              evidence: metadata,
              actorId: req.user!.id,
              location: effectiveLoc,
              idempotencyKey: `idem-shipment-${shipment.id}-${item.productId}-DELIVERED`,
            }).catch((err) => {
              console.warn(`[Shipment] Blockchain anchoring unavailable for delivered product ${item.productId}:`, err);
            });
          }
        }
      }
    }

    res.json({
      success: true,
      message: 'Shipment status updated successfully',
      data: shipment,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Failed to update shipment status', 500);
  }
};

/**
 * Get all available shipments (for distributors to claim)
 */
export const getAvailableShipments = async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role !== 'DISTRIBUTOR' && req.user!.role !== 'ADMIN') {
      throw new AppError('Access restricted to distributors', 403);
    }
    const shipments = await prisma.shipment.findMany({
      where: {
        status: 'ASSIGNED',
        OR: [
          { distributorId: null },
          { distributorId: { isSet: false } }
        ]
      },
      include: {
        order: {
          include: {
            consumer: {
              select: { firstName: true, lastName: true, phone: true, email: true },
            },
            items: {
              include: {
                product: {
                  include: {
                    crop: {
                      include: {
                        farm: {
                          include: {
                            user: {
                              select: { firstName: true, lastName: true, phone: true, email: true },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      // Strict FIFO pickup queue: oldest packed order is #1 for ALL distributors regardless of count
      orderBy: { updatedAt: 'asc' },
    });

    const formattedShipments = shipments.map(shipment => {
      const originFarm = shipment.order.items[0]?.product?.crop?.farm;
      const originFarmer = originFarm?.user;
      const farmAddress = getFarmAddress(originFarm);
      return {
        id: shipment.id,
        status: shipment.status,
        currentLocation: shipment.currentLocation || farmAddress,
        pickupLocation: `${originFarm?.name || 'Origin Farm'} — ${farmAddress}`,
        deliveryLocation: shipment.order.shippingAddress,
        estimatedDelivery: shipment.estimatedDelivery,
        createdAt: shipment.createdAt,
        pickup: {
          farmName: originFarm?.name || 'Origin Farm',
          address: farmAddress,
          farmerName: originFarmer ? `${originFarmer.firstName} ${originFarmer.lastName}` : 'Farmer',
          farmerPhone: originFarmer?.phone || null,
          farmerEmail: originFarmer?.email || null,
        },
        dropoff: {
          consumerName: `${shipment.order.consumer.firstName} ${shipment.order.consumer.lastName}`,
          address: shipment.order.shippingAddress,
          consumerPhone: shipment.order.consumer.phone || null,
          consumerEmail: shipment.order.consumer.email || null,
        },
        order: {
          id: shipment.order.id,
          status: shipment.order.status,
          totalPrice: shipment.order.totalPrice,
          consumerName: `${shipment.order.consumer.firstName} ${shipment.order.consumer.lastName}`,
          items: shipment.order.items.map(item => ({
            productId: item.productId,
            name: item.product.name,
            quantity: item.quantity,
            imageUrl: item.product.imageUrl || item.product.crop?.imageUrl || null,
            cropType: item.product.crop?.type || 'OTHER',
            farmName: item.product.crop.farm.name,
            farmAddress: getFarmAddress(item.product.crop.farm),
          })),
        },
      };
    });

    res.json({
      success: true,
      data: formattedShipments,
    });
  } catch (error) {
    throw new AppError('Failed to fetch available shipments', 500);
  }
};

/**
 * Claim a shipment (assign to current distributor)
 */
export const claimShipment = async (req: AuthRequest, res: Response) => {
  try {
    const { shipmentId } = req.body;
    const userId = req.user!.id;
    const userRole = req.user!.role;

    if (!shipmentId) {
      throw new AppError('Shipment ID is required', 400);
    }

    // P0 Gate 3: Require distributor role
    if (userRole !== 'DISTRIBUTOR') {
      throw new AppError('Only distributors are authorized to claim shipments', 403);
    }

    // P0 Gate 3: Concurrency-safe atomic claim
    const updateResult = await prisma.shipment.updateMany({
      where: {
        id: shipmentId,
        status: 'ASSIGNED',
        OR: [
          { distributorId: null },
          { distributorId: { isSet: false } }
        ]
      },
      data: {
        distributorId: userId,
        version: { increment: 1 }
      }
    });

    if (updateResult.count === 0) {
      const existingShipment = await prisma.shipment.findUnique({
        where: { id: shipmentId }
      });

      if (!existingShipment) {
        throw new AppError('Shipment not found', 404);
      }
      if (existingShipment.distributorId) {
        throw new AppError('Shipment is already claimed by another distributor', 409);
      }
      if (existingShipment.status !== 'ASSIGNED') {
        throw new AppError(`Shipment is in status '${existingShipment.status}' and cannot be claimed (must be ASSIGNED)`, 400);
      }
      throw new AppError('Unable to claim shipment', 400);
    }

    const shipment = await prisma.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: { include: { crop: { include: { farm: true } } } },
              },
            },
          },
        },
      },
    });

    // Record immutable hash-chained ledger block when distributor claims a shipment
    if (shipment?.order) {
      const firstItem = shipment.order.items?.[0];
      const originFarm = firstItem?.product?.crop?.farm;
      appendImmutableLedgerEntry({
        cropId: firstItem?.product?.cropId || null,
        productId: firstItem?.productId || null,
        farmerId: originFarm?.userId || null,
        consumerId: shipment.order.consumerId,
        distributorId: userId,
        orderId: shipment.orderId,
        shipmentId: shipment.id,
        action: 'SHIPMENT_CLAIMED',
        amountInr: parseFloat((shipment.order.totalPrice || 0).toFixed(2)),
        actorId: userId,
        eventType: 'SHIPPED',
        location: shipment.currentLocation || getFarmAddress(originFarm),
        description: `Distributor claimed Order #${shipment.orderId.slice(-6).toUpperCase()} for pickup from ${originFarm?.name || 'Origin Farm'}.`,
        snapshot: {
          shipmentId: shipment.id,
          orderId: shipment.orderId,
          productName: firstItem?.product?.name || 'produce',
          itemsCount: shipment.order.items.length,
        },
      }).catch((err) => {
        console.warn('[Shipment] Immutable SHIPMENT_CLAIMED ledger note:', err?.message || err);
      });
    }

    res.json({
      success: true,
      message: 'Shipment claimed successfully',
      data: shipment,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Failed to claim shipment', 500);
  }
};
