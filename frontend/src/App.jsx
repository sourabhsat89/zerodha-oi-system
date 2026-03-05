import React, { useState, useEffect, useMemo } from 'react';
import { Clock, Activity, TrendingUp, TrendingDown, RefreshCw, AlertCircle, BarChart2, List, Crosshair, ChevronDown } from 'lucide-react';

// YOUR NEW CLOUD BACKEND URL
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

// Helper for compact number display on chart bars
const formatCompactNumber = (number) => {
  if (!number || number === 0) return '0';
  if (number >= 10000000) return (number / 10000000).toFixed(1) + 'Cr';
  if (number >= 100000) return (number / 100000).toFixed(1) + 'L';
  if (number >= 1000) return (number / 1000).toFixed(1) + 'K';
  return number;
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
        setConnectionStatus('System Ready. Please login: ' + BACKEND_URL + '/api/login');
      }
    };
    fetchMetadata();
  }, []);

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
        setDynamicSpotPrice(data.spotPrice || 25000);
        setChainData(data.chain || []);
        setConnectionStatus('Cloud Connected');
      } catch (err) {
        console.error("Subscription Error");
      }
    };
    subscribe();
  }, [selectedSymbol, selectedExpiry]);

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

  const maxOiInView = useMemo(() => {
    if (displayData.length === 0) return 1;
    return Math.max(...displayData.map(d => Math.max(d.ce.oi, d.pe.oi)), 1);
  }, [displayData]);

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
        {/* Header Section */}
        <div className="flex flex-col lg:flex-row justify-between items-center bg-slate-900 p-4 rounded-xl border border-slate-800 gap-4 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-500/10 rounded-lg">
               <Activity className="text-blue-400" size={24} />
            </div>
            <div>
              <h1 className="text-xl font-bold bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent">
                Live Cloud Analytics
              </h1>
              <p className="text-[10px] text-slate-500 uppercase tracking-widest">{connectionStatus} • {lastUpdated.toLocaleTimeString()}</p>
            </div>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <select className="bg-slate-800 px-3 py-2 rounded-lg text-sm border border-slate-700 outline-none focus:ring-2 focus:ring-blue-500" value={selectedSymbol} onChange={e => setSelectedSymbol(e.target.value)}>
              {symbols.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <select className="bg-slate-800 px-3 py-2 rounded-lg text-sm border border-slate-700 outline-none focus:ring-2 focus:ring-blue-500" value={selectedExpiry} onChange={e => setSelectedExpiry(e.target.value)}>
              {expiriesMap[selectedSymbol]?.map(e => <option key={e} value={e}>{formatExpiryLabel(e)}</option>)}
            </select>
            <button onClick={() => setViewMode(viewMode === 'chart' ? 'table' : 'chart')} className="bg-blue-600 hover:bg-blue-500 transition-colors px-4 py-2 rounded-lg text-sm font-bold shadow-lg shadow-blue-900/20">
              {viewMode === 'chart' ? 'Table View' : 'Chart View'}
            </button>
          </div>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 shadow-lg">
            <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider mb-1">Spot Price</p>
            <p className="text-xl font-bold text-amber-400">{formatNumber(dynamicSpotPrice)}</p>
          </div>
          <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 shadow-lg">
            <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider mb-1">PCR (Overall)</p>
            <p className={`text-xl font-bold ${stats.pcr > 1 ? 'text-emerald-400' : 'text-rose-400'}`}>{stats.pcr}</p>
          </div>
          <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 shadow-lg col-span-2 flex items-center gap-4">
            <div className="flex flex-col">
                <span className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">OI Shift Window</span>
                <span className="text-xs font-bold text-blue-400">{intervalMins === 0 ? 'Day Start' : `${intervalMins}m Ago`}</span>
            </div>
            <input type="range" min="0" max="60" step="5" value={intervalMins} onChange={e => setIntervalMins(Number(e.target.value))} className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500" />
          </div>
        </div>

        {/* Main Content Area */}
        {viewMode === 'chart' ? (
          <div className="bg-slate-900 p-4 pt-16 rounded-xl border border-slate-800 overflow-x-auto shadow-2xl relative">
            <div className="min-w-[900px] h-80 flex items-end gap-1.5 border-b border-slate-800 pb-1">
              {displayData.map(row => (
                <div key={row.strike} className="flex-1 flex flex-col items-center relative h-full justify-end">
                   <div className="flex items-end w-full gap-1 h-full px-0.5">
                      {/* CALL BAR */}
                      <div className="relative bg-rose-500 w-full rounded-t-sm transition-all duration-700 ease-out flex flex-col justify-end shadow-lg shadow-rose-900/20" style={{height: `${(row.ce.oi / maxOiInView) * 100}%`}}>
                         {/* Static Label (No hover required) */}
                         <span className="absolute -top-6 left-1/2 -translate-x-1/2 text-[7px] md:text-[9px] font-bold text-rose-400 whitespace-nowrap">
                            {formatCompactNumber(row.ce.oi)}
                         </span>
                      </div>
                      
                      {/* PUT BAR */}
                      <div className="relative bg-emerald-500 w-full rounded-t-sm transition-all duration-700 ease-out flex flex-col justify-end shadow-lg shadow-emerald-900/20" style={{height: `${(row.pe.oi / maxOiInView) * 100}%`}}>
                         {/* Static Label (No hover required) */}
                         <span className="absolute -top-6 left-1/2 -translate-x-1/2 text-[7px] md:text-[9px] font-bold text-emerald-400 whitespace-nowrap">
                            {formatCompactNumber(row.pe.oi)}
                         </span>
                      </div>
                   </div>
                   
                   {/* Strike Label */}
                   <span className={`absolute -bottom-7 text-[10px] rotate-45 transition-colors ${row.strike === atmStrike ? 'text-amber-400 font-black scale-110' : 'text-slate-500'}`}>
                    {row.strike}
                   </span>
                </div>
              ))}
            </div>
            
            {/* Legend */}
            <div className="mt-12 flex justify-center gap-8 text-[11px] font-bold tracking-widest text-slate-400 border-t border-slate-800 pt-4">
              <span className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-full"><div className="w-2.5 h-2.5 bg-rose-500 rounded-sm"></div> CALL OI</span>
              <span className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-full"><div className="w-2.5 h-2.5 bg-emerald-500 rounded-sm"></div> PUT OI</span>
              <span className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-full"><div className="w-2.5 h-2.5 bg-amber-400 rounded-sm"></div> ATM ZONE</span>
            </div>
          </div>
        ) : (
          <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden shadow-2xl">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-950 text-slate-500 uppercase text-[10px] tracking-widest border-b border-slate-800">
                <tr>
                  <th className="p-4">CE Change</th>
                  <th className="p-4">CE OI</th>
                  <th className="p-4 text-center bg-slate-800 text-slate-200">Strike</th>
                  <th className="p-4 text-left">PE OI</th>
                  <th className="p-4 text-left">PE Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {displayData.map(row => (
                  <tr key={row.strike} className={`transition-colors hover:bg-slate-800/30 ${row.strike === atmStrike ? 'bg-blue-400/10' : ''}`}>
                    <td className={`p-4 font-mono ${getHighlightClass(row.ce.chg)}`}>{formatNumber(row.ce.chg)}</td>
                    <td className="p-4 text-slate-400 font-mono">{formatNumber(row.ce.oi)}</td>
                    <td className="p-4 text-center font-black bg-slate-950/50 text-slate-300 border-x border-slate-800/30">{row.strike}</td>
                    <td className="p-4 text-left text-slate-400 font-mono">{formatNumber(row.pe.oi)}</td>
                    <td className={`p-4 text-left font-mono ${getHighlightClass(row.pe.chg)}`}>{formatNumber(row.pe.chg)}</td>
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