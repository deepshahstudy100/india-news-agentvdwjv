// Global State
let articles = [];
let marketIndices = {};
let activeSector = 'all';
let correlationChart = null;
let activeIndexId = 'sensex'; // Default index focus
let dbType = 'server'; // 'server' or 'client'

// DOM Elements
const geminiKeyInput = document.getElementById('gemini-key-input');
const toggleKeyBtn = document.getElementById('toggle-key-btn');
const keyStatus = document.getElementById('key-status');
const searchQueryInput = document.getElementById('search-query');
const triggerScrapeBtn = document.getElementById('trigger-scrape-btn');
const scrapeProgressContainer = document.getElementById('scrape-progress-container');
const progressStatus = document.getElementById('progress-status');
const progressFill = document.getElementById('progress-fill');
const progressPercent = document.getElementById('progress-percent');
const sectorFilters = document.getElementById('sector-filters');
const exportDbBtn = document.getElementById('export-db-btn');
const clearDbBtn = document.getElementById('clear-db-btn');
const clearConsoleBtn = document.getElementById('clear-console-btn');
const agentLogs = document.getElementById('agent-logs');
const avgSentimentVal = document.getElementById('avg-sentiment-val');
const trendBadge = document.getElementById('trend-badge');
const sentimentMarker = document.getElementById('sentiment-marker');
const trendIcon = document.getElementById('trend-icon');
const totalArticlesVal = document.getElementById('total-articles-val');
const sentimentDistributionSub = document.getElementById('sentiment-distribution-sub');
const selectedIndexName = document.getElementById('selected-index-name');
const selectedIndexPrice = document.getElementById('selected-index-price');
const chartIndexSelect = document.getElementById('chart-index-select');
const newsSearchInput = document.getElementById('news-search-input');
const newsSortSelect = document.getElementById('news-sort-select');
const newsFeedList = document.getElementById('news-feed-list');
const newsCountLabel = document.getElementById('news-count-label');
const indicesTicker = document.getElementById('indices-ticker');
const toast = document.getElementById('toast');
const toastMessage = document.getElementById('toast-message');

// Initialize Lucide Icons
lucide.createIcons();

// --- Agent Logger Helper ---
function logAgent(message, type = 'muted') {
  const time = new Date().toLocaleTimeString();
  const line = document.createElement('div');
  line.className = `log-line text-${type}`;
  line.textContent = `[${time}] ${message}`;
  agentLogs.appendChild(line);
  agentLogs.scrollTop = agentLogs.scrollHeight;
}

// --- Toast Notification ---
function showToast(message, type = 'success') {
  toastMessage.textContent = message;
  toast.className = 'toast show';
  if (type === 'error') {
    toast.style.borderLeftColor = 'var(--color-red)';
  } else if (type === 'warning') {
    toast.style.borderLeftColor = 'var(--color-amber)';
  } else {
    toast.style.borderLeftColor = 'var(--color-primary)';
  }
  
  setTimeout(() => {
    toast.className = 'toast';
  }, 4000);
}

// --- LocalStorage API Key Management ---
function initApiKey() {
  const savedKey = localStorage.getItem('gemini_api_key');
  if (savedKey) {
    geminiKeyInput.value = savedKey;
    updateKeyStatus(true, "API Key loaded from settings.");
  } else {
    checkBackendKey();
  }
}

async function checkBackendKey() {
  try {
    const res = await fetch('/api/news');
    updateKeyStatus(false, "Enter API Key to start analysis.");
  } catch (err) {
    updateKeyStatus(false, "Could not check server status.");
  }
}

function updateKeyStatus(hasKey, message) {
  const dot = keyStatus.querySelector('.status-dot');
  const text = keyStatus.querySelector('span:last-child');
  
  if (hasKey) {
    dot.className = 'status-dot dot-success';
    text.textContent = message || "Ready for rating";
  } else {
    dot.className = 'status-dot dot-warn';
    text.textContent = message || "Provide key for news rating";
  }
}

// Toggle show/hide password key
toggleKeyBtn.addEventListener('click', () => {
  const type = geminiKeyInput.getAttribute('type') === 'password' ? 'text' : 'password';
  geminiKeyInput.setAttribute('type', type);
  const iconName = type === 'password' ? 'eye' : 'eye-off';
  toggleKeyBtn.innerHTML = `<i data-lucide="${iconName}"></i>`;
  lucide.createIcons();
});

// Save key locally on edit
geminiKeyInput.addEventListener('input', () => {
  const val = geminiKeyInput.value.trim();
  if (val) {
    localStorage.setItem('gemini_api_key', val);
    updateKeyStatus(true, "API Key saved locally.");
  } else {
    localStorage.removeItem('gemini_api_key');
    updateKeyStatus(false, "API Key removed.");
  }
});

// --- Core Data Fetching ---

async function fetchIndices() {
  try {
    logAgent("Fetching index rates from Yahoo Finance...", "muted");
    const res = await fetch('/api/indices');
    if (!res.ok) throw new Error("Index fetch failed");
    
    marketIndices = await res.json();
    renderTicker();
    updateFocusIndexDisplay();
    updateChart();
    logAgent("Market indices successfully synchronized.", "success");
  } catch (err) {
    console.error(err);
    logAgent("Failed to sync indices: " + err.message, "error");
  }
}

async function fetchNews() {
  try {
    logAgent("Loading news database...", "muted");
    const res = await fetch('/api/news');
    if (!res.ok) throw new Error("Database fetch failed");
    
    const data = await res.json();
    dbType = data.dbType || 'server';
    
    if (dbType === 'client') {
      const localData = localStorage.getItem('local_articles');
      articles = localData ? JSON.parse(localData) : [];
      logAgent("Server filesystem is read-only. Connected to local browser database.", "warn");
    } else {
      articles = data.articles || [];
      logAgent(`Database synchronized: ${articles.length} total articles loaded.`, "success");
    }
    
    renderStats();
    renderNewsFeed();
    updateChart();
    
  } catch (err) {
    console.error(err);
    logAgent("Failed to load news database: " + err.message, "error");
  }
}

// --- Scrape Action ---
triggerScrapeBtn.addEventListener('click', async () => {
  const query = searchQueryInput.value.trim();
  const apiKey = geminiKeyInput.value.trim();
  
  if (!query) {
    showToast("Please enter search terms.", "warning");
    return;
  }
  
  // Interface Lock
  triggerScrapeBtn.disabled = true;
  scrapeProgressContainer.style.display = 'block';
  progressFill.style.width = '20%';
  progressPercent.textContent = '20%';
  progressStatus.textContent = 'Contacting news feed...';
  
  logAgent(`[AI Agent] Initializing news research with terms: "${query}"`, "warn");
  logAgent("[AI Agent] Connecting to Google News RSS...", "muted");
  
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) {
      headers['X-Gemini-API-Key'] = apiKey;
    }
    
    progressFill.style.width = '45%';
    progressPercent.textContent = '45%';
    progressStatus.textContent = 'Scraping articles...';
    
    // Provide existing GUIDs to the backend so it doesn't re-scrape what we already have
    const clientGuids = articles.map(art => art.guid);
    
    const res = await fetch('/api/news', {
      method: 'POST',
      headers,
      body: JSON.stringify({ query, clientGuids })
    });
    
    progressFill.style.width = '75%';
    progressPercent.textContent = '75%';
    progressStatus.textContent = 'Rating sentiment with Gemini...';
    
    const data = await res.json();
    
    if (!res.ok) {
      if (data.status === 'key_missing') {
        updateKeyStatus(false, "Key required for sentiment analysis.");
        throw new Error("Gemini API Key missing. Please provide it in the input field.");
      }
      throw new Error(data.message || "Failed during scraping/analysis");
    }
    
    progressFill.style.width = '100%';
    progressPercent.textContent = '100%';
    progressStatus.textContent = 'Complete!';
    
    // Sync state
    if (data.dbType === 'client' || data.status === 'success_readonly') {
      dbType = 'client';
      const added = data.addedArticles || [];
      
      // Merge into local browser storage
      const existingGuids = new Set(articles.map(a => a.guid));
      const uniqueNew = added.filter(a => !existingGuids.has(a.guid));
      
      articles.push(...uniqueNew);
      // Sort articles by pubDate descending before storing
      articles.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
      
      localStorage.setItem('local_articles', JSON.stringify(articles));
      
      logAgent(`Stored ${uniqueNew.length} rated articles in browser localStorage.`, "success");
      showToast(uniqueNew.length > 0 ? `Scraped and rated ${uniqueNew.length} news items!` : 'No new articles found.');
    } else {
      dbType = 'server';
      articles = data.articles || [];
      logAgent(`[AI Agent] Analysis complete. Added/Analyzed ${data.addedCount || 0} new articles.`, "success");
      showToast(data.message || `Scraped news successfully!`);
    }
    
    renderStats();
    renderNewsFeed();
    updateChart();
    
  } catch (err) {
    console.error(err);
    logAgent("[AI Agent Error] " + err.message, "error");
    showToast(err.message, "error");
  } finally {
    // Release Lock
    setTimeout(() => {
      triggerScrapeBtn.disabled = false;
      scrapeProgressContainer.style.display = 'none';
      progressFill.style.width = '0%';
    }, 1500);
  }
});

// --- Database maintenance actions ---
clearDbBtn.addEventListener('click', async () => {
  if (!confirm("Are you sure you want to reset the database? All scraped and rated articles will be permanently deleted!")) {
    return;
  }
  
  try {
    const res = await fetch('/api/news', { method: 'DELETE' });
    const data = await res.json();
    
    if (res.ok) {
      if (dbType === 'client' || data.status === 'success_readonly') {
        localStorage.removeItem('local_articles');
        logAgent("Local browser database cleared successfully.", "warn");
      } else {
        logAgent("Server database reset successfully.", "warn");
      }
      
      articles = [];
      renderStats();
      renderNewsFeed();
      updateChart();
      showToast("Database cleared successfully.");
    } else {
      throw new Error(data.message || "Clear database failed");
    }
  } catch (err) {
    logAgent("Failed to clear database: " + err.message, "error");
    showToast(err.message, "error");
  }
});

exportDbBtn.addEventListener('click', () => {
  if (articles.length === 0) {
    showToast("No data to export.", "warning");
    return;
  }
  
  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(articles, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute("href", dataStr);
  downloadAnchor.setAttribute("download", `india-financial-news-db-${new Date().toISOString().split('T')[0]}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
  
  showToast("Database exported successfully.");
});

clearConsoleBtn.addEventListener('click', () => {
  agentLogs.innerHTML = `<div class="log-line text-muted">[System] Logs cleared.</div>`;
});

// --- Index Ticker Display ---
function renderTicker() {
  indicesTicker.innerHTML = '';
  
  if (Object.keys(marketIndices).length === 0) {
    indicesTicker.innerHTML = '<div class="ticker-loading">No market data available</div>';
    return;
  }
  
  Object.values(marketIndices).forEach(index => {
    if (index.error) return;
    
    const isPos = index.change >= 0;
    const item = document.createElement('div');
    item.className = `ticker-item ${activeIndexId === index.id ? 'active' : ''}`;
    item.title = `Click to correlate with ${index.name}`;
    
    item.innerHTML = `
      <span class="ticker-item-name">${index.name}</span>
      <div class="ticker-item-values">
        <span class="ticker-item-price">${index.currentPrice?.toLocaleString('en-IN') || '--'}</span>
        <span class="ticker-item-change ${isPos ? 'pos' : 'neg'}">
          ${isPos ? '▲' : '▼'} ${Math.abs(index.changePercent)}%
        </span>
      </div>
    `;
    
    item.addEventListener('click', () => {
      activeIndexId = index.id;
      chartIndexSelect.value = index.id;
      
      // Update active classes
      document.querySelectorAll('.ticker-item').forEach(el => el.classList.remove('active'));
      item.classList.add('active');
      
      updateFocusIndexDisplay();
      updateChart();
      logAgent(`Visualizer view switched to: ${index.name}`, "muted");
    });
    
    indicesTicker.appendChild(item);
  });
}

function updateFocusIndexDisplay() {
  const activeIndex = marketIndices[activeIndexId];
  if (!activeIndex || activeIndex.error) {
    selectedIndexName.textContent = "BSE Sensex";
    selectedIndexPrice.textContent = "Current: -- (--%)";
    return;
  }
  
  selectedIndexName.textContent = activeIndex.name;
  const isPos = activeIndex.change >= 0;
  selectedIndexPrice.innerHTML = `
    Current: <strong style="font-family: var(--font-title);">${activeIndex.currentPrice?.toLocaleString('en-IN') || '--'}</strong>
    <span class="${isPos ? 'text-success' : 'text-danger'}" style="font-weight: 700; margin-left: 6px;">
      ${isPos ? '▲' : '▼'} ${Math.abs(activeIndex.changePercent)}%
    </span>
  `;
}

// Chart index selection sync
chartIndexSelect.addEventListener('change', (e) => {
  activeIndexId = e.target.value;
  
  // Sync ticker highlight
  document.querySelectorAll('.ticker-item').forEach(el => {
    el.classList.remove('active');
  });
  const matchingTicker = indicesTicker.querySelector(`.ticker-item[title*="${marketIndices[activeIndexId]?.name}"]`);
  if (matchingTicker) {
    matchingTicker.classList.add('active');
  } else {
    renderTicker();
  }
  
  updateFocusIndexDisplay();
  updateChart();
  logAgent(`Visualizer view switched to: ${marketIndices[activeIndexId]?.name}`, "muted");
});

// --- Stats Render ---
function renderStats() {
  const filtered = activeSector === 'all' 
    ? articles 
    : articles.filter(a => a.category === activeSector);
  
  totalArticlesVal.textContent = filtered.length;
  
  if (filtered.length === 0) {
    avgSentimentVal.textContent = '0.0';
    trendBadge.textContent = 'No Data';
    trendBadge.className = 'sentiment-trend-badge neutral';
    sentimentMarker.style.left = '50%';
    sentimentDistributionSub.textContent = '0 positive, 0 negative';
    
    trendIcon.className = 'lucide-trending-up text-muted';
    trendIcon.setAttribute('data-lucide', 'trending-up');
    lucide.createIcons();
    return;
  }
  
  const posCount = filtered.filter(a => a.rating > 0).length;
  const negCount = filtered.filter(a => a.rating < 0).length;
  const neuCount = filtered.filter(a => a.rating === 0).length;
  
  sentimentDistributionSub.textContent = `${posCount} positive, ${negCount} negative, ${neuCount} neutral`;
  
  const totalSum = filtered.reduce((acc, a) => acc + a.rating, 0);
  const avg = Number((totalSum / filtered.length).toFixed(1));
  avgSentimentVal.textContent = (avg > 0 ? '+' : '') + avg;
  
  const markerPos = ((avg + 10) / 20) * 100;
  sentimentMarker.style.left = `${Math.max(0, Math.min(100, markerPos))}%`;
  
  if (avg > 1.5) {
    trendBadge.textContent = 'Bullish Trend';
    trendBadge.className = 'sentiment-trend-badge bullish';
    trendIcon.className = 'pos';
    trendIcon.setAttribute('data-lucide', 'trending-up');
  } else if (avg < -1.5) {
    trendBadge.textContent = 'Bearish Trend';
    trendBadge.className = 'sentiment-trend-badge bearish';
    trendIcon.className = 'neg';
    trendIcon.setAttribute('data-lucide', 'trending-down');
  } else {
    trendBadge.textContent = 'Neutral Trend';
    trendBadge.className = 'sentiment-trend-badge neutral';
    trendIcon.className = 'text-muted';
    trendIcon.setAttribute('data-lucide', 'trending-up');
  }
  
  lucide.createIcons();
}

// --- Sector Pills Interaction ---
sectorFilters.addEventListener('click', (e) => {
  const pill = e.target.closest('.sector-pill');
  if (!pill) return;
  
  document.querySelectorAll('.sector-pill').forEach(el => el.classList.remove('active'));
  pill.classList.add('active');
  
  activeSector = pill.getAttribute('data-sector');
  
  logAgent(`Filtering database by sector: "${activeSector}"`, "muted");
  
  renderStats();
  renderNewsFeed();
  updateChart();
});

// --- News Feed Renderer ---
function renderNewsFeed() {
  newsFeedList.innerHTML = '';
  
  let filtered = [...articles];
  
  if (activeSector !== 'all') {
    filtered = filtered.filter(a => a.category === activeSector);
  }
  
  const searchQuery = newsSearchInput.value.toLowerCase().trim();
  if (searchQuery) {
    filtered = filtered.filter(a => 
      a.title.toLowerCase().includes(searchQuery) ||
      a.summary.toLowerCase().includes(searchQuery) ||
      a.reasoning.toLowerCase().includes(searchQuery) ||
      a.source.toLowerCase().includes(searchQuery)
    );
  }
  
  const sortVal = newsSortSelect.value;
  filtered.sort((a, b) => {
    if (sortVal === 'date-desc') return new Date(b.pubDate) - new Date(a.pubDate);
    if (sortVal === 'date-asc') return new Date(a.pubDate) - new Date(b.pubDate);
    if (sortVal === 'rating-desc') return b.rating - a.rating;
    if (sortVal === 'rating-asc') return a.rating - b.rating;
    return 0;
  });
  
  newsCountLabel.textContent = `Showing ${filtered.length} of ${articles.length} articles`;
  
  if (filtered.length === 0) {
    newsFeedList.innerHTML = `
      <div class="feed-empty-state">
        <i data-lucide="search-code"></i>
        <p>No articles match your filters/search query.</p>
      </div>
    `;
    lucide.createIcons();
    return;
  }
  
  filtered.forEach(art => {
    const card = document.createElement('div');
    card.className = 'news-item-card';
    
    const ratingClass = art.rating > 0 ? 'rating-pos' : art.rating < 0 ? 'rating-neg' : 'rating-neutral';
    const ratingSymbol = art.rating > 0 ? '+' : '';
    
    const dateObj = new Date(art.pubDate);
    const dateFormatted = dateObj.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
    
    card.innerHTML = `
      <div class="news-item-top">
        <a href="${art.link}" target="_blank" class="news-headline" title="Read original article">${art.title}</a>
        <div class="news-rating-badge ${ratingClass}">${ratingSymbol}${art.rating}</div>
      </div>
      
      <div class="news-meta-row">
        <span class="news-source">${art.source}</span>
        <span class="bullet-separator">•</span>
        <span>${dateFormatted}</span>
        <span class="bullet-separator">•</span>
        <span class="news-category-badge" data-cat="${art.category}">${art.category}</span>
      </div>
      
      <p class="news-impact-summary">${art.summary}</p>
      
      <div class="news-reasoning">
        <i data-lucide="brain-circuit"></i>
        <span><strong>AI Rating Reasoning:</strong> ${art.reasoning}</span>
      </div>
    `;
    
    newsFeedList.appendChild(card);
  });
  
  lucide.createIcons();
}

newsSearchInput.addEventListener('input', renderNewsFeed);
newsSortSelect.addEventListener('change', renderNewsFeed);

// --- Chart.js Correlation Visualization ---
function updateChart() {
  const canvas = document.getElementById('correlationChart');
  if (!canvas) return;
  
  const ctx = canvas.getContext('2d');
  
  if (correlationChart) {
    correlationChart.destroy();
  }
  
  const activeIndex = marketIndices[activeIndexId];
  if (!activeIndex || !activeIndex.history || activeIndex.history.length === 0) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = "14px Plus Jakarta Sans";
    ctx.style = "#64748b";
    ctx.textAlign = "center";
    ctx.fillText("Synchronizing correlation timelines...", canvas.width / 2, canvas.height / 2);
    return;
  }
  
  const chartHistory = [...activeIndex.history].sort((a, b) => new Date(a.date) - new Date(b.date));
  
  const dates = chartHistory.map(h => {
    const d = new Date(h.date);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  });
  
  const indexPrices = chartHistory.map(h => h.close);
  
  // Calculate 3-day sentiment SMA matching the index dates
  const sentimentSMA = chartHistory.map(h => {
    const indexDate = new Date(h.date);
    const startDate = new Date(indexDate);
    startDate.setDate(startDate.getDate() - 2);
    
    const sectorFiltered = activeSector === 'all' 
      ? articles 
      : articles.filter(a => a.category === activeSector);
      
    const windowArticles = sectorFiltered.filter(a => {
      const artDate = new Date(a.pubDate.split('T')[0]);
      return artDate >= startDate && artDate <= indexDate;
    });
    
    if (windowArticles.length === 0) {
      return 0;
    }
    
    const sum = windowArticles.reduce((acc, a) => acc + a.rating, 0);
    return Number((sum / windowArticles.length).toFixed(2));
  });
  
  correlationChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: dates,
      datasets: [
        {
          label: `${activeIndex.name} Price (INR)`,
          data: indexPrices,
          borderColor: '#3b82f6',
          backgroundColor: 'rgba(59, 130, 246, 0.05)',
          borderWidth: 2,
          yAxisID: 'y-price',
          tension: 0.1,
          pointRadius: 2,
          pointHoverRadius: 5,
          fill: true
        },
        {
          label: 'AI Sentiment SMA (3-Day)',
          data: sentimentSMA,
          borderColor: '#10b981',
          backgroundColor: 'transparent',
          borderWidth: 2.5,
          borderDash: [5, 3],
          yAxisID: 'y-sentiment',
          tension: 0.3,
          pointRadius: 3,
          pointHoverRadius: 6,
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: {
          position: 'top',
          labels: {
            color: '#cbd5e1',
            font: {
              family: 'Plus Jakarta Sans',
              size: 11,
              weight: 'bold'
            }
          }
        },
        tooltip: {
          backgroundColor: '#101625',
          titleColor: '#f8fafc',
          bodyColor: '#cbd5e1',
          borderColor: '#1e293b',
          borderWidth: 1,
          titleFont: { family: 'Plus Jakarta Sans', weight: 'bold' },
          bodyFont: { family: 'Plus Jakarta Sans' }
        }
      },
      scales: {
        x: {
          grid: {
            color: '#1e293b',
            drawBorder: false
          },
          ticks: {
            color: '#64748b',
            font: { family: 'Plus Jakarta Sans', size: 10 }
          }
        },
        'y-price': {
          type: 'linear',
          position: 'left',
          grid: {
            color: '#1e293b',
            drawBorder: false
          },
          ticks: {
            color: '#cbd5e1',
            font: { family: 'Outfit', size: 10 },
            callback: function(value) {
              return value.toLocaleString('en-IN');
            }
          },
          title: {
            display: true,
            text: 'Index Close Price',
            color: '#cbd5e1',
            font: { family: 'Plus Jakarta Sans', size: 11, weight: 'bold' }
          }
        },
        'y-sentiment': {
          type: 'linear',
          position: 'right',
          min: -10,
          max: 10,
          grid: {
            drawOnChartArea: false,
            drawBorder: false
          },
          ticks: {
            color: '#cbd5e1',
            font: { family: 'Outfit', size: 10 },
            stepSize: 2
          },
          title: {
            display: true,
            text: 'Sentiment Rating (-10 to +10)',
            color: '#cbd5e1',
            font: { family: 'Plus Jakarta Sans', size: 11, weight: 'bold' }
          }
        }
      }
    }
  });
}

// --- App Bootstrap ---
window.addEventListener('DOMContentLoaded', () => {
  initApiKey();
  
  // Initial syncs
  fetchIndices();
  fetchNews();
  
  // Polling updates: fetch index data every 3 minutes, news database every 30 seconds
  setInterval(fetchIndices, 3 * 60 * 1000);
  setInterval(fetchNews, 30 * 1000);
});
