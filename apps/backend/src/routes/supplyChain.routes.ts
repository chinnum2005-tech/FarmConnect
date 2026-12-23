import { Router } from 'express';
import {
  getProductTraceability,
  addSupplyChainEvent,
  getRecentEvents,
  getAllEvents,
  getMyProductEvents,
  getAdminFarmers,
  getAdminFarmerAudit,
} from '../controllers/supplyChain.controller';
import { authenticate, authorize } from '../middleware/auth';

const router = Router();

// Public product journey traceability (QR code consumer verification)
router.get('/trace/:productId', getProductTraceability);
router.get('/recent', getRecentEvents);

// Protected routes
router.use(authenticate);

// ADMIN ONLY — Full immutable blockchain ledger & farmer audit controls
router.get('/all', authorize('ADMIN'), getAllEvents);
router.get('/admin/farmers', authorize('ADMIN'), getAdminFarmers);
router.get('/admin/farmer/:farmerId', authorize('ADMIN'), getAdminFarmerAudit);

router.get('/my-products', getMyProductEvents);
router.post('/add', authorize('FARMER', 'DISTRIBUTOR', 'ADMIN'), addSupplyChainEvent);

export default router;
