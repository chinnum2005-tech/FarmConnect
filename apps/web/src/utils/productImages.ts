/**
 * Maps AgroTrace products, crops, and categories to authentic local high-resolution
 * produce photographs stored under `/images/products/` (bundled with Vite so they
 * work reliably both online and offline during presentations).
 */

export type ProductCategory = 'GRAINS' | 'VEGETABLES' | 'FRUITS' | 'SPICES' | 'DAIRY';

export const CATEGORY_IMAGES: Record<string, string> = {
  ALL: '/images/products/vegetables-mix.jpg',
  GRAINS: '/images/products/wheat.jpg',
  VEGETABLES: '/images/products/vegetables-mix.jpg',
  FRUITS: '/images/products/mango.jpg',
  SPICES: '/images/products/spices.jpg',
  DAIRY: '/images/products/dairy-honey.jpg',
};

export function getProductCategory(product: { cropType?: string; name?: string }): ProductCategory {
  const type = (product.cropType || '').toUpperCase().trim();
  const name = (product.name || '').toLowerCase().trim();

  // 1. Specific produce keyword checks first (handles cropType === 'OTHER')
  if (
    name.includes('tomato') || name.includes('potato') || name.includes('onion') ||
    name.includes('spinach') || name.includes('cabbage') || name.includes('carrot') ||
    name.includes('vegetable') || name.includes('cucumber') || name.includes('lettuce') ||
    name.includes('pepper') && !name.includes('black pepper') || name.includes('brinjal') ||
    name.includes('eggplant') || name.includes('okra') || name.includes('beans') ||
    name.includes('peas') || name.includes('broccoli') || name.includes('cauliflower')
  ) {
    return 'VEGETABLES';
  }

  if (
    name.includes('apple') || name.includes('mango') || name.includes('banana') ||
    name.includes('orange') || name.includes('grape') || name.includes('fruit') ||
    name.includes('papaya') || name.includes('guava') || name.includes('lemon') ||
    name.includes('pomegranate') || name.includes('watermelon') || name.includes('strawberry')
  ) {
    return 'FRUITS';
  }

  if (
    type === 'CANOLA' || type === 'SOYBEANS' ||
    name.includes('canola') || name.includes('mustard') || name.includes('soy') ||
    name.includes('chili') || name.includes('chilli') || name.includes('turmeric') ||
    name.includes('cumin') || name.includes('coriander') || name.includes('cardamom') ||
    name.includes('spice') || name.includes('black pepper')
  ) {
    return 'SPICES';
  }

  if (
    name.includes('milk') || name.includes('honey') || name.includes('ghee') ||
    name.includes('butter') || name.includes('paneer') || name.includes('cheese') ||
    name.includes('dairy')
  ) {
    return 'DAIRY';
  }

  if (
    ['WHEAT', 'RICE', 'BARLEY', 'OATS', 'CORN', 'SORGHUM'].includes(type) ||
    name.includes('wheat') || name.includes('rice') || name.includes('paddy') ||
    name.includes('basmati') || name.includes('corn') || name.includes('maize') ||
    name.includes('barley') || name.includes('oat') || name.includes('sorghum') ||
    name.includes('millet') || name.includes('grain') || name.includes('flour')
  ) {
    return 'GRAINS';
  }

  if (type === 'OTHER') return 'VEGETABLES';
  return 'GRAINS';
}

export function getProductImageUrl(product: {
  name?: string;
  cropType?: string;
  image?: string;
  imageUrl?: string | null;
}): string {
  // Prioritize farmer's real captured/uploaded photo or explicit URL
  const direct = (product.imageUrl || product.image || '').trim();
  if (
    direct.startsWith('data:image/') ||
    direct.startsWith('/images/') ||
    direct.startsWith('http://') ||
    direct.startsWith('https://')
  ) {
    return direct;
  }

  const name = (product.name || '').toLowerCase();
  const type = (product.cropType || '').toUpperCase().trim();

  // Specific grain photos
  if (name.includes('wheat') || name.includes('sharbati') || name.includes('flour')) {
    return '/images/products/wheat.jpg';
  }
  if (name.includes('rice') || name.includes('basmati') || name.includes('paddy')) {
    return '/images/products/rice.jpg';
  }
  if (name.includes('maize') || name.includes('corn')) {
    return '/images/products/maize.jpg';
  }
  if (name.includes('barley') || name.includes('oat') || name.includes('millet') || name.includes('sorghum') || name.includes('soy')) {
    return '/images/products/wheat.jpg';
  }

  // Specific vegetable photos
  if (name.includes('tomato')) return '/images/products/tomato.jpg';
  if (name.includes('potato')) return '/images/products/potato.jpg';
  if (name.includes('onion')) return '/images/products/onion.jpg';

  // Specific fruit photos
  if (name.includes('apple')) return '/images/products/apple.jpg';
  if (name.includes('mango')) return '/images/products/mango.jpg';
  if (name.includes('banana')) return '/images/products/banana.jpg';

  // Fallback by cropType enum
  switch (type) {
    case 'WHEAT':
      return '/images/products/wheat.jpg';
    case 'RICE':
      return '/images/products/rice.jpg';
    case 'CORN':
      return '/images/products/maize.jpg';
    case 'BARLEY':
    case 'OATS':
    case 'SORGHUM':
    case 'SOYBEANS':
      return '/images/products/wheat.jpg';
    case 'CANOLA':
      return '/images/products/spices.jpg';
  }

  // Fallback by inferred category
  const category = getProductCategory(product);
  return CATEGORY_IMAGES[category] || '/images/products/vegetables-mix.jpg';
}

export function getCategoryLabel(category: ProductCategory): string {
  switch (category) {
    case 'GRAINS':
      return 'Grains & Cereals';
    case 'VEGETABLES':
      return 'Fresh Vegetables';
    case 'FRUITS':
      return 'Fresh Fruits';
    case 'SPICES':
      return 'Spices & Oilseeds';
    case 'DAIRY':
      return 'Dairy & Honey';
  }
}
