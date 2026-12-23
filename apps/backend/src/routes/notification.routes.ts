import { Router, Response } from 'express';
import prisma from '../database/prisma';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();

interface FeedItem {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  title: string;
  message: string;
  timestamp: string;
  link?: string;
}

function shortId(id: string): string {
  return id ? id.slice(-6).toUpperCase() : 'ORDER';
}

function getFarmAddress(farm: any): string {
  if (!farm) return 'Origin Farm';
  const loc = farm.location;
  if (loc && typeof loc === 'object' && loc.address) return String(loc.address);
  if (typeof loc === 'string' && loc.trim()) return loc.trim();
  return farm.name || 'Origin Farm';
}

/**
 * GET /api/v1/notifications/feed
 * Derives live, role-scoped notifications directly from database records
 * so every order, pack, pickup, transit update, and delivery notifies the right role.
 */
router.get('/feed', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const role = req.user!.role;
    const items: FeedItem[] = [];

    if (role === 'FARMER') {
      const orders = await prisma.order.findMany({
        where: {
          items: {
            some: {
              product: {
                crop: {
                  farm: { userId },
                },
              },
            },
          },
        },
        include: {
          consumer: { select: { firstName: true, lastName: true } },
          items: {
            include: {
              product: {
                include: { crop: { include: { farm: true } } },
              },
            },
          },
          shipment: {
            include: {
              distributor: { select: { firstName: true, lastName: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 12,
      });

      for (const o of orders) {
        const consumerName = o.consumer ? `${o.consumer.firstName} ${o.consumer.lastName}` : 'Customer';
        const firstItem = o.items[0];
        const summary = firstItem
          ? `${firstItem.quantity}kg ${firstItem.product?.name || 'produce'}${o.items.length > 1 ? ` +${o.items.length - 1} more` : ''}`
          : 'farm produce';
        const code = `#${shortId(o.id)}`;
        const shipStatus = o.shipment?.status;
        const distName = o.shipment?.distributor
          ? `${o.shipment.distributor.firstName} ${o.shipment.distributor.lastName}`
          : null;

        if (shipStatus === 'DELIVERED') {
          items.push({
            id: `farmer-del-${o.id}`,
            type: 'success',
            title: `Order ${code} Delivered`,
            message: `${summary} delivered to ${consumerName}${distName ? ` by ${distName}` : ''}.`,
            timestamp: (o.shipment?.actualDelivery || o.shipment?.updatedAt || o.updatedAt).toISOString(),
            link: '/farmer/dashboard?tab=orders',
          });
        } else if (shipStatus === 'IN_TRANSIT' || shipStatus === 'PICKED_UP') {
          items.push({
            id: `farmer-tr-${o.id}-${shipStatus}`,
            type: 'info',
            title: `Order ${code} ${shipStatus === 'PICKED_UP' ? 'Picked Up' : 'In Transit'}`,
            message: `${distName || 'Distributor'} is delivering ${summary} to ${consumerName}.`,
            timestamp: (o.shipment?.updatedAt || o.updatedAt).toISOString(),
            link: '/farmer/dashboard?tab=orders',
          });
        } else if (shipStatus === 'ASSIGNED' && distName) {
          items.push({
            id: `farmer-claimed-${o.id}`,
            type: 'info',
            title: `Distributor Assigned (${code})`,
            message: `${distName} claimed pickup for ${summary}. Please keep the parcel ready.`,
            timestamp: (o.shipment?.updatedAt || o.updatedAt).toISOString(),
            link: '/farmer/dashboard?tab=orders',
          });
        } else if (o.status === 'PROCESSING' || shipStatus === 'ASSIGNED') {
          items.push({
            id: `farmer-pack-${o.id}`,
            type: 'info',
            title: `Packed & Waiting Pickup (${code})`,
            message: `${summary} is ready for distributor pickup.`,
            timestamp: (o.shipment?.updatedAt || o.updatedAt).toISOString(),
            link: '/farmer/dashboard?tab=orders',
          });
        } else if (o.status === 'PAID' || o.status === 'PENDING') {
          items.push({
            id: `farmer-new-${o.id}`,
            type: 'warning',
            title: `New Order ${code} — Pack Now`,
            message: `${consumerName} ordered ${summary} (₹${o.totalPrice.toFixed(2)}). Open Orders to pack & dispatch.`,
            timestamp: o.createdAt.toISOString(),
            link: '/farmer/dashboard?tab=orders',
          });
        }
      }

      const recentHarvests = await prisma.crop.findMany({
        where: { farm: { userId }, growthStage: 'HARVESTED' },
        orderBy: { updatedAt: 'desc' },
        take: 4,
      });
      for (const c of recentHarvests) {
        items.push({
          id: `farmer-crop-${c.id}`,
          type: 'success',
          title: `${c.name} Live on Marketplace`,
          message: `Harvested batch is live for consumers to inspect and purchase.`,
          timestamp: c.updatedAt.toISOString(),
          link: '/marketplace',
        });
      }
    } else if (role === 'DISTRIBUTOR') {
      // 1. Unclaimed pickups waiting at farms
      const available = await prisma.shipment.findMany({
        where: {
          status: 'ASSIGNED',
          OR: [{ distributorId: null }, { distributorId: { isSet: false } }],
        },
        include: {
          order: {
            include: {
              items: {
                include: {
                  product: {
                    include: { crop: { include: { farm: true } } },
                  },
                },
              },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 8,
      });

      for (const s of available) {
        const farm = s.order?.items?.[0]?.product?.crop?.farm;
        const farmLabel = farm?.name || 'Farm';
        const farmAddr = getFarmAddress(farm);
        items.push({
          id: `dist-avail-${s.id}`,
          type: 'warning',
          title: `Pickup Available (#${shortId(s.orderId)})`,
          message: `Pick up from ${farmLabel} (${farmAddr}) → deliver to ${s.order.shippingAddress}.`,
          timestamp: s.updatedAt.toISOString(),
          link: '/distributor/dashboard',
        });
      }

      // 2. Distributor's own active / delivered shipments
      const mine = await prisma.shipment.findMany({
        where: { distributorId: userId },
        include: {
          order: {
            include: {
              consumer: { select: { firstName: true, lastName: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 8,
      });

      for (const s of mine) {
        const consumerName = s.order?.consumer
          ? `${s.order.consumer.firstName} ${s.order.consumer.lastName}`
          : 'Consumer';
        items.push({
          id: `dist-mine-${s.id}-${s.status}`,
          type: s.status === 'DELIVERED' ? 'success' : 'info',
          title: `Shipment #${shortId(s.orderId)}: ${s.status.replace('_', ' ')}`,
          message: s.status === 'DELIVERED'
            ? `Successfully delivered to ${consumerName}.`
            : `Destination: ${s.order.shippingAddress}`,
          timestamp: (s.actualDelivery || s.updatedAt).toISOString(),
          link: '/distributor/dashboard',
        });
      }
    } else if (role === 'CONSUMER') {
      const orders = await prisma.order.findMany({
        where: { consumerId: userId },
        include: {
          items: { include: { product: { select: { id: true, name: true } } } },
          shipment: {
            include: {
              distributor: { select: { firstName: true, lastName: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 12,
      });

      for (const o of orders) {
        const code = `#${shortId(o.id)}`;
        const firstProduct = o.items[0]?.product?.name || 'your order';
        const shipStatus = o.shipment?.status;
        const distName = o.shipment?.distributor
          ? `${o.shipment.distributor.firstName} ${o.shipment.distributor.lastName}`
          : null;

        if (shipStatus === 'DELIVERED' || o.status === 'DELIVERED') {
          items.push({
            id: `cons-del-${o.id}`,
            type: 'success',
            title: `Delivered: Order ${code}`,
            message: `${firstProduct} has been delivered to ${o.shippingAddress}.`,
            timestamp: (o.shipment?.actualDelivery || o.shipment?.updatedAt || o.updatedAt).toISOString(),
            link: '/marketplace?orders=open',
          });
        } else if (shipStatus === 'IN_TRANSIT') {
          items.push({
            id: `cons-tr-${o.id}`,
            type: 'info',
            title: `In Transit: Order ${code}`,
            message: `${distName || 'Your distributor'} is en route${o.shipment?.currentLocation ? ` (at ${o.shipment.currentLocation})` : ''}.`,
            timestamp: (o.shipment?.updatedAt || o.updatedAt).toISOString(),
            link: '/marketplace?orders=open',
          });
        } else if (shipStatus === 'PICKED_UP') {
          items.push({
            id: `cons-pu-${o.id}`,
            type: 'info',
            title: `Picked Up: Order ${code}`,
            message: `${distName || 'Distributor'} picked up ${firstProduct} from the farm.`,
            timestamp: (o.shipment?.updatedAt || o.updatedAt).toISOString(),
            link: '/marketplace?orders=open',
          });
        } else if (shipStatus === 'ASSIGNED' || o.status === 'PROCESSING') {
          items.push({
            id: `cons-pack-${o.id}`,
            type: 'info',
            title: `Packed by Farmer: Order ${code}`,
            message: distName
              ? `${distName} is assigned to pick up ${firstProduct}.`
              : `Farmer packed ${firstProduct} — waiting for distributor pickup.`,
            timestamp: (o.shipment?.updatedAt || o.updatedAt).toISOString(),
            link: '/marketplace?orders=open',
          });
        } else {
          items.push({
            id: `cons-new-${o.id}`,
            type: 'success',
            title: `Order Confirmed: ${code}`,
            message: `We notified the farmer to pack ${firstProduct}. Track progress in My Orders.`,
            timestamp: o.createdAt.toISOString(),
            link: '/marketplace?orders=open',
          });
        }
      }

      // Freshly listed products from farmers
      const freshProducts = await prisma.product.findMany({
        where: { status: 'ACTIVE', quantity: { gt: 0 } },
        orderBy: { updatedAt: 'desc' },
        take: 3,
      });
      for (const p of freshProducts) {
        items.push({
          id: `cons-prod-${p.id}`,
          type: 'success',
          title: `Fresh Harvest Available`,
          message: `${p.name} — ₹${p.price}/kg (${p.quantity} kg in stock).`,
          timestamp: p.updatedAt.toISOString(),
          link: '/marketplace',
        });
      }
    } else if (role === 'ADMIN') {
      const [recentOrders, recentEvents] = await Promise.all([
        prisma.order.findMany({
          include: {
            consumer: { select: { firstName: true, lastName: true } },
            shipment: true,
          },
          orderBy: { updatedAt: 'desc' },
          take: 6,
        }),
        prisma.supplyChainEvent.findMany({
          include: { product: { select: { name: true } }, crop: { select: { name: true } } },
          orderBy: { timestamp: 'desc' },
          take: 6,
        }),
      ]);

      for (const o of recentOrders) {
        const consumerName = o.consumer ? `${o.consumer.firstName} ${o.consumer.lastName}` : 'Consumer';
        items.push({
          id: `adm-ord-${o.id}-${o.status}`,
          type: o.status === 'DELIVERED' ? 'success' : 'info',
          title: `Order #${shortId(o.id)} • ${o.shipment?.status || o.status}`,
          message: `${consumerName} • ₹${o.totalPrice.toFixed(2)}`,
          timestamp: o.updatedAt.toISOString(),
          link: '/admin/dashboard',
        });
      }
      for (const e of recentEvents) {
        const label = e.product?.name || e.crop?.name || 'Farm Batch';
        items.push({
          id: `adm-evt-${e.id}`,
          type: 'success',
          title: `Ledger: ${e.eventType.replace('_', ' ')}`,
          message: `${label}${e.location ? ` at ${e.location}` : ''}`,
          timestamp: e.timestamp.toISOString(),
          link: '/blockchain',
        });
      }
    }

    items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    res.json({
      success: true,
      data: items.slice(0, 15),
    });
  } catch (error: any) {
    console.error('[Notifications] Failed to build live feed:', error);
    res.status(500).json({ success: false, message: 'Failed to load notifications' });
  }
});

export default router;
