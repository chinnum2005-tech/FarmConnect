import { Router, Response } from 'express';
import { authenticate, isAdmin, AuthRequest } from '../middleware/roleCheck';
import prisma from '../database/prisma';

const router = Router();

/**
 * GET /api/v1/admin/stats
 * Real-time platform analytics for Company Admin:
 * - Gross Revenue (GMV in ₹), Platform Profit (5% fee in ₹), Farmer Payout (₹)
 * - Every sealed immutable blockchain ledger entry
 * - Real counts (no hardcoded mock metrics)
 */
router.get('/stats', authenticate, isAdmin, async (req: AuthRequest, res: Response) => {
  try {
    // 1. Core counters
    const [
      totalUsers,
      totalFarms,
      totalProducts,
      activeProducts,
      totalCrops,
      totalOrders,
      allPaidOrders,
      activeOrders,
      totalBlockchainRecords,
      recentLedgerEvents,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.farm.count(),
      prisma.product.count(),
      prisma.product.count({ where: { status: 'ACTIVE', quantity: { gt: 0 } } }),
      prisma.crop.count(),
      prisma.order.count(),
      prisma.order.findMany({
        where: {
          OR: [
            { paymentStatus: 'PAID' },
            { status: { in: ['PAID', 'PROCESSING', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED'] } },
          ],
          status: { notIn: ['CANCELLED', 'FAILED'] },
        },
        select: {
          id: true,
          status: true,
          totalPrice: true,
          createdAt: true,
        },
      }),
      prisma.order.count({
        where: {
          status: { notIn: ['DELIVERED', 'CANCELLED', 'FAILED'] },
        },
      }),
      prisma.supplyChainEvent.count(),
      prisma.supplyChainEvent.findMany({
        orderBy: [{ blockNumber: 'desc' }, { timestamp: 'desc' }],
        take: 10,
        include: {
          actor: { select: { firstName: true, lastName: true, role: true } },
          crop: { select: { name: true } },
          product: { select: { name: true } },
        },
      }),
    ]);

    // 2. Real Rupee Financial Breakdown (Checkout charges basePrice * 1.05)
    const grossRevenue = parseFloat(
      allPaidOrders.reduce((sum, o) => sum + (Number(o.totalPrice) || 0), 0).toFixed(2)
    );
    const farmerPayout = parseFloat((grossRevenue / 1.05).toFixed(2));
    const platformProfit = parseFloat((grossRevenue - farmerPayout).toFixed(2));

    const deliveredOrders = allPaidOrders.filter(
      (o) => o.status === 'DELIVERED' || o.status === 'COMPLETED'
    );
    const deliveredRevenue = parseFloat(
      deliveredOrders.reduce((sum, o) => sum + (Number(o.totalPrice) || 0), 0).toFixed(2)
    );
    const deliveredProfit = parseFloat((deliveredRevenue - deliveredRevenue / 1.05).toFixed(2));

    // Pending revenue in flight (paid but not yet delivered)
    const inFlightRevenue = parseFloat((grossRevenue - deliveredRevenue).toFixed(2));

    const verifiedPredictions = await prisma.yieldPrediction.count({
      where: { provenanceStatus: 'CONFIRMED' },
    });
    const verificationRate =
      totalCrops > 0
        ? parseFloat(((verifiedPredictions / totalCrops) * 100).toFixed(1))
        : 100.0;

    // 3. Monthly revenue & profit series derived from actual paid orders
    const monthBuckets = new Map<string, { revenue: number; profit: number; orders: number }>();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (const o of allPaidOrders) {
      const d = new Date(o.createdAt);
      const label = `${monthNames[d.getMonth()]} ${d.getFullYear().toString().slice(-2)}`;
      const cur = monthBuckets.get(label) || { revenue: 0, profit: 0, orders: 0 };
      const amt = Number(o.totalPrice) || 0;
      cur.revenue = parseFloat((cur.revenue + amt).toFixed(2));
      cur.profit = parseFloat((cur.profit + (amt - amt / 1.05)).toFixed(2));
      cur.orders += 1;
      monthBuckets.set(label, cur);
    }

    const platformStats =
      monthBuckets.size > 0
        ? Array.from(monthBuckets.entries()).map(([month, v]) => ({
            month,
            users: totalUsers,
            farms: totalFarms,
            products: activeProducts,
            revenue: v.revenue,
            profit: v.profit,
            orders: v.orders,
          }))
        : [
            {
              month: `${monthNames[new Date().getMonth()]} ${new Date().getFullYear().toString().slice(-2)}`,
              users: totalUsers,
              farms: totalFarms,
              products: activeProducts,
              revenue: grossRevenue,
              profit: platformProfit,
              orders: allPaidOrders.length,
            },
          ];

    // 4. User distribution (real counts by role)
    const [farmerCount, distributorCount, consumerCount, adminCount] = await Promise.all([
      prisma.user.count({ where: { role: 'FARMER' } }),
      prisma.user.count({ where: { role: 'DISTRIBUTOR' } }),
      prisma.user.count({ where: { role: 'CONSUMER' } }),
      prisma.user.count({ where: { role: 'ADMIN' } }),
    ]);

    const userDistribution = [
      { name: 'Farmers', value: farmerCount },
      { name: 'Distributors', value: distributorCount },
      { name: 'Consumers', value: consumerCount },
      { name: 'Admins', value: adminCount },
    ];

    // 5. Prediction provenance sources
    const [confirmedCount, pendingCount, failedCount] = await Promise.all([
      prisma.yieldPrediction.count({ where: { provenanceStatus: 'CONFIRMED' } }),
      prisma.yieldPrediction.count({ where: { provenanceStatus: 'PENDING' } }),
      prisma.yieldPrediction.count({ where: { provenanceStatus: 'FAILED' } }),
    ]);

    const predictionDataSources = [
      { name: 'Blockchain Anchored', value: confirmedCount || totalBlockchainRecords },
      { name: 'Pending Verification', value: pendingCount },
      { name: 'Failed / Mismatch', value: failedCount },
    ].filter((d) => d.value > 0);

    // 6. Top products (value in ₹)
    const dbProducts = await prisma.product.findMany({
      take: 6,
      orderBy: { quantity: 'desc' },
      include: {
        crop: { include: { farm: true } },
      },
    });

    const topProducts = dbProducts.map((p) => ({
      id: p.id,
      name: p.name,
      farmer: p.crop?.farm?.name || 'Farm',
      quantity: `${Number(p.quantity || 0)} kg`,
      pricePerKg: `₹${Number(p.price || 0).toFixed(2)}`,
      revenue: `₹${(Number(p.price || 0) * Number(p.quantity || 0)).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`,
      status: p.quantity > 0 ? p.status : 'OUT_OF_STOCK',
    }));

    // 7. Every recent immutable blockchain ledger event
    const recentBlockchainEvents = recentLedgerEvents.map((ev) => {
      let meta: any = {};
      try {
        meta = ev.metadata ? JSON.parse(ev.metadata) : {};
      } catch {
        meta = {};
      }
      return {
        id: ev.id,
        recordId: meta.recordId || `BLK-${ev.id.slice(-8).toUpperCase()}`,
        blockNumber: ev.blockNumber ?? null,
        eventType: ev.eventType,
        subject: ev.product?.name || ev.crop?.name || 'Farm Batch',
        actor: ev.actor ? `${ev.actor.firstName} ${ev.actor.lastName}` : 'System',
        actorRole: ev.actor?.role || 'SYSTEM',
        location: ev.location || 'Registered Farm',
        evidenceHash: ev.evidenceHash || null,
        chainStatus: ev.chainStatus || 'RECORDED_DB',
        timestamp: ev.timestamp,
      };
    });

    // 8. Recent activity combines latest blockchain ledger events so it is NEVER empty
    const recentTransactions = recentBlockchainEvents.slice(0, 6).map((ev) => {
      const diffMins = Math.max(0, Math.floor((Date.now() - new Date(ev.timestamp).getTime()) / 60000));
      const time =
        diffMins < 1
          ? 'Just now'
          : diffMins < 60
          ? `${diffMins}m ago`
          : diffMins < 1440
          ? `${Math.floor(diffMins / 60)}h ago`
          : `${Math.floor(diffMins / 1440)}d ago`;
      return {
        id: ev.id,
        type: ev.eventType.replace(/_/g, ' '),
        user: `${ev.actor} (${ev.actorRole})`,
        subject: ev.subject,
        recordId: ev.recordId,
        amount: ev.blockNumber ? `Block #${ev.blockNumber}` : ev.recordId,
        time,
        status: ev.chainStatus,
      };
    });

    res.json({
      success: true,
      data: {
        stats: {
          totalUsers,
          totalFarms,
          totalProducts,
          activeProducts,
          totalOrders,
          paidOrdersCount: allPaidOrders.length,
          deliveredOrdersCount: deliveredOrders.length,
          activeOrders,
          totalRevenue: grossRevenue,
          grossRevenue,
          platformProfit,
          farmerPayout,
          deliveredRevenue,
          deliveredProfit,
          inFlightRevenue,
          totalBlockchainRecords,
          verificationRate,
        },
        platformStats,
        userDistribution,
        predictionDataSources,
        topProducts,
        recentTransactions,
        recentBlockchainEvents,
      },
    });
  } catch (error: any) {
    console.error('[Admin Stats Error]:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve admin stats',
      error: error.message,
    });
  }
});

export default router;
