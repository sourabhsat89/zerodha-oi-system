require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { KiteConnect, KiteTicker } = require('kiteconnect');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json()); 
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*", methods: ["GET", "POST"] } });

const apiKey = process.env.KITE_API_KEY;
const apiSecret = process.env.KITE_API_SECRET;
let kc = new KiteConnect({ api_key: apiKey });
let ticker = null;
let accessToken = null;

let allNfoInstruments = [];
let optionChainData = [];
let tokenMap = {};
let currentSpotPrice = 0;
let activeTokens = [];

const INDEX_MAP = {
  'NIFTY': { underlying: 'NSE:NIFTY 50', step: 50 },
  'BANKNIFTY': { underlying: 'NSE:NIFTY BANK', step: 100 },
  'FINNIFTY': { underlying: 'NSE:NIFTY FIN SERVICE', step: 50 }
};

// --- Helper: Check if Market is Open (IST Timezone) ---
function isMarketOpen() {
  const now = new Date();
  // Convert current UTC time to IST by adding 5 hours 30 mins (330 mins)
  const istTime = new Date(now.getTime() + (330 * 60000));
  const hours = istTime.getUTCHours();
  const mins = istTime.getUTCMinutes();
  const time = hours * 100 + mins; // format as HHMM
  
  // Return true only between 09:15 AM and 03:30 PM
  return time >= 915 && time <= 1530;
}

async function loadInstruments() {
  console.log("Downloading master instrument list from exchange...");
  allNfoInstruments = await kc.getInstruments("NFO");
  console.log(`Loaded ${allNfoInstruments.length} NFO instruments.`);
}

async function subscribeToChain(symbol, expiry) {
  try {
    const config = INDEX_MAP[symbol];
    if (!config) throw new Error("Unsupported symbol");

    const ltpRes = await kc.getLTP([config.underlying]);
    currentSpotPrice = ltpRes[config.underlying].last_price;
    console.log(`Live Spot Price for ${symbol}: ${currentSpotPrice}`);

    const baseStrike = Math.round(currentSpotPrice / config.step) * config.step;
    const requiredStrikes = [];
    
    // UPDATE 1: Limited to +/- 10 Strikes from ATM
    for (let i = -50; i <= 50; i++) requiredStrikes.push(baseStrike + (i * config.step));

    optionChainData = [];
    tokenMap = {};
    const newTokensToSubscribe = [];

    const chainInstruments = allNfoInstruments.filter(ins => {
      const expStr = (ins.expiry instanceof Date) ? ins.expiry.toISOString().split('T')[0] : String(ins.expiry).split('T')[0];
      return ins.name === symbol && expStr === expiry;
    });

    requiredStrikes.forEach((strike) => {
      const ceIns = chainInstruments.find(ins => ins.strike == strike && ins.instrument_type === 'CE');
      const peIns = chainInstruments.find(ins => ins.strike == strike && ins.instrument_type === 'PE');

      if (ceIns && peIns) {
        tokenMap[ceIns.instrument_token] = { strike, type: 'ce', index: optionChainData.length };
        tokenMap[peIns.instrument_token] = { strike, type: 'pe', index: optionChainData.length };
        
        newTokensToSubscribe.push(Number(ceIns.instrument_token));
        newTokensToSubscribe.push(Number(peIns.instrument_token));

        optionChainData.push({
          strike: strike,
          // UPDATE 2: Added startOfDayOi to track total daily change
          ce: { ltp: 0, oiHistory: [0], startOfDayOi: null },
          pe: { ltp: 0, oiHistory: [0], startOfDayOi: null }
        });
      }
    });

    if (ticker) {
      if (activeTokens.length > 0) ticker.unsubscribe(activeTokens);
      ticker.subscribe(newTokensToSubscribe);
      ticker.setMode(ticker.modeFull, newTokensToSubscribe);
    } else {
      startTicker(newTokensToSubscribe);
    }
    
    activeTokens = newTokensToSubscribe;
    console.log(`Subscribed to ${activeTokens.length} options for ${symbol} Exp: ${expiry}`);

  } catch (err) {
    console.error("Subscription Error:", err);
  }
}

function startTicker(tokens) {
  ticker = new KiteTicker({ api_key: apiKey, access_token: accessToken });

  ticker.on('connect', () => {
    ticker.subscribe(tokens);
    ticker.setMode(ticker.modeFull, tokens);
  });

  ticker.on('ticks', (ticks) => {
    ticks.forEach(tick => {
      const mapInfo = tokenMap[tick.instrument_token];
      if (mapInfo) {
        const row = optionChainData[mapInfo.index];
        const opt = mapInfo.type === 'ce' ? row.ce : row.pe;
        
        opt.ltp = tick.last_price;
        opt.oiHistory[0] = tick.oi;
        
        // Capture the baseline "Day Start" OI reading when the first tick arrives
        if (opt.startOfDayOi === null && tick.oi > 0) {
            opt.startOfDayOi = tick.oi;
        }
      }
    });
  });

  ticker.connect();

  // UPDATE 3: Snapshot memory freezes after market hours so historical calculations don't drop to 0
  setInterval(() => {
    if (isMarketOpen()) {
      optionChainData.forEach(row => {
        row.ce.oiHistory.splice(1, 0, row.ce.oiHistory[0]);
        row.pe.oiHistory.splice(1, 0, row.pe.oiHistory[0]);
        if (row.ce.oiHistory.length > 13) row.ce.oiHistory.pop();
        if (row.pe.oiHistory.length > 13) row.pe.oiHistory.pop();
      });
    }
  }, 5 * 60 * 1000);

  setInterval(() => {
    io.emit('market_data', { spotPrice: currentSpotPrice, chain: optionChainData });
  }, 2000);
}

// --- API ENDPOINTS ---
app.get('/api/login', (req, res) => res.redirect(kc.getLoginURL()));

app.get('/api/callback', async (req, res) => {
  const requestToken = req.query.request_token;
  if (!requestToken) return res.status(400).send("No request token provided.");
  try {
    const response = await kc.generateSession(requestToken, apiSecret);
    accessToken = response.access_token;
    kc.setAccessToken(accessToken);
    console.log("Login successful! Access Token obtained.");
    await loadInstruments();
    res.send("<h1>Login Successful!</h1><p>Backend is ready. You can close this window and open your React Dashboard.</p>");
  } catch (err) {
    res.status(500).send("Login failed.");
  }
});

app.get('/api/metadata', (req, res) => {
  if (allNfoInstruments.length === 0) return res.status(400).json({ error: "Not logged in yet" });
  const metadata = { symbols: Object.keys(INDEX_MAP), expiries: {} };
  Object.keys(INDEX_MAP).forEach(sym => {
    const expiries = [...new Set(allNfoInstruments.filter(ins => ins.name === sym).map(ins => {
        return (ins.expiry instanceof Date) ? ins.expiry.toISOString().split('T')[0] : String(ins.expiry).split('T')[0];
    }))];
    metadata.expiries[sym] = expiries.sort((a, b) => new Date(a) - new Date(b)).slice(0, 10);
  });
  res.json(metadata);
});

app.post('/api/subscribe', async (req, res) => {
  const { symbol, expiry } = req.body;
  if (!symbol || !expiry) return res.status(400).json({ error: "Missing symbol or expiry" });
  await subscribeToChain(symbol, expiry);
  res.json({ success: true, spotPrice: currentSpotPrice, chain: optionChainData });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log(`Backend server running on port ${PORT}`));