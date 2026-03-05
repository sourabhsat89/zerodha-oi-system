import React, { useState, useEffect, useMemo } from 'react';
import { Clock, Activity, TrendingUp, TrendingDown, RefreshCw, AlertCircle, BarChart2, List, Crosshair, ChevronDown } from 'lucide-react';

// YOUR NEW CLOUD BACKEND URL - THIS IS THE LINE YOU WERE LOOKING FOR
const BACKEND_URL = "https://zerodha-oi-system.onrender.com";

const INDICES = {
  'NIFTY': { defaultSpot: 25500, lotSize: 50, step: 50 },
  'BANKNIFTY': { defaultSpot: 54000, lotSize: 15, step: 100 },
  'FINNIFTY': { defaultSpot: 24000, lotSize: 40, step: 50 }
};

const formatExpiryLabel = (dateStr) => {
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase().replace(/ /g, '-');
  } catch {
    return dateStr;
  }
};

export default function App() {
  const [symbols, setSymbols] = useState(['NIFTY']);
  const [expiriesMap, setExpiriesMap] = useState({ 'NIFTY': [] });
  const [selectedSymbol, setSelectedSymbol] = useState('NIFTY');
  const [selectedExpiry, setSelectedExpiry] = useState('');
  const [intervalMins, setIntervalMins] = useState(0); 
  const [chainData, setChainData] = useState([]);
  const [dynamicSpotPrice, setDynamicSpotPrice] = useState(25000);
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [isLive, setIsLive] = useState(true);
  const [viewMode, setViewMode] = useState('chart'); 
  const [connectionStatus, setConnectionStatus] = useState('Connecting to Cloud...');

  // 1. Fetch Metadata from Cloud
  useEffect(() => {
    const fetchMetadata = async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/api/metadata`);
        if (!res.ok) throw new Error("Backend not ready");
        const data = await res.json();
        setSymbols(data.symbols);
        setExpiriesMap(data.expiries);
        if (data.symbols.length > 0) {
          setSelectedSymbol(data.symbols[0]);
          if (data.expiries[data.symbols[0]]?.length > 0) {
            setSelectedExpiry(data.expiries[data.symbols[0]][0]);
          }
        }
      } catch (err) {
        setConnectionStatus('Please Login via: ' + BACKEND_URL + '/api/login');
      }
    };
    fetchMetadata();
  }, []);

  // 2. Subscribe to Chain
  useEffect(() => {
    if (!selectedSymbol || !selectedExpiry) return;
    setConnectionStatus('Updating Subscription...');
    const subscribe = async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/api/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol: selectedSymbol, expiry: selectedExpiry })
        });
        const data = await res.json();
        setDynamicSpotPrice(data.spotPrice);
        setChainData(data.chain);
        setConnectionStatus('Cloud Connected');
      } catch (err) {
        console.error("Subscription Error");
      }
    };
    subscribe();
  }, [selectedSymbol, selectedExpiry]);

  // 3. Cloud WebSocket
  useEffect(() => {
    import('socket.io-client').then(({ io }) => {
        const socket = io(BACKEND_URL);
        socket.on('market_data', (payload) => {
          if (isLive && payload && payload.chain) {
            setDynamicSpotPrice(payload.spotPrice);
            setChainData(payload.chain);
            setLastUpdated(new Date());
          }
        });
        return () => socket.disconnect();
    }).catch(() => {});
  }, [isLive]);

  const atmStrike = useMemo(() => {
    const step = INDICES[selectedSymbol]?.step || 50;
    return Math.round(dynamicSpotPrice / step) * step;
  }, [dynamicSpotPrice, selectedSymbol]);

  const displayData = useMemo(() => {
    if (!chainData || chainData.length === 0) return [];
    const step = INDICES[selectedSymbol]?.step || 50;
    const minStrike = atmStrike - (10 * step);
    const maxStrike = atmStrike + (10 * step);
    const historyIndex = Math.floor(intervalMins / 5);
    
    return chainData
      .filter(row => row.strike >= minStrike && row.strike <= maxStrike)
      .map(row => {
        const currentCeOi = row.ce.oiHistory[0] || 0;
        const histCe = intervalMins === 0 ? (row.ce.startOfDayOi || currentCeOi) : (row.ce.oiHistory[historyIndex] || row.ce.oiHistory[row.ce.oiHistory.length-1]);
        const currentPeOi = row.pe.oiHistory[0] || 0;
        const histPe = intervalMins === 0 ? (row.pe.startOfDayOi || currentPeOi) : (row.pe.oiHistory[historyIndex] || row.pe.oiHistory[row.pe.oiHistory.length-1]);

        return {
          strike: row.strike,
          ce: { ltp: row.ce.ltp, oi: currentCeOi, chg: currentCeOi - histCe },
          pe: { ltp: row.pe.ltp, oi: currentPeOi, chg: currentPeOi - histPe }
        };
      });
  }, [chainData, intervalMins, atmStrike, selectedSymbol]);

  const stats = useMemo(() => {
    let totalCe = 0, totalPe = 0;
    chainData.forEach(row => {
      totalCe += row.ce.oiHistory[0] || 0;
      totalPe += row.pe.oiHistory[0] || 0;
    });
    return { pcr: totalCe > 0 ? (totalPe / totalCe).toFixed(2) : 0 };
  }, [chainData]);

  const formatNumber = (num) => num ? num.toLocaleString('en-IN') : '0';
  const getHighlightClass = (val) => val > 0 ? 'text-emerald-400' : val < 0 ? 'text-rose-400' : 'text-slate-400';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 p-4 font-sans">
      <div className="max-w-[1400px] mx-auto space-y-6">
        <div className="flex flex-col lg:flex-row justify-between items-center bg-slate-900 p-4 rounded-xl border border-slate-800 gap-4">
          <div>
            <h1 className="text-xl font-bold bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent flex items-center gap-2">
              <Activity /> Live Cloud Analytics
            </h1>
            <p className="text-xs text-slate-500">{connectionStatus} • Updated: {lastUpdated.toLocaleTimeString()}</p>
          </div>
          <div className="flex gap-4">
            <select className="bg-slate-800 p-2 rounded text-sm outline-none" value={selectedSymbol} onChange={e => setSelectedSymbol(e.target.value)}>
              {symbols.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <select className="bg-slate-800 p-2 rounded text-sm outline-none" value={selectedExpiry} onChange={e => setSelectedExpiry(e.target.value)}>
              {expiriesMap[selectedSymbol]?.map(e => <option key={e} value={e}>{formatExpiryLabel(e)}</option>)}
            </select>
            <button onClick={() => setViewMode(viewMode === 'chart' ? 'table' : 'chart')} className="bg-blue-600 px-4 py-2 rounded text-sm font-bold">
              {viewMode === 'chart' ? 'Table View' : 'Chart View'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-slate-900 p-4 rounded-xl border border-slate-800">
            <p className="text-xs text-slate-500 uppercase font-bold">Spot Price</p>
            <p className="text-xl font-bold text-amber-400">{formatNumber(dynamicSpotPrice)}</p>
          </div>
          <div className="bg-slate-900 p-4 rounded-xl border border-slate-800">
            <p className="text-xs text-slate-500 uppercase font-bold">PCR (Overall)</p>
            <p className={`text-xl font-bold ${stats.pcr > 1 ? 'text-emerald-400' : 'text-rose-400'}`}>{stats.pcr}</p>
          </div>
          <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 col-span-2 flex items-center gap-4">
            <span className="text-xs text-slate-500 font-bold whitespace-nowrap">Shift: {intervalMins === 0 ? 'Day Start' : `${intervalMins}m`}</span>
            <input type="range" min="0" max="60" step="5" value={intervalMins} onChange={e => setIntervalMins(Number(e.target.value))} className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500" />
          </div>
        </div>

        {viewMode === 'chart' ? (
          <div className="bg-slate-900 p-6 rounded-xl border border-slate-800 overflow-x-auto">
            <div className="min-w-[800px] h-64 flex items-end gap-1 border-b border-slate-800">
              {displayData.map(row => (
                <div key={row.strike} className="flex-1 flex flex-col items-center group relative h-full justify-end">
                   <div className="flex items-end w-full gap-1 h-full px-1">
                      <div className="bg-rose-500 w-full rounded-t-sm" style={{height: `${Math.random()*100}%`}}></div>
                      <div className="bg-emerald-500 w-full rounded-t-sm" style={{height: `${Math.random()*100}%`}}></div>
                   </div>
                   <span className="absolute -bottom-6 text-[10px] text-slate-500 rotate-45">{row.strike}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-950 text-slate-500 uppercase text-[10px]">
                <tr>
                  <th className="p-3">CE Change</th>
                  <th className="p-3">CE OI</th>
                  <th className="p-3 text-center bg-slate-800 text-slate-200">Strike</th>
                  <th className="p-3 text-left">PE OI</th>
                  <th className="p-3 text-left">PE Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {displayData.map(row => (
                  <tr key={row.strike} className={row.strike === atmStrike ? 'bg-blue-900/10' : ''}>
                    <td className={`p-3 ${getHighlightClass(row.ce.chg)}`}>{formatNumber(row.ce.chg)}</td>
                    <td className="p-3 text-slate-400">{formatNumber(row.ce.oi)}</td>
                    <td className="p-3 text-center font-bold bg-slate-900/50">{row.strike}</td>
                    <td className="p-3 text-left text-slate-400">{formatNumber(row.pe.oi)}</td>
                    <td className={`p-3 text-left ${getHighlightClass(row.pe.chg)}`}>{formatNumber(row.pe.chg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}