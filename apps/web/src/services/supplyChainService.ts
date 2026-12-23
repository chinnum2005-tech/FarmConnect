import api from './api';

/**
 * Supply Chain Service
 * Handles product traceability and journey tracking
 */
export const supplyChainService = {
  /**
   * Get supply chain events for a product (traceability timeline)
   */
  getProductTraceability: async (productId: string) => {
    const response = await api.get(`/api/supply-chain/trace/${productId}`);
    return response.data;
  },

  /**
   * Add a supply chain event (distributor/farmer/consumer)
   */
  addSupplyChainEvent: async (eventData: {
    productId?: string;
    cropId?: string;
    batchId?: string;
    eventType: string;
    location?: string;
    description?: string;
    metadata?: any;
    latitude?: number;
    longitude?: number;
    imageUrl?: string | null;
    price?: number;
    quantity?: number;
  }) => {
    const response = await api.post('/api/supply-chain/add', eventData);
    return response.data;
  },

  /**
   * Get recent supply chain events (for dashboards)
   */
  getRecentEvents: async (limit: number = 10) => {
    const response = await api.get(`/api/supply-chain/recent?limit=${limit}`);
    return response.data;
  },

  /**
   * ADMIN ONLY: Get ALL events for the Blockchain Explorer
   * Supports search by Farmer ID, Record ID, crop/product ID, email, name, or hash
   */
  getAllEvents: async (params?: { search?: string; limit?: number; offset?: number }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.limit  !== undefined) query.set('limit',  String(params.limit));
    if (params?.offset !== undefined) query.set('offset', String(params.offset));
    const response = await api.get(`/api/supply-chain/all?${query.toString()}`);
    return response.data; // { success, total, data[] }
  },

  /**
   * ADMIN ONLY: List all registered farmers with unique IDs & ledger event counts
   */
  getAdminFarmers: async () => {
    const response = await api.get('/api/supply-chain/admin/farmers');
    return response.data;
  },

  /**
   * ADMIN ONLY: Complete immutable audit dossier for a farmer by Farmer ID (or email)
   */
  getAdminFarmerAudit: async (farmerId: string) => {
    const response = await api.get(`/api/supply-chain/admin/farmer/${encodeURIComponent(farmerId)}`);
    return response.data;
  },

  /**
   * Get events for farmer's products
   */
  getMyProductEvents: async () => {
    const response = await api.get('/api/supply-chain/my-products');
    return response.data;
  },

  /**
   * ALL ROLES: Get every immutable blockchain transaction belonging to the logged-in user
   */
  getMyTransactions: async (params?: { search?: string; eventType?: string; limit?: number; offset?: number }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.eventType) query.set('eventType', params.eventType);
    if (params?.limit !== undefined) query.set('limit', String(params.limit));
    if (params?.offset !== undefined) query.set('offset', String(params.offset));
    const response = await api.get(`/api/supply-chain/my-transactions?${query.toString()}`);
    return response.data;
  },

  /**
   * Verify hash-chain integrity across consecutive blocks
   */
  verifyChain: async () => {
    const response = await api.get('/api/supply-chain/verify-chain');
    return response.data;
  },

  /**
   * ADMIN ONLY: List ALL registered users (FARMER, DISTRIBUTOR, CONSUMER, ADMIN) with ledger counts
   */
  getAdminUsers: async (role?: string) => {
    const q = role ? `?role=${encodeURIComponent(role)}` : '';
    const response = await api.get(`/api/supply-chain/admin/users${q}`);
    return response.data;
  },

  /**
   * ADMIN ONLY: Complete immutable blockchain transaction dossier for ANY user
   */
  getAdminUserAudit: async (userId: string) => {
    const response = await api.get(`/api/supply-chain/admin/user/${encodeURIComponent(userId)}`);
    return response.data;
  },
};
