import prisma from '../database/prisma';
import { MSP_TABLE } from '../config/msp';
import { fetchLatestPrices } from './agmarknet.service';

interface ChatSource {
  title: string;
  url: string;
  date?: string;
}

interface ChatResponse {
  reply: string;
  sources: ChatSource[];
  badgeType: 'verified_gov' | 'verified_private' | 'live_data' | 'website_guide' | 'unverified_mocked';
  generationProvenance: string;
}

const WEATHER_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  80: 'Light rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  95: 'Thunderstorm',
};

const CROP_GUIDE: Record<string, { title: string; season: string; sow: string; harvest: string; soil: string; water: string; tip: string }> = {
  wheat: {
    title: 'Wheat',
    season: 'Rabi (Winter)',
    sow: 'Late October to mid-December (optimal temperature: 16–22°C)',
    harvest: 'March to April (~120–140 days)',
    soil: 'Well-drained loamy or clay loam soil, pH 6.0–7.5',
    water: '4–6 irrigations (critical stages: Crown Root Initiation at 21 days, flowering, grain filling)',
    tip: 'Recommended high-yield varieties: Sharbati, HD-2967, PBW-343. Official 2025–26 MSP: ₹2,275/quintal.',
  },
  rice: {
    title: 'Rice / Paddy (Basmati & Common)',
    season: 'Kharif (Monsoon)',
    sow: 'June to July (nursery transplanting after 25–30 days)',
    harvest: 'October to November (~120–150 days)',
    soil: 'Clayey or silty loam with good water retention, pH 5.5–6.8',
    water: 'Keep 2–5 cm standing water during vegetative growth; drain 10–15 days before harvest',
    tip: 'Top export variety: Pusa Basmati 1121. Official 2025–26 MSP (Common Paddy): ₹2,300/quintal.',
  },
  maize: {
    title: 'Maize / Corn',
    season: 'Kharif (June–July) & Rabi (Oct–Nov)',
    sow: 'When soil temperature is 20–30°C; spacing 60 × 20 cm',
    harvest: '90–110 days after sowing',
    soil: 'Well-drained fertile sandy loam, pH 5.8–7.2',
    water: 'Avoid waterlogging; critical irrigation at tasseling and silking stages',
    tip: 'Official 2025–26 MSP: ₹2,225/quintal. Good intercrop with pulses for extra income.',
  },
  corn: {
    title: 'Maize / Corn',
    season: 'Kharif (June–July) & Rabi (Oct–Nov)',
    sow: 'When soil temperature is 20–30°C; spacing 60 × 20 cm',
    harvest: '90–110 days after sowing',
    soil: 'Well-drained fertile sandy loam, pH 5.8–7.2',
    water: 'Avoid waterlogging; critical irrigation at tasseling and silking stages',
    tip: 'Official 2025–26 MSP: ₹2,225/quintal.',
  },
  tomato: {
    title: 'Tomato',
    season: 'Year-round (Kharif: June–July, Rabi: Oct–Nov, Summer: Jan–Feb)',
    sow: 'Transplant 25-day seedlings with 60 × 45 cm spacing',
    harvest: '65–80 days after transplanting',
    soil: 'Loamy soil rich in organic matter, pH 6.0–7.0',
    water: 'Drip irrigation every 2–3 days; avoid wetting foliage to prevent blight',
    tip: 'Staking plants and mulching improves fruit quality and increases yield by 25–30%.',
  },
  potato: {
    title: 'Potato',
    season: 'Rabi (Cool Season)',
    sow: 'October to November (15–20°C ideal)',
    harvest: '90–120 days (when haulms turn yellow)',
    soil: 'Loose sandy loam, pH 5.2–6.4',
    water: 'Light frequent irrigation; stop 10–15 days before harvest for skin curing',
    tip: 'Popular Indian varieties: Kufri Jyoti, Kufri Pukhraj, Kufri Chandramukhi.',
  },
  onion: {
    title: 'Onion',
    season: 'Kharif (June–July), Late Kharif (Aug–Sep), Rabi (Nov–Dec)',
    sow: 'Transplant 45-day seedlings at 15 × 10 cm spacing',
    harvest: '110–130 days when 50% of tops fall over',
    soil: 'Well-drained sandy loam, pH 6.0–7.5',
    water: 'Light irrigation every 7–10 days; stop 15 days before harvest to improve storage life',
    tip: 'Cure harvested onions in shade for 7–10 days before storing or listing on AgroTrace.',
  },
  apple: {
    title: 'Apple',
    season: 'Temperate Orchard Crop',
    sow: 'Plant grafted saplings December to February (dormant season)',
    harvest: 'July to September (3–5 years for first commercial yield; 120–160 days post-bloom)',
    soil: 'Deep well-drained loamy soil, pH 5.5–6.5',
    water: 'Regular drip irrigation during flowering and fruit sizing; mulch root zone',
    tip: 'Popular varieties: Royal Delicious, Golden Delicious, Fuji. Requires chilling hours (<7°C).',
  },
  mango: {
    title: 'Mango (Alphonso / Hapus)',
    season: 'Tropical Orchard Crop',
    sow: 'June to August (monsoon planting) at 8–10 m spacing',
    harvest: 'April to June (depending on region)',
    soil: 'Deep well-drained loamy soil, pH 5.5–7.5',
    water: 'Young trees weekly; mature trees irrigated during fruit development, dry spell before flowering',
    tip: 'Alphonso (Ratnagiri) fetches premium prices on direct farm-to-consumer marketplaces like AgroTrace.',
  },
  banana: {
    title: 'Banana',
    season: 'Year-round (best: Feb–Mar or Aug–Sep)',
    sow: 'Tissue-culture plants spaced 1.8 × 1.8 m',
    harvest: '11–13 months after planting',
    soil: 'Rich deep loam with high organic matter, pH 6.0–7.5',
    water: 'High water demand — drip fertigation saves up to 40% water and boosts bunch weight',
    tip: 'Popular varieties: Grand Naine (G9), Robusta, Yelakki.',
  },
  soybean: {
    title: 'Soybean',
    season: 'Kharif (June–July)',
    sow: 'Onset of monsoon at 45 × 5 cm spacing',
    harvest: '90–105 days',
    soil: 'Well-drained loam, pH 6.0–7.0',
    water: 'Mostly rainfed; critical irrigation at pod filling if dry spell occurs',
    tip: 'Fixes atmospheric nitrogen — great rotation crop before wheat! MSP 2025–26: ₹4,892/quintal.',
  },
  cotton: {
    title: 'Cotton',
    season: 'Kharif (April–June)',
    sow: 'Row spacing 90–120 cm depending on hybrid',
    harvest: '150–180 days (multiple pickings)',
    soil: 'Black cotton soil or deep clay loam, pH 6.0–8.0',
    water: 'Moderate water; drip irrigation improves yield by 20–30%',
    tip: 'Official 2025–26 MSP (Medium Staple): ₹7,121/quintal.',
  },
};

const AGMARKNET_COMMODITY_MAP: Record<string, { label: string; mspKey?: string; apiName?: string }> = {
  wheat: { label: 'Wheat', mspKey: 'wheat', apiName: 'Wheat' },
  rice: { label: 'Rice / Paddy', mspKey: 'rice', apiName: 'Paddy(Dhan)(Common)' },
  paddy: { label: 'Paddy / Rice', mspKey: 'rice', apiName: 'Paddy(Dhan)(Common)' },
  basmati: { label: 'Basmati Rice', mspKey: 'rice', apiName: 'Paddy(Dhan)(Common)' },
  maize: { label: 'Maize / Corn', mspKey: 'maize', apiName: 'Maize' },
  corn: { label: 'Corn / Maize', mspKey: 'corn', apiName: 'Maize' },
  soybean: { label: 'Soybeans', mspKey: 'soybeans', apiName: 'Soyabean' },
  cotton: { label: 'Cotton', mspKey: 'cotton', apiName: 'Cotton' },
  pulses: { label: 'Pulses / Gram', mspKey: 'pulses', apiName: 'Gram Raw(Chhola)' },
  tomato: { label: 'Tomato', apiName: 'Tomato' },
  potato: { label: 'Potato', apiName: 'Potato' },
  onion: { label: 'Onion', apiName: 'Onion' },
  apple: { label: 'Apple', apiName: 'Apple' },
  mango: { label: 'Mango', apiName: 'Mango' },
  banana: { label: 'Banana', apiName: 'Banana' },
};

async function fetchLiveWeather(query: string, userId?: string): Promise<ChatResponse> {
  let lat = 13.1725;
  let lng = 77.5621;
  let placeName = 'Rajanukunte, Bengaluru';

  // Try extracting an explicit city name from e.g. "weather in Delhi" or "weather at Mumbai"
  const cityMatch = query.match(/(?:in|at|for|of)\s+([a-zA-Z\s]{3,28}?)(?:\?|$|today|now|tomorrow)/i);
  const requestedCity = cityMatch?.[1]?.trim();

  if (requestedCity && !['my farm', 'my area', 'farm', 'here', 'today', 'now'].includes(requestedCity.toLowerCase())) {
    try {
      const geoRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(requestedCity)}&count=1&format=json`
      );
      if (geoRes.ok) {
        const geoJson = (await geoRes.json()) as any;
        const hit = geoJson?.results?.[0];
        if (hit) {
          lat = hit.latitude;
          lng = hit.longitude;
          placeName = [hit.name, hit.admin1, hit.country].filter(Boolean).join(', ');
        }
      }
    } catch {
      // fall through to farm location
    }
  } else if (userId) {
    try {
      const farm = await prisma.farm.findUnique({ where: { userId }, select: { name: true, location: true } });
      const loc = farm?.location as any;
      if (loc?.lat && loc?.lng) {
        lat = Number(loc.lat);
        lng = Number(loc.lng);
        placeName = loc.address || farm?.name || placeName;
      }
    } catch {
      // use default coordinates
    }
  }

  // 1. Primary live provider: Open-Meteo
  try {
    const wUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto&forecast_days=3`;
    const wRes = await fetch(wUrl, { signal: AbortSignal.timeout(5000) });
    if (!wRes.ok) throw new Error('Open-Meteo HTTP ' + wRes.status);
    const w = (await wRes.json()) as any;

    const cur = w.current || {};
    const daily = w.daily || {};
    const cond = WEATHER_CODES[cur.weather_code] || 'Clear / Partly cloudy';
    const temp = cur.temperature_2m;
    const hum = cur.relative_humidity_2m;
    const rain = cur.precipitation ?? 0;
    const wind = cur.wind_speed_10m ?? 0;

    let advice = 'Good field conditions for routine monitoring and weeding.';
    if (rain > 2) advice = 'Active rainfall detected — pause pesticide spraying and check drainage channels.';
    else if (temp >= 34) advice = 'High heat — prefer early-morning or evening irrigation to minimize evaporation.';
    else if (hum >= 80) advice = 'High humidity — monitor tomatoes, potatoes, and leafy crops for fungal blight.';
    else if (wind >= 22) advice = 'Strong winds — postpone foliar spraying to prevent drift.';

    const forecastLines: string[] = [];
    if (Array.isArray(daily.time)) {
      for (let i = 0; i < Math.min(3, daily.time.length); i++) {
        forecastLines.push(
          `• ${daily.time[i]}: ${daily.temperature_2m_min[i]}°C – ${daily.temperature_2m_max[i]}°C, Rain ${daily.precipitation_sum[i]} mm`
        );
      }
    }

    const reply = [
      `🌤️ Live Weather — ${placeName}`,
      `• Condition: ${cond}`,
      `• Temperature: ${temp}°C (Feels like ${cur.apparent_temperature}°C)`,
      `• Humidity: ${hum}%   • Wind: ${wind} km/h   • Rain now: ${rain} mm`,
      forecastLines.length ? `\n📅 3-Day Forecast:\n${forecastLines.join('\n')}` : '',
      `\n💡 Farming Advice: ${advice}`,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      reply,
      sources: [{ title: 'Open-Meteo Live Weather API', url: 'https://open-meteo.com/' }],
      badgeType: 'live_data',
      generationProvenance: 'LIVE_OPEN_METEO_API',
    };
  } catch (openMeteoErr) {
    console.warn('[ChatbotService] Open-Meteo fallback to wttr.in:', openMeteoErr);
  }

  // 2. Secondary live provider: wttr.in JSON API (handles shared cloud IPs where Open-Meteo may 429)
  try {
    const wttrTarget = requestedCity && !['my farm', 'my area', 'farm', 'here', 'today', 'now'].includes(requestedCity.toLowerCase())
      ? encodeURIComponent(requestedCity)
      : `${lat},${lng}`;
    const wttrRes = await fetch(`https://wttr.in/${wttrTarget}?format=j1`, {
      headers: { 'User-Agent': 'AgroTrace/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!wttrRes.ok) throw new Error('wttr.in HTTP ' + wttrRes.status);
    const wttr = (await wttrRes.json()) as any;
    const cur = wttr?.current_condition?.[0];
    if (!cur) throw new Error('Empty wttr.in payload');

    const area = wttr?.nearest_area?.[0];
    const resolvedArea = area
      ? [area.areaName?.[0]?.value, area.region?.[0]?.value, area.country?.[0]?.value].filter(Boolean).join(', ')
      : placeName;
    const temp = Number(cur.temp_C);
    const feels = Number(cur.FeelsLikeC);
    const hum = Number(cur.humidity);
    const wind = Number(cur.windspeedKmph);
    const rain = Number(cur.precipMM || 0);
    const desc = cur.weatherDesc?.[0]?.value || 'Clear / Partly cloudy';

    let advice = 'Good field conditions for routine monitoring and weeding.';
    if (rain > 2) advice = 'Active rainfall detected — pause pesticide spraying and check drainage channels.';
    else if (temp >= 34) advice = 'High heat — prefer early-morning or evening irrigation to minimize evaporation.';
    else if (hum >= 80) advice = 'High humidity — monitor tomatoes, potatoes, and leafy crops for fungal blight.';
    else if (wind >= 22) advice = 'Strong winds — postpone foliar spraying to prevent drift.';

    const forecastLines = (wttr?.weather || []).slice(0, 3).map(
      (d: any) => `• ${d.date}: ${d.mintempC}°C – ${d.maxtempC}°C`
    );

    const reply = [
      `🌤️ Live Weather — ${resolvedArea}`,
      `• Condition: ${desc}`,
      `• Temperature: ${temp}°C (Feels like ${feels}°C)`,
      `• Humidity: ${hum}%   • Wind: ${wind} km/h   • Rain now: ${rain} mm`,
      forecastLines.length ? `\n📅 3-Day Forecast:\n${forecastLines.join('\n')}` : '',
      `\n💡 Farming Advice: ${advice}`,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      reply,
      sources: [{ title: 'wttr.in Live Weather Feed', url: 'https://wttr.in/' }],
      badgeType: 'live_data',
      generationProvenance: 'LIVE_WTTR_API',
    };
  } catch (wttrErr) {
    console.warn('[ChatbotService] wttr.in fallback to DB WeatherSnapshot:', wttrErr);
  }

  // 3. Tertiary fallback: Real latest WeatherSnapshot stored in MongoDB for the farmer's farm
  const snap = await prisma.weatherSnapshot.findFirst({
    where: userId ? { field: { farm: { userId } } } : {},
    orderBy: { recordedAt: 'desc' },
  });

  if (snap) {
    return {
      reply: [
        `🌤️ Farm Weather Telemetry — ${placeName}`,
        `• Temperature: ${snap.temperature}°C`,
        `• Humidity: ${snap.humidity}%   • Rainfall: ${snap.rainfall} mm`,
        `• Recorded: ${new Date(snap.recordedAt).toLocaleString()} (Source: ${snap.source})`,
        `\n💡 Farming Advice: ${snap.rainfall > 2 ? 'Check field drainage and pause spraying.' : snap.temperature >= 34 ? 'Irrigate early morning or evening.' : 'Good conditions for field operations.'}`,
      ].join('\n'),
      sources: [],
      badgeType: 'verified_private',
      generationProvenance: 'LIVE_DATABASE_SNAPSHOT',
    };
  }

  return {
    reply: `🌤️ Live weather feed is temporarily rate-limited. You can also view live weather telemetry on your Farmer Dashboard (/farmer/dashboard) or Weather Intelligence page (/weather).`,
    sources: [{ title: 'Weather Intelligence', url: '/weather' }],
    badgeType: 'website_guide',
    generationProvenance: 'WEATHER_FALLBACK',
  };
}

async function fetchCropPricesReply(query: string): Promise<ChatResponse> {
  const lower = query.toLowerCase();

  // Equipment / tractor prices
  if (lower.includes('tractor')) {
    return {
      reply: [
        `🚜 Tractor Prices in India (Small Farms: 2–10 Acres)`,
        `Compact utility tractors (20–35 HP) are ideal for small & marginal farms:`,
        `• Mahindra Jivo 225 DI (20 HP): ₹4.2L – ₹4.8L`,
        `• Swaraj 724 XM Orchard (25 HP): ₹4.8L – ₹5.4L`,
        `• Sonalika DI 35 (39 HP): ₹5.6L – ₹6.3L`,
        `• Kubota NeoStar B2441 (24 HP, 4WD): ₹5.8L – ₹6.5L`,
        `• Mahindra Yuvo 275 DI (35 HP): ₹5.9L – ₹6.6L`,
        ``,
        `💰 Subsidy Tip: Under the SMAM (Sub-Mission on Agricultural Mechanization) scheme, small/marginal farmers can claim 25%–50% subsidy through their state agriculture portal or CSC.`,
      ].join('\n'),
      sources: [{ title: 'SMAM Farm Mechanization Portal', url: 'https://agrimachinery.nic.in/' }],
      badgeType: 'verified_gov',
      generationProvenance: 'AGRI_KNOWLEDGE_BASE',
    };
  }

  // Detect ALL crops mentioned (so "wheat and apple price" returns both!)
  const matchedKeys = Array.from(
    new Set(Object.keys(AGMARKNET_COMMODITY_MAP).filter((k) => lower.includes(k)))
  ).filter((k, _, arr) => !(k === 'rice' && arr.includes('basmati')));
  const activeProducts = await prisma.product.findMany({
    where: { status: 'ACTIVE' },
    include: { crop: { select: { type: true } } },
    take: 20,
  });

  if (matchedKeys.length > 0) {
    const sections: string[] = [];
    for (const key of matchedKeys.slice(0, 3)) {
      const info = AGMARKNET_COMMODITY_MAP[key];
      const mspEntry = info.mspKey ? MSP_TABLE[info.mspKey] : null;
      const marketMatches = activeProducts.filter(
        (p) =>
          p.name.toLowerCase().includes(key) ||
          (key === 'maize' && p.name.toLowerCase().includes('corn')) ||
          (key === 'corn' && p.name.toLowerCase().includes('maize')) ||
          p.crop?.type?.toLowerCase() === key
      );

      const lines: string[] = [`💰 ${info.label}`];
      if (marketMatches.length > 0) {
        marketMatches.forEach((p) => {
          lines.push(`• AgroTrace Marketplace: ${p.name} — ₹${p.price}/kg (consumer: ₹${(p.price * 1.05).toFixed(2)}/kg, ${p.quantity} kg available)`);
        });
      } else {
        lines.push(`• AgroTrace Marketplace: Not currently listed (ready to publish from Farmer Dashboard)`);
      }

      if (mspEntry) {
        lines.push(`• Govt MSP (2025–26): ₹${mspEntry.pricePerQuintal}/quintal (~₹${(mspEntry.pricePerQuintal / 100).toFixed(2)}/kg)`);
      }

      if (info.apiName) {
        try {
          const records = await fetchLatestPrices(info.apiName);
          const valid = (records || []).filter((r) => r.modal_price && r.modal_price !== 'NA' && !isNaN(parseFloat(r.modal_price)));
          if (valid.length > 0) {
            const top = valid[0];
            lines.push(`• Live Mandi (${top.market}, ${top.state}): ₹${top.modal_price}/quintal`);
          }
        } catch {
          // non-blocking
        }
      }
      sections.push(lines.join('\n'));
    }

    return {
      reply: sections.join('\n\n'),
      sources: [
        { title: 'AgroTrace Live Marketplace & Agmarknet DMI', url: 'https://agmarknet.gov.in/' },
      ],
      badgeType: 'live_data',
      generationProvenance: 'LIVE_MARKET_AND_DB',
    };
  }

  // General crop price overview from live Marketplace DB
  if (activeProducts.length > 0) {
    const list = activeProducts
      .slice(0, 10)
      .map((p) => `• ${p.name}: ₹${p.price}/kg (₹${(p.price * 1.05).toFixed(2)}/kg w/ 5% fee) — ${p.quantity} kg in stock`)
      .join('\n');
    return {
      reply: [
        `💰 Current Live AgroTrace Marketplace Prices:`,
        list,
        `\n🏛️ Govt MSP Benchmarks (per quintal):`,
        `• Wheat: ₹${MSP_TABLE.wheat?.pricePerQuintal || 2275}   • Paddy: ₹${MSP_TABLE.rice?.pricePerQuintal || 2300}   • Maize: ₹${MSP_TABLE.maize?.pricePerQuintal || 2225}`,
        `Ask me about any specific crop (e.g., "apple price", "wheat mandi rate", or "tomato price")!`,
      ].join('\n'),
      sources: [{ title: 'AgroTrace Live Marketplace Database', url: '/marketplace' }],
      badgeType: 'live_data',
      generationProvenance: 'LIVE_DATABASE_QUERY',
    };
  }

  return {
    reply: `Official MSP Benchmarks (2025–26): Wheat ₹2,275/q, Paddy ₹2,300/q, Maize ₹2,225/q, Soybeans ₹4,892/q, Cotton ₹7,121/q. Ask about a specific crop like "apple price" or "wheat price".`,
    sources: [],
    badgeType: 'verified_gov',
    generationProvenance: 'AGRI_KNOWLEDGE_BASE',
  };
}

function getWebsiteGuide(query: string, role?: string): ChatResponse {
  const lower = query.toLowerCase();

  if (lower.includes('camera') || lower.includes('photo') || lower.includes('sell') || lower.includes('list crop') || lower.includes('apple')) {
    return {
      reply: [
        `📸 How to List a Crop with Your Live Camera (Farmer):`,
        `1. Log in as Farmer → open Farmer Dashboard.`,
        `2. Scroll to "Your Cultivated Crops" (or click "+ Add New Crop").`,
        `3. On a ready crop (e.g., Himalayan Red Apple), click "Ready to Sell".`,
        `4. Click "Open Live Camera" (or Upload Photo) to snap your real harvest photo.`,
        `5. Enter Price per kg (₹) and Quantity (kg), then click "Publish Live".`,
        `6. Consumers see your exact photo, price, and farm instantly on Marketplace (Live Sync)!`,
        `🔒 Every update is also stamped onto the Admin-only immutable blockchain ledger.`,
      ].join('\n'),
      sources: [{ title: 'AgroTrace Farmer Guide', url: '/farmer/dashboard' }],
      badgeType: 'website_guide',
      generationProvenance: 'PLATFORM_GUIDE',
    };
  }

  if (lower.includes('certificate') || lower.includes('video') || lower.includes('qr') || lower.includes('trace') || lower.includes('verify')) {
    return {
      reply: [
        `🔍 How to Verify & Trace Any Product:`,
        `1. Open Marketplace → click "View Traceability" on any product (or open /verify).`,
        `2. Inspect the farm-to-table timeline, interactive map, and quality metrics.`,
        `3. Scroll to the bottom verification banner:`,
        `   • Click "Download Certificate" to get a real PDF with unique BLK-... Record IDs & SHA-256 hashes.`,
        `   • Click "Watch Journey Video" to play the animated stage-by-stage story.`,
      ].join('\n'),
      sources: [{ title: 'Verify Product', url: '/verify' }],
      badgeType: 'website_guide',
      generationProvenance: 'PLATFORM_GUIDE',
    };
  }

  if (lower.includes('blockchain') || lower.includes('admin') || lower.includes('farmer id') || lower.includes('audit')) {
    return {
      reply: [
        `🔐 Admin-Only Blockchain Ledger Guide:`,
        `• Only ADMIN accounts can view /blockchain (hidden from Farmers, Distributors & Consumers).`,
        `• Every crop creation, stage change, and camera photo update is appended with a unique BLK-... Record ID, block number, prevHash, and SHA-256 evidenceHash.`,
        `• Harvested crops are hard-locked — no edits or deletions allowed.`,
        `• In Blockchain Ledger, click any Farmer chip or paste their Farmer ID to view their complete immutable audit dossier.`,
      ].join('\n'),
      sources: [{ title: 'Admin Blockchain Ledger', url: '/blockchain' }],
      badgeType: 'website_guide',
      generationProvenance: 'PLATFORM_GUIDE',
    };
  }

  const roleTip =
    role === 'FARMER'
      ? `Your role: FARMER — Start at /farmer/dashboard to add crops, snap live photos, check NDVI satellite health, view live Mandi rates, and publish harvests to Marketplace.`
      : role === 'DISTRIBUTOR'
        ? `Your role: DISTRIBUTOR — Open /distributor/dashboard to claim available shipments, update IN_TRANSIT / DELIVERED statuses, and log supply-chain events.`
        : role === 'ADMIN'
          ? `Your role: ADMIN — Open /admin/dashboard for platform analytics, and /blockchain (in your dock) to audit any farmer by their unique Farmer ID.`
          : `Your role: CONSUMER — Browse /marketplace (auto-syncs live), buy fresh verified produce, track orders, and inspect QR traceability + PDF certificates.`;

  return {
    reply: [
      `🧭 How to Use AgroTrace / FarmConnect:`,
      roleTip,
      ``,
      `Platform Sections:`,
      `• Marketplace (/marketplace): Buy fresh produce with real photos, Live Sync, Cart & Orders.`,
      `• Farmer Portal (/farmer/dashboard): Add crops, Open Live Camera, AI Yield Prediction, Satellite NDVI & Mandi Intelligence.`,
      `• Distributor Portal (/distributor/dashboard): Claim shipments & update delivery checkpoints.`,
      `• Traceability & QR (/verify): Scan/verify any batch, Download PDF Certificate, Watch Journey Video.`,
      `• AgroBot (/chatbot): Ask live weather, crop/tractor prices, website help, or your private farm/order data!`,
      `• Admin Blockchain Ledger (/blockchain): Admin-only immutable audit log searchable by Farmer ID.`,
    ].join('\n'),
    sources: [{ title: 'AgroTrace Platform Guide', url: '/marketplace' }],
    badgeType: 'website_guide',
    generationProvenance: 'PLATFORM_GUIDE',
  };
}

export const chatbotService = {
  processQuery: async (message: string, user: any): Promise<ChatResponse> => {
    const clean = (message || '').trim();
    const lower = clean.toLowerCase();

    // 1. Live Weather (Open-Meteo → wttr.in → DB WeatherSnapshot cascade)
    if (/\b(weather|rain|rainfall|temperature|temp|humidity|forecast|wind|climate|sunny|cloudy)\b/.test(lower)) {
      return await fetchLiveWeather(clean, user?.id);
    }

    // 2. Private Orders (RBAC scoped)
    if (lower.includes('my order') || lower.includes('pending order') || lower.includes('track order')) {
      const orders = await prisma.order.findMany({
        where: user.role === 'ADMIN' ? {} : { consumerId: user.id },
        include: { items: { include: { product: true } }, shipment: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      });

      if (orders.length === 0) {
        return {
          reply: `📦 No orders found for your account yet. Visit /marketplace to browse fresh verified farm produce!`,
          sources: [],
          badgeType: 'verified_private',
          generationProvenance: 'LIVE_DATABASE_QUERY',
        };
      }

      const lines = orders.map((o) => {
        const names = o.items.map((i) => `${i.product.name} (${i.quantity} kg)`).join(', ');
        const ship = o.shipment ? ` • Shipment: ${o.shipment.status}` : '';
        return `• Order #${o.id.slice(-6).toUpperCase()} — ${o.status}${ship}\n  ${names} — ₹${o.totalPrice.toFixed(2)}`;
      });

      return {
        reply: `📦 Your Recent Orders (${orders.length}):\n${lines.join('\n')}`,
        sources: [],
        badgeType: 'verified_private',
        generationProvenance: 'LIVE_DATABASE_QUERY',
      };
    }

    // 3. Private Shipments (Distributor / Admin)
    if (lower.includes('shipment') || lower.includes('delivery')) {
      const shipments = await prisma.shipment.findMany({
        where: user.role === 'ADMIN' ? {} : user.role === 'DISTRIBUTOR' ? { distributorId: user.id } : { order: { consumerId: user.id } },
        include: { order: true },
        orderBy: { updatedAt: 'desc' },
        take: 5,
      });
      const lines = shipments.map(
        (s) => `• Shipment #${s.id.slice(-6).toUpperCase()} — ${s.status} (${s.currentLocation || 'In Transit'})`
      );
      return {
        reply:
          shipments.length > 0
            ? `🚚 Active Shipments (${shipments.length}):\n${lines.join('\n')}`
            : `🚚 No shipments assigned right now. Check /distributor/dashboard to claim available orders.`,
        sources: [],
        badgeType: 'verified_private',
        generationProvenance: 'LIVE_DATABASE_QUERY',
      };
    }

    // 4. Private Farm Crops, Soil & NDVI Health
    if (
      lower.includes('my harvest') ||
      lower.includes('my crop') ||
      lower.includes('my field') ||
      lower.includes('my farm') ||
      lower.includes('ndvi') ||
      lower.includes('satellite') ||
      lower.includes('soil')
    ) {
      const farm = await prisma.farm.findUnique({
        where: { userId: user.id },
        include: {
          crops: { orderBy: { updatedAt: 'desc' }, take: 10 },
          fields: {
            include: {
              ndviReadings: { orderBy: { imageDate: 'desc' }, take: 1 },
              soilReadings: { orderBy: { recordedAt: 'desc' }, take: 1 },
            },
          },
        },
      });

      if (!farm) {
        return {
          reply: `🌱 No farm is linked to your account (${user.role}). Farmers can register their farm at /farmer/dashboard.`,
          sources: [],
          badgeType: 'verified_private',
          generationProvenance: 'LIVE_DATABASE_QUERY',
        };
      }

      const lines = [`🌾 ${farm.name} (${farm.size} ha • ${farm.certification || 'Standard'})`];
      if (farm.crops.length > 0) {
        lines.push(`\n📋 Crops (${farm.crops.length}):`);
        farm.crops.forEach((c) => {
          lines.push(`• ${c.name} — ${c.growthStage.replace(/_/g, ' ')} (${c.area} ha, est. ${c.estimatedYield || 0} kg)`);
        });
      }
      const latestNdvi = farm.fields.flatMap((f) => f.ndviReadings)[0];
      if (latestNdvi) {
        lines.push(`\n🛰️ Latest Sentinel-2 NDVI: ${latestNdvi.ndviScore.toFixed(2)} (${latestNdvi.stressFlag ? 'Stressed' : 'Healthy'})`);
      }
      const latestSoil = farm.fields.flatMap((f) => f.soilReadings)[0];
      if (latestSoil) {
        lines.push(`🧪 Latest Soil Reading: N ${latestSoil.N}, P ${latestSoil.P}, K ${latestSoil.K}, pH ${latestSoil.pH}, Moisture ${latestSoil.moisture}%`);
      }

      return {
        reply: lines.join('\n'),
        sources: [],
        badgeType: 'verified_private',
        generationProvenance: 'LIVE_DATABASE_QUERY',
      };
    }

    // 5. Prices (Crops, Marketplace, Mandi, MSP, Tractor)
    if (/\b(price|prices|rate|rates|cost|how much|mandi|msp|apmc|value|rupee|rs|tractor)\b/.test(lower)) {
      return await fetchCropPricesReply(clean);
    }

    // 6. Website Usage / Help / Navigation Guide
    if (/\b(how to use|how do i|guide|help|website|portal|app|tutorial|navigate|where is|camera|photo|certificate|journey video|blockchain|farmer id|audit|ready to sell|list crop|qr code)\b/.test(lower)) {
      return getWebsiteGuide(clean, user?.role);
    }

    // 7. Specific Crop Growing Guides ("when to plant wheat", "how to grow tomato", etc.)
    const matchedGuideKey = Object.keys(CROP_GUIDE).find((k) => lower.includes(k));
    if (matchedGuideKey) {
      const g = CROP_GUIDE[matchedGuideKey];
      return {
        reply: [
          `🌱 Complete Cultivation Guide — ${g.title}`,
          `• Season: ${g.season}`,
          `• Sowing Time: ${g.sow}`,
          `• Harvest Time: ${g.harvest}`,
          `• Ideal Soil: ${g.soil}`,
          `• Irrigation: ${g.water}`,
          `• Pro Tip: ${g.tip}`,
        ].join('\n'),
        sources: [{ title: 'ICAR / Dept. of Agriculture Crop Advisory', url: 'https://farmer.gov.in/' }],
        badgeType: 'verified_gov',
        generationProvenance: 'AGRI_KNOWLEDGE_BASE',
      };
    }

    // 8. Water Saving & Irrigation
    if (lower.includes('water') || lower.includes('irrigat') || lower.includes('drip')) {
      return {
        reply: [
          `💧 How to Save Water on Your Farm (Up to 40–60% Savings):`,
          `• Drip Irrigation: Delivers water directly to roots, saving ~45–60% vs flood irrigation.`,
          `• Organic Mulching: Straw or plastic mulch cuts soil evaporation by ~30%.`,
          `• Morning/Evening Watering: Avoid midday evaporation losses.`,
          `• Rainwater Harvesting: Farm ponds store monsoon runoff for Rabi crops.`,
          `• Soil Moisture Monitoring: Use AgroTrace soil & NDVI alerts to water only when needed.`,
          `🏛️ Subsidy: Under PMKSY (Per Drop More Crop), small farmers get up to 55% subsidy on micro-irrigation.`,
        ].join('\n'),
        sources: [{ title: 'PMKSY Micro-Irrigation Portal', url: 'https://pmksy.gov.in/' }],
        badgeType: 'verified_gov',
        generationProvenance: 'AGRI_KNOWLEDGE_BASE',
      };
    }

    // 9. Best Crop for Acreage / Recommendation
    if (lower.includes('best crop') || lower.includes('acre') || lower.includes('recommend') || lower.includes('profitable')) {
      return {
        reply: [
          `🌾 Top Profitable Crop Plan (for ~5 Acres in India):`,
          `1. High-Value Cash Crop (2 acres): Tomatoes, Onions, or Mangoes/Apples (region-dependent) — strong direct-to-consumer margins on AgroTrace.`,
          `2. Staple Grain (2 acres): Basmati Rice (Kharif) & Sharbati Wheat (Rabi) — guaranteed MSP protection (₹2,275–₹2,300/q).`,
          `3. Soil-Restoring Legume (1 acre): Soybeans or Pulses — fixes nitrogen and lowers fertilizer cost.`,
          ``,
          `💡 Tip: Open Farmer Dashboard → AI Advisory for personalized predictions using your farm's real NPK, pH, and live weather!`,
        ].join('\n'),
        sources: [{ title: 'AgroTrace AI Crop Advisor', url: '/farmer/dashboard' }],
        badgeType: 'verified_gov',
        generationProvenance: 'AGRI_KNOWLEDGE_BASE',
      };
    }

    // 10. Fertilizer / Organic / Pest / Govt Schemes
    if (lower.includes('fertilizer') || lower.includes('organic') || lower.includes('compost') || lower.includes('npk')) {
      return {
        reply: [
          `🧪 Organic & Balanced Fertilizer Guidance:`,
          `• Always check soil N-P-K and pH before applying fertilizer (ideal pH for most crops: 6.0–7.0).`,
          `• Basal dose: Vermicompost (2–4 tons/acre) + Neem cake improves soil microbes and deters pests.`,
          `• Split Nitrogen application: Apply Urea/organic N in 2–3 splits rather than all at once to avoid leaching.`,
          `• Check Farmer Dashboard → AI Advisory for your field's exact soil reading!`,
        ].join('\n'),
        sources: [{ title: 'Soil Health Card Scheme (Govt. of India)', url: 'https://soilhealth.dac.gov.in/' }],
        badgeType: 'verified_gov',
        generationProvenance: 'AGRI_KNOWLEDGE_BASE',
      };
    }

    if (lower.includes('subsidy') || lower.includes('scheme') || lower.includes('loan') || lower.includes('insurance') || lower.includes('pm-kisan') || lower.includes('pmkisan') || lower.includes('pmfby')) {
      return {
        reply: [
          `🏛️ Key Indian Government Schemes for Farmers:`,
          `• PM-KISAN: ₹6,000/year direct income support in 3 installments.`,
          `• PMFBY (Crop Insurance): Low-premium cover (1.5% Rabi, 2% Kharif, 5% horticulture) against weather loss.`,
          `• Kisan Credit Card (KCC): Short-term crop loans at subsidized interest (~4% effective with prompt repayment).`,
          `• PMKSY: Up to 55% subsidy on drip/sprinkler irrigation.`,
          `• SMAM: 25%–50% subsidy on tractors and farm machinery.`,
        ].join('\n'),
        sources: [{ title: 'PM-KISAN & Farmer Portal', url: 'https://pmkisan.gov.in/' }],
        badgeType: 'verified_gov',
        generationProvenance: 'AGRI_KNOWLEDGE_BASE',
      };
    }

    if (lower.includes('pest') || lower.includes('disease') || lower.includes('insect') || lower.includes('blight')) {
      return {
        reply: [
          `🛡️ Integrated Pest & Disease Management (IPM):`,
          `• Preventive: Crop rotation, resistant seeds, proper spacing for airflow.`,
          `• Organic control: Neem oil spray (3–5 ml/L water) controls aphids, whiteflies, and mites.`,
          `• Traps: Yellow sticky traps and pheromone traps for early detection.`,
          `• Fungal blight: Avoid overhead watering at night; ensure good soil drainage.`,
        ].join('\n'),
        sources: [{ title: 'National Centre for Integrated Pest Management', url: 'https://ncipm.icar.gov.in/' }],
        badgeType: 'verified_gov',
        generationProvenance: 'AGRI_KNOWLEDGE_BASE',
      };
    }

    // 11. Greetings
    if (/^(hi|hello|hey|namaste|good morning|good afternoon|good evening|thanks|thank you|ok)\b/.test(lower)) {
      return {
        reply: [
          `Hello ${user?.firstName || 'there'}! 👋 I'm AgroBot, your live agricultural assistant.`,
          `Here's what you can ask me right now:`,
          `• 🌤️ Live Weather — "What's the weather today?" or "Weather in Mumbai"`,
          `• 💰 Live Prices — "Wheat price", "Apple price", or "Tractor price for small farm"`,
          `• 🌱 Crop Guides — "When to plant wheat?" or "How to grow tomato?"`,
          `• 🧭 Website Help — "How to use this website?" or "How to list crop with camera?"`,
          `• 📊 Your Data — "My crops and NDVI" or "My orders"`,
        ].join('\n'),
        sources: [],
        badgeType: 'website_guide',
        generationProvenance: 'PLATFORM_GUIDE',
      };
    }

    // 12. Smart catch-all (never returns "unable to access knowledge base")
    return {
      reply: [
        `Here's how I can help with "${clean}":`,
        `• Ask about live weather (e.g., "What's the weather right now?" or "Weather in Bengaluru")`,
        `• Ask about live prices (e.g., "Wheat price", "Apple price", "Tractor price for small farm")`,
        `• Ask cultivation tips (e.g., "When to plant wheat?", "How to save water?", "Best crop for 5 acres?")`,
        `• Ask platform instructions (e.g., "How to use this website?", "How to upload crop photo?")`,
        `• Check your live records (e.g., "My crops", "My orders", "My soil and NDVI")`,
      ].join('\n'),
      sources: [],
      badgeType: 'website_guide',
      generationProvenance: 'PLATFORM_GUIDE',
    };
  },
};
