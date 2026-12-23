import { Response } from 'express';
import prisma from '../database/prisma';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { blockchainService } from '../services/blockchain.service';
import { processSuccessfulPayment } from './payment.controller';
import { appendImmutableLedgerEntry } from './supplyChain.controller';

import Stripe from 'stripe';

function getFarmAddress(farm: any): string {
  if (!farm) return 'Origin Farm';
  const loc = farm.location;
  if (loc && typeof loc === 'object' && loc.address) return String(loc.address);
  if (typeof loc === 'string' && loc.trim()) return loc.trim();
  return farm.name || 'Origin Farm';
}

let stripe: Stripe | undefined;
if (process.env.STRIPE_SECRET_KEY) {
  stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
    apiVersion: '2023-10-16' as any,
  });
}

/**
 * Create order from cart
 */
export const createOrder = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const { shippingAddress, productId, quantity, items } = req.body;

    if (!shippingAddress) {
      throw new AppError('Shipping address is required', 400);
    }

    // Smart multi-farmer inventory allocation:
    // If Farmer 1 has 100kg & Farmer 2 has 80kg of the same product name,
    // allow consumers to order up to 180kg total and split OrderItems across both farmers.
    const allocateProductAcrossFarmers = async (
      requestedProductId: string,
      requestedQuantity: number
    ) => {
      const qty = Number(requestedQuantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new AppError('Quantity must be greater than 0', 400);
      }

      const primary = await prisma.product.findUnique({ where: { id: requestedProductId } });
      if (!primary) throw new AppError(`Product ${requestedProductId} not found`, 404);

      const normName = (primary.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const allActive = await prisma.product.findMany({
        where: { status: 'ACTIVE', quantity: { gt: 0 } },
        orderBy: { createdAt: 'asc' },
      });

      // Strict FIFO allocation across ANY number of farmers (oldest harvest batch sells first,
      // regardless of whether there are 2, 10, or 100 farmers supplying this product).
      const matching = allActive
        .filter((p) => (p.name || '').trim().toLowerCase().replace(/\s+/g, ' ') === normName)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

      const combinedStock = matching.reduce((sum, p) => sum + Math.max(0, Number(p.quantity) || 0), 0);

      if (qty > combinedStock) {
        if (combinedStock <= 0) {
          throw new AppError(`${primary.name} is currently Out of Stock.`, 400);
        }
        if (combinedStock < 5) {
          throw new AppError(`Out of stock for that quantity. Only ${combinedStock} kg of ${primary.name} left.`, 400);
        }
        throw new AppError(`Out of stock for that quantity. Requested ${qty} kg of ${primary.name} exceeds available stock.`, 400);
      }

      const allocations: { productId: string; quantity: number; product: any }[] = [];
      let remaining = qty;
      for (const supplierProd of matching) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, Number(supplierProd.quantity) || 0);
        if (take > 0) {
          allocations.push({
            productId: supplierProd.id,
            quantity: take,
            product: supplierProd,
          });
          remaining = parseFloat((remaining - take).toFixed(4));
        }
      }
      return allocations;
    };

    let itemsToProcess: any[] = [];

    if (productId && quantity) {
      // Direct buy flow with multi-farmer pooling
      itemsToProcess = await allocateProductAcrossFarmers(productId, Number(quantity));
    } else if (items && Array.isArray(items) && items.length > 0) {
      // Cart flow from frontend with multi-farmer pooling
      for (const item of items) {
        const allocated = await allocateProductAcrossFarmers(item.productId, Number(item.quantity));
        itemsToProcess.push(...allocated);
      }
    } else {
      throw new AppError('No items to process', 400);
    }

    // Calculate total price securely
    let totalPrice = 0;
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];

    for (const item of itemsToProcess) {
      // Base price + 5% distributor commission
      const itemPrice = parseFloat((item.product.price * 1.05).toFixed(2));
      totalPrice += itemPrice * item.quantity;

      lineItems.push({
        price_data: {
          currency: 'inr',
          product_data: {
            name: item.product.name,
            metadata: {
              productId: item.productId
            }
          },
          unit_amount: Math.round(itemPrice * 100), // Stripe expects amounts in cents/paise
        },
        quantity: item.quantity,
      });
    }

    // Create order, but DO NOT decrease stock yet.
    const order = await prisma.$transaction(async (tx) => {
      // Create the order
      const newOrder = await tx.order.create({
        data: {
          consumerId: userId,
          status: 'PENDING',
          paymentStatus: 'UNPAID',
          totalPrice,
          shippingAddress,
          items: {
            create: itemsToProcess.map(item => ({
              productId: item.productId,
              quantity: item.quantity,
              price: parseFloat((item.product.price * 1.05).toFixed(2)),
            })),
          },
        },
        include: {
          items: {
            include: {
              product: {
                include: {
                  crop: {
                    include: {
                      farm: {
                        include: { user: { select: { firstName: true, lastName: true } } }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      });

      return newOrder;
    });

    // Record immutable hash-chained ledger block for order placement (consumer + farmer visibility)
    for (const item of order.items) {
      const originFarm = item.product?.crop?.farm;
      appendImmutableLedgerEntry({
        cropId: item.product?.cropId || null,
        productId: item.productId,
        farmerId: originFarm?.userId || null,
        consumerId: userId,
        orderId: order.id,
        action: 'ORDER_PLACED',
        amountInr: parseFloat((item.price * item.quantity).toFixed(2)),
        actorId: userId,
        eventType: 'RETAIL',
        location: shippingAddress,
        description: `Consumer placed Order #${order.id.slice(-6).toUpperCase()} for ${item.quantity}kg ${item.product?.name || 'produce'} (₹${(item.price * item.quantity).toFixed(2)}).`,
        snapshot: {
          orderTotalInr: parseFloat(order.totalPrice.toFixed(2)),
          quantity: item.quantity,
          unitPriceInr: item.price,
          productName: item.product?.name || 'produce',
          shippingAddress,
        },
      }).catch((err) => {
        console.warn('[OrderController] Immutable ORDER_PLACED ledger note:', err?.message || err);
      });
    }

    // Create Stripe Checkout session
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    
    // Allow simulated instant checkout if MOCK_PAYMENT=true or placeholder/missing key in demo mode
    const isPlaceholderKey = 
      !process.env.STRIPE_SECRET_KEY ||
      !stripe ||
      process.env.STRIPE_SECRET_KEY === 'sk_test_123' ||
      process.env.STRIPE_SECRET_KEY.startsWith('sk_test_123') ||
      process.env.MOCK_PAYMENT === 'true' ||
      process.env.STRIPE_SECRET_KEY.length < 30;

    if ((!process.env.STRIPE_SECRET_KEY || !stripe) && process.env.MOCK_PAYMENT !== 'true') {
      throw new AppError('Payment gateway (Stripe) is not configured on the server.', 503);
    }

    const mockSessionId = `cs_mock_${order.id}`;

    if (!isPlaceholderKey) {
      try {
        const session = await stripe.checkout.sessions.create({
          payment_method_types: ['card'],
          line_items: lineItems,
          mode: 'payment',
          success_url: `${frontendUrl}/marketplace?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${frontendUrl}/marketplace`,
          client_reference_id: order.id,
          metadata: {
            orderId: order.id,
            userId: userId,
          }
        });

        // Update order with session ID
        await prisma.order.update({
          where: { id: order.id },
          data: { stripeSessionId: session.id }
        });

        return res.status(201).json({
          success: true,
          message: 'Order created, redirecting to payment',
          data: {
            ...order,
            checkoutUrl: session.url
          },
        });
      } catch (stripeErr: any) {
        console.warn('[OrderController] Stripe checkout session creation failed:', stripeErr.message);
        if (process.env.NODE_ENV === 'production' && !stripeErr.message?.includes('Invalid API Key')) {
          throw stripeErr;
        }
        console.info('[OrderController] Falling back to simulated instant checkout.');
      }
    }

    // Fallback or Dummy Key mode: Auto-fulfill payment instantly
    const mockSession = {
      id: mockSessionId,
      amount_total: Math.round(totalPrice * 100),
      currency: 'inr',
      payment_intent: `pi_mock_${order.id}`,
      metadata: {
        orderId: order.id,
        userId: userId,
      }
    } as unknown as Stripe.Checkout.Session;

    await prisma.order.update({
      where: { id: order.id },
      data: { stripeSessionId: mockSessionId }
    });

    await processSuccessfulPayment(order.id, mockSession, userId);

    const completedOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: {
        items: {
          include: {
            product: {
              include: {
                crop: {
                  include: {
                    farm: {
                      include: { user: { select: { firstName: true, lastName: true } } }
                    }
                  }
                }
              }
            }
          }
        },
        shipment: true,
      }
    });

    res.status(201).json({
      success: true,
      message: 'Order created and payment completed successfully',
      data: {
        ...(completedOrder || order),
        status: 'PAID',
        paymentStatus: 'PAID',
        stripeSessionId: mockSessionId,
        checkoutUrl: null,
      },
    });
  } catch (error: any) {
    console.error('Order creation error:', error);
    if (error instanceof AppError) throw error;
    throw new AppError('Failed to create order: ' + error.message, 500);
  }
};

/**
 * Get consumer's orders
 */
export const getMyOrders = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;

    const orders = await prisma.order.findMany({
      where: { consumerId: userId },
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
                          select: {
                            firstName: true,
                            lastName: true,
                            phone: true,
                            email: true,
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        },
        shipment: {
          include: {
            distributor: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                phone: true,
                email: true,
              }
            }
          }
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const formattedOrders = orders.map(order => {
      const originFarm = order.items[0]?.product?.crop?.farm;
      const originFarmer = originFarm?.user;
      return {
        id: order.id,
        status: order.status,
        paymentStatus: order.paymentStatus,
        totalPrice: order.totalPrice,
        shippingAddress: order.shippingAddress,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        origin: originFarm ? {
          farmName: originFarm.name,
          address: getFarmAddress(originFarm),
          farmerName: originFarmer ? `${originFarmer.firstName} ${originFarmer.lastName}` : 'Farmer',
          farmerPhone: originFarmer?.phone || null,
        } : null,
        items: order.items.map(item => ({
          productId: item.productId,
          cropId: item.product?.cropId || null,
          name: item.product?.name || 'Unknown Product',
          quantity: item.quantity,
          price: item.price,
          farmName: item.product?.crop?.farm?.name || (item.product?.crop?.farm?.user ? `${item.product.crop.farm.user.firstName} ${item.product.crop.farm.user.lastName}'s Farm` : 'Unknown Farm'),
          farmAddress: getFarmAddress(item.product?.crop?.farm),
          farmerName: item.product?.crop?.farm?.user ? `${item.product.crop.farm.user.firstName} ${item.product.crop.farm.user.lastName}` : 'Farmer',
          farmerPhone: item.product?.crop?.farm?.user?.phone || null,
          image: item.product?.imageUrl || item.product?.crop?.imageUrl || getEmojiForCrop(item.product?.crop?.type || 'OTHER'),
          imageUrl: item.product?.imageUrl || item.product?.crop?.imageUrl || null,
          cropType: item.product?.crop?.type || 'OTHER',
        })),
        shipment: order.shipment ? {
          id: order.shipment.id,
          status: order.shipment.status,
          currentLocation: order.shipment.currentLocation,
          estimatedDelivery: order.shipment.estimatedDelivery,
          actualDelivery: order.shipment.actualDelivery,
          updatedAt: order.shipment.updatedAt,
          distributor: order.shipment.distributor ? {
            id: order.shipment.distributor.id,
            name: `${order.shipment.distributor.firstName} ${order.shipment.distributor.lastName}`,
            phone: order.shipment.distributor.phone || null,
            email: order.shipment.distributor.email || null,
          } : null,
        } : null,
      };
    });

    res.json({
      success: true,
      data: formattedOrders,
    });
  } catch (error) {
    throw new AppError('Failed to fetch orders', 500);
  }
};

/**
 * Get farmer's orders (orders containing their products)
 */
export const getFarmerOrders = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;

    // Find all products belonging to this farmer
    const farmerProducts = await prisma.product.findMany({
      where: {
        crop: {
          farm: {
            userId,
          },
        },
      },
      select: { id: true },
    });

    const productIds = farmerProducts.map(p => p.id);

    if (productIds.length === 0) {
      return res.json({
        success: true,
        data: [],
      });
    }

    // Get all orders containing these products
    const orders = await prisma.order.findMany({
      where: {
        items: {
          some: {
            productId: { in: productIds },
          },
        },
      },
      include: {
        items: {
          include: {
            product: {
              include: {
                crop: {
                  include: {
                    farm: true,
                  }
                },
              }
            }
          }
        },
        consumer: {
          select: {
            firstName: true,
            lastName: true,
            phone: true,
            email: true,
          }
        },
        shipment: {
          include: {
            distributor: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                phone: true,
                email: true,
              }
            }
          }
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    // Strict FIFO order queue: unpacked orders first (oldest consumer order #1 to pack),
    // followed by already-processed/delivered orders (most recently updated first).
    const formattedOrders = orders
      .map(order => ({
      id: order.id,
      status: order.status,
      paymentStatus: order.paymentStatus,
      totalPrice: order.totalPrice,
      shippingAddress: order.shippingAddress,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      consumerName: `${order.consumer.firstName} ${order.consumer.lastName}`,
      consumerPhone: order.consumer.phone || null,
      consumerEmail: order.consumer.email || null,
      items: order.items
        .filter(item => productIds.includes(item.productId))
        .map(item => ({
          productId: item.productId,
          cropId: item.product.cropId,
          name: item.product.name,
          quantity: item.quantity,
          price: item.price,
          imageUrl: item.product.imageUrl || item.product.crop?.imageUrl || null,
          cropType: item.product.crop?.type || 'OTHER',
          farmAddress: getFarmAddress(item.product.crop?.farm),
        })),
      shipment: order.shipment ? {
        id: order.shipment.id,
        status: order.shipment.status,
        currentLocation: order.shipment.currentLocation,
        estimatedDelivery: order.shipment.estimatedDelivery,
        actualDelivery: order.shipment.actualDelivery,
        updatedAt: order.shipment.updatedAt,
        distributor: order.shipment.distributor ? {
          id: order.shipment.distributor.id,
          name: `${order.shipment.distributor.firstName} ${order.shipment.distributor.lastName}`,
          phone: order.shipment.distributor.phone || null,
          email: order.shipment.distributor.email || null,
        } : null,
      } : null,
    }))
      .sort((a, b) => {
        const aNeedsPack = a.status === 'PAID' || (a.status === 'PENDING' && a.paymentStatus === 'PAID') ? 0 : 1;
        const bNeedsPack = b.status === 'PAID' || (b.status === 'PENDING' && b.paymentStatus === 'PAID') ? 0 : 1;
        if (aNeedsPack !== bNeedsPack) return aNeedsPack - bNeedsPack;
        if (aNeedsPack === 0) {
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        }
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });

    res.json({
      success: true,
      data: formattedOrders,
    });
  } catch (error) {
    throw new AppError('Failed to fetch farmer orders', 500);
  }
};

/**
 * Explicit state transition policy for orders
 */
const VALID_ORDER_TRANSITIONS: Record<string, string[]> = {
  'PENDING': ['PROCESSING', 'CANCELLED'], // 'PROCESSING' only allowed if paymentStatus === 'PAID'
  'PAID': ['PROCESSING', 'CANCELLED'],
  'PROCESSING': ['IN_TRANSIT', 'CANCELLED'],
  'IN_TRANSIT': ['DELIVERED'],
  'DELIVERED': [],
  'CANCELLED': [],
  'FAILED': []
};

/**
 * Get order by ID (with strict role-based ownership authorization)
 */
export const getOrderById = async (req: AuthRequest, res: Response) => {
  try {
    const { orderId } = req.params;
    const userId = req.user!.id;
    const userRole = req.user!.role;

    if (!orderId) {
      throw new AppError('Order ID is required', 400);
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            product: {
              include: {
                crop: {
                  include: {
                    farm: {
                      include: {
                        user: { select: { firstName: true, lastName: true, id: true } }
                      }
                    }
                  }
                }
              }
            }
          }
        },
        shipment: true,
        consumer: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
          }
        }
      }
    });

    if (!order) {
      throw new AppError('Order not found', 404);
    }

    // Role-based access control
    let isAuthorized = false;
    if (userRole === 'ADMIN') {
      isAuthorized = true;
    } else if (userRole === 'CONSUMER' && order.consumerId === userId) {
      isAuthorized = true;
    } else if (userRole === 'FARMER') {
      const hasFarmerProduct = order.items.some(
        item => item.product.crop.farm.userId === userId
      );
      if (hasFarmerProduct) {
        isAuthorized = true;
      }
    } else if (userRole === 'DISTRIBUTOR') {
      if (order.shipment && order.shipment.distributorId === userId) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      throw new AppError('Unauthorized to view this order', 403);
    }

    res.json({
      success: true,
      data: order,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Failed to fetch order', 500);
  }
};

/**
 * Update order status
 */
export const updateOrderStatus = async (req: AuthRequest, res: Response) => {
  try {
    const orderId = req.params.orderId || req.body.orderId;
    const rawStatus = req.body.status;
    const { version } = req.body;

    if (!orderId || !rawStatus) {
      throw new AppError('Order ID and status are required', 400);
    }

    // Backwards-compatible alias: old Farmer dashboard sent 'ASSIGNED' when packing for distributor
    const status = (req.user!.role === 'FARMER' && rawStatus === 'ASSIGNED') ? 'PROCESSING' : rawStatus;

    // P0 Security: Never permit manual transition to PAID or DELIVERED via this endpoint
    if (status === 'PAID') {
      throw new AppError('Order payment status cannot be set manually. It is verified strictly via payment gateway webhooks.', 403);
    }
    if (status === 'DELIVERED') {
      throw new AppError('Order delivery status cannot be updated via this endpoint. Deliveries are confirmed via distributor shipment updates.', 403);
    }

    const existingOrder = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            product: {
              include: {
                crop: {
                  include: { farm: true }
                }
              }
            }
          }
        },
        shipment: true,
      }
    });

    if (!existingOrder) {
      throw new AppError('Order not found', 404);
    }

    // Role-based state-transition policy
    const userRole = req.user!.role;
    const userId = req.user!.id;

    if (userRole === 'CONSUMER') {
      if (existingOrder.consumerId !== userId) {
        throw new AppError('Unauthorized to access or modify this order', 403);
      }
      if (status !== 'CANCELLED') {
        throw new AppError('Consumers are only permitted to cancel pending orders', 403);
      }
      if (existingOrder.status !== 'PENDING') {
        throw new AppError('Cannot cancel an order that has already been paid or processed', 400);
      }
    } else if (userRole === 'FARMER') {
      const orderWithItems = await prisma.order.findUnique({
        where: { id: orderId },
        include: { items: { include: { product: { include: { crop: { include: { farm: true } } } } } } }
      });
      const hasFarmerProduct = orderWithItems?.items.some(
        item => item.product.crop.farm.userId === userId
      );
      if (!hasFarmerProduct) {
        throw new AppError('Unauthorized to modify this order: does not contain your farm products', 403);
      }
      if (existingOrder.status === 'PENDING' && existingOrder.paymentStatus !== 'PAID') {
        throw new AppError('Cannot process an unpaid order. Payment must be confirmed first.', 400);
      }
      if (!['PROCESSING', 'CANCELLED'].includes(status)) {
        throw new AppError('Farmers are only permitted to transition orders to PROCESSING or CANCELLED', 403);
      }
    } else if (userRole === 'DISTRIBUTOR') {
      throw new AppError('Distributors must update logistics status via the shipment tracking endpoint', 403);
    } else if (userRole !== 'ADMIN') {
      throw new AppError('Unauthorized role for updating order status', 403);
    }

    // Validate against explicit transition policy
    const allowedTransitions = VALID_ORDER_TRANSITIONS[existingOrder.status] || [];
    if (!allowedTransitions.includes(status)) {
      throw new AppError(`Invalid order status transition from '${existingOrder.status}' to '${status}'`, 400);
    }

    // Concurrency-safe atomic database update wrapped in transaction
    const order = await prisma.$transaction(async (tx) => {
      const updatePredicate: any = {
        id: orderId,
        status: existingOrder.status, // Enforces exact current state in DB predicate to prevent state skipping or overwriting
      };
      if (version !== undefined) {
        updatePredicate.version = version;
      }

      const updateData: any = { 
        status,
        version: { increment: 1 } 
      };

      // Set payment status safely upon cancellation to maintain consistency with payments
      if (status === 'CANCELLED') {
        if (existingOrder.paymentStatus === 'PAID') {
          updateData.paymentStatus = 'REFUND_REQUIRED';
        } else if (existingOrder.paymentStatus === 'UNPAID') {
          updateData.paymentStatus = 'CANCELLED';
        }
      }

      const updateResult = await tx.order.updateMany({
        where: updatePredicate,
        data: updateData,
      });

      if (updateResult.count === 0) {
        throw new AppError('Conflict detected. Order has been modified by another concurrent transaction. Please refresh and try again.', 409);
      }

      // If an already-PAID order is cancelled (e.g. by farmer), restore deducted inventory
      if (status === 'CANCELLED' && existingOrder.paymentStatus === 'PAID' && existingOrder.items?.length) {
        for (const item of existingOrder.items) {
          await tx.product.update({
            where: { id: item.productId },
            data: { quantity: { increment: item.quantity } }
          });
        }
      }

      // Synchronize shipment status safely within the same database transaction
      if (status === 'PROCESSING') {
        const originFarm = existingOrder.items[0]?.product?.crop?.farm;
        const pickupAddr = getFarmAddress(originFarm);
        const estimatedDelivery = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
        const existingShip = await tx.shipment.findUnique({ where: { orderId } });

        if (!existingShip) {
          await tx.shipment.create({
            data: {
              orderId,
              status: 'ASSIGNED',
              currentLocation: pickupAddr,
              estimatedDelivery,
            }
          });
        } else if (existingShip.status === 'PENDING_FARMER') {
          await tx.shipment.update({
            where: { id: existingShip.id },
            data: {
              status: 'ASSIGNED',
              currentLocation: existingShip.currentLocation || pickupAddr,
              estimatedDelivery: existingShip.estimatedDelivery || estimatedDelivery,
              version: { increment: 1 },
            }
          });
        }
      } else if (status === 'CANCELLED') {
        await tx.shipment.updateMany({
          where: { orderId, status: { notIn: ['DELIVERED', 'CANCELLED'] } },
          data: { status: 'CANCELLED', version: { increment: 1 } }
        });
      }

      return tx.order.findUnique({
        where: { id: orderId },
        include: {
          shipment: {
            include: {
              distributor: {
                select: { id: true, firstName: true, lastName: true, phone: true, email: true }
              }
            }
          }
        }
      });
    });

    // Record immutable ledger entry when farmer packs & dispatches order for pickup
    if (status === 'PROCESSING' && existingOrder.items?.length) {
      const originFarm = existingOrder.items[0]?.product?.crop?.farm;
      const pickupAddr = getFarmAddress(originFarm);
      for (const item of existingOrder.items) {
        appendImmutableLedgerEntry({
          cropId: item.product?.cropId || null,
          productId: item.productId,
          farmerId: originFarm?.userId || req.user!.id,
          consumerId: existingOrder.consumerId,
          orderId,
          action: 'ORDER_PACKED',
          amountInr: parseFloat((item.price * item.quantity).toFixed(2)),
          actorId: req.user!.id,
          eventType: 'PACKAGED',
          location: pickupAddr,
          description: `Packed ${item.quantity}kg ${item.product?.name || 'produce'} for Order #${orderId.slice(-6).toUpperCase()}. Ready for distributor pickup.`,
          snapshot: {
            orderId,
            quantity: item.quantity,
            pickupAddress: pickupAddr,
            shippingAddress: existingOrder.shippingAddress,
            productName: item.product?.name || 'produce',
          },
        }).catch((err) => {
          console.warn('[OrderController] Immutable PACKAGED ledger note:', err?.message || err);
        });
      }
    } else if (status === 'CANCELLED') {
      const firstItem = existingOrder.items?.[0];
      const originFarm = firstItem?.product?.crop?.farm;
      appendImmutableLedgerEntry({
        cropId: firstItem?.product?.cropId || null,
        productId: firstItem?.productId || null,
        farmerId: originFarm?.userId || null,
        consumerId: existingOrder.consumerId,
        orderId,
        action: 'ORDER_CANCELLED',
        amountInr: parseFloat((existingOrder.totalPrice || 0).toFixed(2)),
        actorId: req.user!.id,
        eventType: 'QUALITY_CHECK',
        location: existingOrder.shippingAddress || 'AgroTrace Marketplace',
        description: `Order #${orderId.slice(-6).toUpperCase()} cancelled by ${req.user!.role} (₹${Number(existingOrder.totalPrice || 0).toFixed(2)}).`,
        snapshot: {
          orderId,
          previousStatus: existingOrder.status,
          cancelledByRole: req.user!.role,
        },
      }).catch((err) => {
        console.warn('[OrderController] Immutable ORDER_CANCELLED ledger note:', err?.message || err);
      });
    }

    res.json({
      success: true,
      message: status === 'PROCESSING'
        ? 'Order packed and listed for distributor pickup'
        : 'Order status updated',
      data: order,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Failed to update order status', 500);
  }
};

// Helper function to get emoji for crop type
function getEmojiForCrop(cropType: string): string {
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
