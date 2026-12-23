import api from './api';

/**
 * Crop Service
 * Handles crop management and predictions
 */
export const cropService = {
  /**
   * Get current user's crops
   */
  getMyCrops: async () => {
    const response = await api.get('/api/crops/my-crops');
    return response.data;
  },

  /**
   * Create a new crop
   */
  createCrop: async (cropData: {
    name: string;
    type: string;
    variety?: string;
    plantingDate: string;
    expectedHarvest?: string;
    area: number;
    farmId: string;
    estimatedYield?: number;
    imageUrl?: string | null;
  }) => {
    const response = await api.post('/api/crops', cropData);
    return response.data;
  },

  /**
   * Update crop growth stage (and optionally price/quantity/photo when marking HARVESTED)
   */
  updateCropStage: async (
    cropId: string,
    growthStage: string,
    extras?: { price?: number; quantity?: number; imageUrl?: string | null }
  ) => {
    const response = await api.patch(`/api/crops/${cropId}/stage`, {
      growthStage,
      ...(extras || {}),
    });
    return response.data;
  },

  /**
   * Update crop camera photo and sync immediately to linked marketplace listing
   */
  updateCropPhoto: async (cropId: string, imageUrl: string | null) => {
    const response = await api.patch(`/api/crops/${cropId}/photo`, { imageUrl });
    return response.data;
  },

  /**
   * Update crop growth stage
   */
  updateCropEstimate: async (id: string, estimatedYield: number) => {
    const response = await api.patch(`/crops/${id}/estimate`, { estimatedYield });
    return response.data;
  },

  updateCrop: async (id: string, data: any) => {
    const response = await api.patch(`/crops/${id}`, data);
    return response.data;
  },

  /**
   * Get AI yield prediction for crop
   */
  getPrediction: async (cropId: string) => {
    const response = await api.get(`/api/predictions/crop/${cropId}`);
    return response.data;
  },



  /**
   * Delete crop
   */
  deleteCrop: async (cropId: string) => {
    const response = await api.delete(`/api/crops/${cropId}`);
    return response.data;
  },
};
