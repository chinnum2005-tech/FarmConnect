import { Router } from 'express';
import {
  getProductTraceability,
  addSupplyChainEvent,
  getRecentEvents,
  getAllEvents,
  getMyProductEvents,
  getMyLedgerTransactions,
  verifyChainIntegrity,
  getAdminFarmers,
  getAdminFarmerAudit,
  getAdminUsers,
  getAdminUserAudit,
} from '../controllers/supplyChain.controller';
import { authenticate, authorize } from '../middleware/auth';

const router = Router();

// Public product journey traceability (QR code consumer verification) & chain integrity check
router.get('/trace/:productId', getProductTraceability);
router.get('/recent', getRecentEvents);
router.get('/verify-chain', verifyChainIntegrity);

// Protected routes (ALL authenticated users)
router.use(authenticate);

// Every authenticated user (FARMER, DISTRIBUTOR, CONSUMER, ADMIN) gets their own blockchain transactions
router.get('/my-transactions', getMyLedgerTransactions);

// ADMIN ONLY — Full immutable blockchain ledger & universal user audit controls
router.get('/all', authorize('ADMIN'), getAllEvents);
router.get('/admin/users', authorize('ADMIN'), getAdminUsers);
router.get('/admin/user/:userId', authorize('ADMIN'), getAdminUserAudit);
router.get('/admin/farmers', authorize('ADMIN'), getAdminFarmers);
router.get('/admin/farmer/:farmerId', authorize('ADMIN'), getAdminFarmerAudit);

router.get('/my-products', getMyProductEvents);
router.post('/add', authorize('FARMER', 'DISTRIBUTOR', 'ADMIN'), addSupplyChainEvent);

export default router;
