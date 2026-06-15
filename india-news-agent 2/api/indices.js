import axios from 'axios';

const TICKERS = {
  sensex: '^BSESN',
  nifty: '^NSEI',
  bank: '^NSEBANK',
  it: '^CNXIT',
  auto: '^CNXAUTO',
  pharma: '^CNXPHARMA',
  fmcg: '^CNXFMCG'
};

// Simple In-Memory Cache
let cache = {
  data: null,
  timestamp: 0
};
const CACHE_DURATION = 10 * 60 * 1000; // 10 minutes

async function fetchIndexChart(tickerName, tickerSymbol) {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(tickerSymbol)}?range=1mo&interval=1d`;
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36'
      },
      timeout: 8000
    });

    const result = response.data?.chart?.result?.[0];
    if (!result) {
      throw new Error(`No data returned for ${tickerSymbol}`);
    }

    const timestamps = result.timestamp || [];
    const quotes = result.indicators?.quote?.[0] || {};
    const closes = quotes.close || [];
    const meta = result.meta || {};

    const history = timestamps.map((ts, idx) => {
      const date = new Date(ts * 1000).toISOString().split('T')[0];
      return {
        date,
        close: closes[idx] !== null ? Number(closes[idx].toFixed(2)) : null
      };
    }).filter(pt => pt.close !== null);

    const currentPrice = meta.regularMarketPrice || (history.length > 0 ? history[history.length - 1].close : null);
    const prevClose = meta.chartPreviousClose || (history.length > 1 ? history[history.length - 2].close : null);
    const change = currentPrice && prevClose ? (currentPrice - prevClose) : 0;
    const changePercent = prevClose ? (change / prevClose) * 100 : 0;

    let friendlyName = tickerName;
    if (tickerSymbol === '^BSESN') friendlyName = 'BSE Sensex';
    else if (tickerSymbol === '^NSEI') friendlyName = 'Nifty 50';
    else if (tickerSymbol === '^NSEBANK') friendlyName = 'Nifty Bank';
    else if (tickerSymbol === '^CNXIT') friendlyName = 'Nifty IT';
    else if (tickerSymbol === '^CNXAUTO') friendlyName = 'Nifty Auto';
    else if (tickerSymbol === '^CNXPHARMA') friendlyName = 'Nifty Pharma';
    else if (tickerSymbol === '^CNXFMCG') friendlyName = 'Nifty FMCG';

    return {
      id: tickerName,
      symbol: tickerSymbol,
      name: friendlyName,
      currentPrice: currentPrice ? Number(currentPrice.toFixed(2)) : null,
      change: Number(change.toFixed(2)),
      changePercent: Number(changePercent.toFixed(2)),
      history
    };
  } catch (err) {
    console.error(`Error fetching index chart for ${tickerSymbol}:`, err.message);
    return {
      id: tickerName,
      symbol: tickerSymbol,
      name: tickerName.toUpperCase(),
      error: true,
      message: err.message,
      history: []
    };
  }
}

export default async function handler(req, res) {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ message: "Method not allowed" });
  }

  const now = Date.now();
  
  // Return cached data if valid and not forced to refresh
  const forceRefresh = req.query.refresh === 'true';
  if (!forceRefresh && cache.data && (now - cache.timestamp < CACHE_DURATION)) {
    return res.status(200).json(cache.data);
  }

  try {
    const promises = Object.entries(TICKERS).map(([name, symbol]) => fetchIndexChart(name, symbol));
    const results = await Promise.all(promises);

    const indexedResults = {};
    results.forEach(res => {
      indexedResults[res.id] = res;
    });

    // Save to cache
    cache = {
      data: indexedResults,
      timestamp: now
    };

    return res.status(200).json(indexedResults);
  } catch (err) {
    console.error("Index fetching process error:", err);
    return res.status(500).json({
      status: "error",
      message: err.message || "Failed to fetch market indices."
    });
  }
}
