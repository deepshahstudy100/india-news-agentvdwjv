import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Resolve directory name in ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Middleware
app.use(cors());
app.use(express.json());

// Import serverless API handlers
import newsHandler from './api/news.js';
import indicesHandler from './api/indices.js';

// Route API requests
app.all('/api/news', newsHandler);
app.all('/api/indices', indicesHandler);

// Serve static frontend assets from the root directory
app.use(express.static(__dirname));

// Direct fallback to index.html for client side routing
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Start server
app.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`🚀 Indian Financial News Agent Server running!`);
  console.log(`👉 Access Dashboard at: http://localhost:${PORT}`);
  console.log(`======================================================\n`);
});
