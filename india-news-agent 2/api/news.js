import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';
import xml2js from 'xml2js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, '../db.json');

// Helper to read database
async function readDB() {
  try {
    const data = await fs.readFile(dbPath, 'utf8');
    return JSON.parse(data);
  } catch (err) {
    return { articles: [] };
  }
}

// Helper to write database (handles read-only filesystems on serverless hosts)
async function writeDB(data) {
  try {
    await fs.writeFile(dbPath, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.warn("Database write failed (likely read-only serverless filesystem):", err.message);
    return false;
  }
}

// Parse RSS XML
const parser = new xml2js.Parser({ explicitArray: false, mergeAttrs: true });

async function fetchNewsRSS(query) {
  const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`;
  
  const response = await axios.get(rssUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
    },
    timeout: 10000
  });

  const result = await parser.parseStringPromise(response.data);
  let items = result?.rss?.channel?.item || [];
  if (!Array.isArray(items)) {
    items = [items];
  }
  return items;
}

// Batch Sentiment Analysis using Gemini 1.5 Flash
const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent';

async function analyzeSentimentBatch(articles, apiKey) {
  if (!apiKey) {
    throw new Error("Gemini API Key is missing. Add it to .env or pass X-Gemini-API-Key header.");
  }

  const articleListPrompt = articles.map((art, idx) => {
    return `ID: ${idx}\nHeadline: ${art.title}\nSource: ${art.source}\nDate: ${art.pubDate}\n---`;
  }).join('\n');

  const systemInstruction = `You are a specialized AI Agent for Indian Financial News Research. Your task is to analyze news headlines and rate their financial impact on the Indian stock market (Sensex, Nifty) and economy.
For each article, you must provide:
1. A rating from -10 to +10.
   - Negative ratings (-10 to -1) indicate negative impact (e.g., disappointing earnings, inflation rising, rate hikes, regulatory restrictions, GDP slowdowns, bearish macro indicators).
   - Positive ratings (+1 to +10) indicate positive impact (e.g., strong corporate earnings, GDP beating forecasts, RBI rate cuts, foreign inflows, government incentives/reforms).
   - 0 indicates neutral, minor, or non-market financial news.
2. A category, which must be exactly one of: "Macroeconomy", "Banking & Finance", "IT & Tech", "Automobile", "Energy & Power", "Infrastructure", "Pharma & Healthcare", "FMCG", "Other".
3. A 1-sentence impact summary.
4. A 1-sentence reasoning for your rating.

Output a JSON object containing a list named "results". The list must contain objects with keys: "id" (the article ID provided as an integer), "rating" (an integer or decimal between -10 and 10), "category", "summary", and "reasoning".
Ensure the output is valid JSON. Return ONLY the raw JSON object. Do not wrap in markdown tags like \`\`\`json.`;

  const requestBody = {
    contents: [
      {
        parts: [
          {
            text: `${systemInstruction}\n\nHere are the news articles to analyze:\n\n${articleListPrompt}`
          }
        ]
      }
    ],
    generationConfig: {
      responseMimeType: "application/json"
    }
  };

  const response = await axios.post(`${GEMINI_API_URL}?key=${apiKey}`, requestBody, {
    headers: { 'Content-Type': 'application/json' },
    timeout: 20000
  });

  const responseText = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!responseText) {
    throw new Error("No response text returned from Gemini API");
  }

  try {
    const parsed = JSON.parse(responseText);
    return parsed.results || [];
  } catch (err) {
    console.error("Gemini output parsing failed. Raw response was:", responseText);
    throw new Error("Failed to parse Gemini response as JSON: " + err.message);
  }
}

// Router handler for Vercel & Express
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Gemini-API-Key');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const db = await readDB();

  // GET: Fetch all rated news in database
  if (req.method === 'GET') {
    try {
      const fileData = await fs.readFile(dbPath, 'utf8');
      const parsed = JSON.parse(fileData);
      const sorted = [...parsed.articles].sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
      return res.status(200).json({ articles: sorted, dbType: "server" });
    } catch (err) {
      // Fallback if db.json cannot be read (e.g. read-only env without file)
      return res.status(200).json({ articles: [], dbType: "client" });
    }
  }

  // DELETE: Reset the database
  if (req.method === 'DELETE') {
    const success = await writeDB({ articles: [] });
    if (!success) {
      return res.status(200).json({ 
        status: "success_readonly", 
        message: "Server database is read-only. Resetting browser-side storage instead." 
      });
    }
    return res.status(200).json({ status: "success", message: "Database cleared." });
  }

  // POST: Trigger news research / scraping
  if (req.method === 'POST') {
    try {
      const query = req.body?.query || 'Sensex OR Nifty OR (Indian stock market) OR (Indian economy)';
      const apiKey = req.headers['x-gemini-api-key'] || process.env.GEMINI_API_KEY;

      if (!apiKey) {
        return res.status(400).json({
          status: "key_missing",
          message: "Gemini API key is required. Please set GEMINI_API_KEY in .env or provide it in the X-Gemini-API-Key header."
        });
      }

      console.log(`[Agent] Fetching news for query: "${query}"`);
      const rawFeed = await fetchNewsRSS(query);
      console.log(`[Agent] Scraped ${rawFeed.length} articles from Google News RSS.`);

      // Extract details
      const parsedFeed = rawFeed.map(item => {
        const sourceName = typeof item.source === 'object' ? (item.source._ || item.source.name || 'News') : (item.source || 'News');
        return {
          title: item.title,
          link: item.link,
          pubDate: item.pubDate || new Date().toUTCString(),
          source: sourceName,
          guid: item.guid?._ || item.guid || item.link
        };
      });

      // Filter articles that are NOT in db
      // We will de-duplicate against the requested articles list sent from client if available,
      // or fallback to the local server database.
      const clientGuids = req.body?.clientGuids || [];
      const existingGuids = clientGuids.length > 0 ? new Set(clientGuids) : new Set(db.articles.map(art => art.guid));
      const newArticles = parsedFeed.filter(art => !existingGuids.has(art.guid));

      console.log(`[Agent] Identified ${newArticles.length} new articles to analyze.`);

      if (newArticles.length === 0) {
        return res.status(200).json({
          status: "success",
          message: "No new articles found. Database is up to date.",
          articles: db.articles,
          addedArticles: [],
          addedCount: 0
        });
      }

      // Cap batch size for analysis at 15
      const batchToAnalyze = newArticles.slice(0, 15);
      console.log(`[Agent] Sending batch of ${batchToAnalyze.length} articles to Gemini for rating...`);

      const analysisResults = await analyzeSentimentBatch(batchToAnalyze, apiKey);

      // Merge ratings with article details
      const ratedArticles = batchToAnalyze.map((art, idx) => {
        const ratingData = analysisResults.find(r => r.id === idx) || {
          rating: 0,
          category: "Other",
          summary: "Neutral market news.",
          reasoning: "Failed to parse analysis for this item."
        };

        return {
          ...art,
          rating: Number(ratingData.rating),
          category: ratingData.category || "Other",
          summary: ratingData.summary || art.title,
          reasoning: ratingData.reasoning || "Neutral financial impact.",
          analyzedAt: new Date().toISOString()
        };
      });

      // Try updating database
      db.articles.push(...ratedArticles);
      const writeSuccess = await writeDB(db);

      if (!writeSuccess) {
        // Return results to be saved client-side
        return res.status(200).json({
          status: "success_readonly",
          message: "Analyzed news successfully. Server database is read-only; saving in browser local storage.",
          addedArticles: ratedArticles,
          dbType: "client",
          addedCount: ratedArticles.length
        });
      }

      const sorted = [...db.articles].sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
      return res.status(200).json({
        status: "success",
        message: `Successfully analyzed and added ${ratedArticles.length} news articles.`,
        articles: sorted,
        addedArticles: ratedArticles,
        dbType: "server",
        addedCount: ratedArticles.length
      });

    } catch (err) {
      console.error("[Agent Error] Scraping or analysis failed:", err);
      return res.status(500).json({
        status: "error",
        message: err.message || "Failed to fetch or analyze news."
      });
    }
  }

  return res.status(405).json({ message: "Method not allowed" });
}
