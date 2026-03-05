import React, { useState, useEffect, useMemo } from 'react';
import { Clock, Activity, TrendingUp, TrendingDown, RefreshCw, AlertCircle, BarChart2, List, Crosshair, ChevronDown } from 'lucide-react';

const INDICES = {
  'NIFTY': { defaultSpot: 25500, lotSize: 50, step: 50 },
  'BANKNIFTY': { defaultSpot: 54000, lotSize: 15, step: 100 },
  'FINNIFTY': { defaultSpot: 24000, lotSize: 40, step: 50 }
};

// Helper to format dates nicely in the dropdown
const formatExpiryLabel = (dateStr) => {
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase().replace(/ /g, '-');
  } catch {
    return dateStr;
  }
};

// --- Mock Data Generator for Canvas Fallback ---
const generateMockOptionChain = (spotPrice, step = 50) => {
  const strikes = [];
  const baseStrike = Math.round(spotPrice / step) * step;
  
  // WIDENED to +/- 40 strikes so the mock data mimics a true full option chain for an accurate overall PCR
  for (let i = -40; i <= 40; i++) {
    const strike = baseStrike + (i * step);
    const ceOiHistory = [];
    const peOiHistory = [];
    
    const distance = Math.abs(strike - baseStrike) / step;
    const curveFactor = Math.max(0.01, 1 - (distance * 0.05));
    
    let currentCeOi = Math.floor((Math.random() * 5000000 + 1000000) * curveFactor);
    let currentPeOi = Math.floor((Math.random() * 5000000 + 1000000) * curveFactor);
    
    // Bias: more calls above spot, more puts below spot
    if (strike > baseStrike) currentCeOi *= 1.8;
    if (strike < baseStrike) currentPeOi *= 1.8;

    ceOiHistory.push(currentCeOi);
    peOiHistory.push(currentPeOi);
    
    for (let j = 1; j <= 12; j++) {
      currentCeOi = Math.max(0, currentCeOi - currentCeOi * (Math.random() * 0.1 - 0.05));
      currentPeOi = Math.max(0, currentPeOi - currentPeOi * (Math.random() * 0.1 - 0.05));
      ceOiHistory.push(Math.round(currentCeOi));
      peOiHistory.push(Math.round(currentPeOi));
    }

    strikes.push({
      strike,
      ce: { ltp: (Math.random() * 500).toFixed(2), oiHistory: ceOiHistory, startOfDayOi: ceOiHistory[ceOiHistory.length - 1] },
      pe: { ltp: (Math.random() * 500).toFixed(2), oiHistory: peOiHistory, startOfDayOi: peOiHistory[peOiHistory.length - 1] }
    });
  }
  return strikes;
};

export default function App() {
  const [symbols, setSymbols] = useState(['NIFTY']);
  const [expiriesMap, setExpiriesMap] = useState({ 'NIFTY': ['Demo-Expiry-1'] });
  
  const [selectedSymbol, setSelectedSymbol] = useState('NIFTY');
  const [selectedExpiry, setSelectedExpiry] = useState('');
  
  const [intervalMins, setIntervalMins] = useState(0); // Default to 0 (Full Day)
  const [chainData, setChainData] = useState([]);
  const [dynamicSpotPrice, setDynamicSpotPrice] = useState(INDICES['NIFTY'].defaultSpot);
  
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [isLive, setIsLive] = useState(true);
  const [viewMode, setViewMode] = useState('chart'); 
  const [connectionStatus, setConnectionStatus] = useState('Connecting...');
  const [isDemoMode, setIsDemoMode] = useState(false);

  // 1. Fetch Metadata
  useEffect(() => {
    const fetchMetadata = async () => {
      try {
        const res = await fetch('http://localhost:3001/api/metadata');
        if (!res.ok) throw new Error("Backend not ready");
        const data = await res.json();
        
        setSymbols(data.symbols);
        setExpiriesMap(data.expiries);
        
        if (data.symbols.length > 0) {
          const defaultSym = data.symbols[0];
          setSelectedSymbol(defaultSym);
          if (data.expiries[defaultSym] && data.expiries[defaultSym].length > 0) {
            setSelectedExpiry(data.expiries[defaultSym][0]);
          }
        }
      } catch (err) {
        console.warn("Could not fetch metadata, using Demo defaults.");
        setSymbols(['NIFTY', 'BANKNIFTY']);
        setExpiriesMap({
          'NIFTY': ['2026-03-27', '2026-04-03'],
          'BANKNIFTY': ['2026-03-26', '2026-04-02']
        });
        setSelectedExpiry('2026-03-27');
      }
    };
    fetchMetadata();
  }, []);

  // 2. Request new subscription
  useEffect(() => {
    if (!selectedSymbol || !selectedExpiry) return;

    let mockIntervalId;
    setConnectionStatus('Fetching Option Chain...');

    const subscribeToNewChain = async () => {
      try {
        const res = await fetch('http://localhost:3001/api/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol: selectedSymbol, expiry: selectedExpiry })
        });
        
        if (!res.ok) throw new Error("Subscription failed");
        
        const data = await res.json();
        setDynamicSpotPrice(data.spotPrice);
        setChainData(data.chain);
        setConnectionStatus('Connected to Local Backend');
        setIsDemoMode(false);
      } catch (err) {
        console.warn("Subscription API unreachable, using Demo Mode.");
        setIsDemoMode(true);
        setConnectionStatus('Demo Mode (Simulated Data)');
        
        const mockSpot = INDICES[selectedSymbol]?.defaultSpot || 25000;
        const step = INDICES[selectedSymbol]?.step || 50;
        setDynamicSpotPrice(mockSpot);
        setChainData(generateMockOptionChain(mockSpot, step));
        
        mockIntervalId = setInterval(() => {
          if (isLive) {
            setChainData(prev => prev.map(row => {
              const ceLtpChange = (Math.random() * 4 - 2);
              const peLtpChange = (Math.random() * 4 - 2);
              const newCeOi = row.ce.oiHistory[0] + Math.floor(Math.random() * 50000 - 20000);
              const newPeOi = row.pe.oiHistory[0] + Math.floor(Math.random() * 50000 - 20000);

              return {
                ...row,
                ce: { ...row.ce, ltp: Math.max(0.05, parseFloat(row.ce.ltp) + ceLtpChange).toFixed(2), oiHistory: [Math.max(0, newCeOi), ...row.ce.oiHistory.slice(1)] },
                pe: { ...row.pe, ltp: Math.max(0.05, parseFloat(row.pe.ltp) + peLtpChange).toFixed(2), oiHistory: [Math.max(0, newPeOi), ...row.pe.oiHistory.slice(1)] }
              };
            }));
            setLastUpdated(new Date());
          }
        }, 3000);
      }
    };

    subscribeToNewChain();

    return () => {
      if (mockIntervalId) clearInterval(mockIntervalId);
    };
  }, [selectedSymbol, selectedExpiry, isLive]);

  // 3. Listen for Live WebSockets
  useEffect(() => {
    if (isDemoMode) return;
    
    import('socket.io-client').then(({ io }) => {
        const socket = io('http://localhost:3001');
        socket.on('market_data', (payload) => {
          if (isLive && payload && payload.chain) {
            setDynamicSpotPrice(payload.spotPrice);
            setChainData(payload.chain);
            setLastUpdated(new Date());
          }
        });
        return () => socket.disconnect();
    }).catch(() => console.log("Socket client unavailable"));
  }, [isLive, isDemoMode]);

  // Derived ATM Strike based on Dynamic Spot Price
  const atmStrike = useMemo(() => {
    const step = INDICES[selectedSymbol]?.step || 50;
    return Math.round(dynamicSpotPrice / step) * step;
  }, [dynamicSpotPrice, selectedSymbol]);

  // Filtered Display Data (Strictly clamps the chart to +/- 10 Strikes)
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
        let historicCeOi = currentCeOi;
        
        // Full Day calculation vs Interval calculation
        if (intervalMins === 0) {
          historicCeOi = row.ce.startOfDayOi ?? row.ce.oiHistory[row.ce.oiHistory.length - 1] ?? currentCeOi;
        } else {
          historicCeOi = row.ce.oiHistory[historyIndex] !== undefined ? row.ce.oiHistory[historyIndex] : row.ce.oiHistory[row.ce.oiHistory.length - 1];
        }
        
        const currentPeOi = row.pe.oiHistory[0] || 0;
        let historicPeOi = currentPeOi;
        
        if (intervalMins === 0) {
          historicPeOi = row.pe.startOfDayOi ?? row.pe.oiHistory[row.pe.oiHistory.length - 1] ?? currentPeOi;
        } else {
          historicPeOi = row.pe.oiHistory[historyIndex] !== undefined ? row.pe.oiHistory[historyIndex] : row.pe.oiHistory[row.pe.oiHistory.length - 1];
        }

        return {
          strike: row.strike,
          ce: { ltp: row.ce.ltp, oi: currentCeOi, chg: currentCeOi - historicCeOi },
          pe: { ltp: row.pe.ltp, oi: currentPeOi, chg: currentPeOi - historicPeOi }
        };
      });
  }, [chainData, intervalMins, atmStrike, selectedSymbol]);

  // Derived Statistics - Calculates OVERALL PCR using the entire chainData array
  const stats = useMemo(() => {
    let totalCeOi = 0;
    let totalPeOi = 0;
    let maxPainStrike = 0;
    let minPainValue = Infinity;

    // Calculate PCR using the entirely available option chain for true accuracy
    chainData.forEach(row => {
      totalCeOi += row.ce.oiHistory[0] || 0;
      totalPeOi += row.pe.oiHistory[0] || 0;
    });

    // Calculate MaxPain using the entire option chain
    chainData.forEach(targetStrike => {
      let pain = 0;
      chainData.forEach(row => {
        if (row.strike < targetStrike.strike) pain += (row.ce.oiHistory[0] || 0) * (targetStrike.strike - row.strike);
        if (row.strike > targetStrike.strike) pain += (row.pe.oiHistory[0] || 0) * (row.strike - targetStrike.strike);
      });
      if (pain < minPainValue) {
        minPainValue = pain;
        maxPainStrike = targetStrike.strike;
      }
    });

    return {
      pcr: totalCeOi > 0 ? (totalPeOi / totalCeOi).toFixed(2) : 0,
      maxPain: maxPainStrike || atmStrike
    };
  }, [chainData, atmStrike]);

  const formatNumber = (num) => num ? num.toLocaleString('en-IN') : '0';
  const formatCompact = (num) => {
    if (Math.abs(num) >= 100000) return (num / 100000).toFixed(1) + 'L';
    if (Math.abs(num) >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toString();
  };

  const getHighlightClass = (val) => {
    if (val > 0) return 'text-emerald-400 font-medium';
    if (val < 0) return 'text-rose-400 font-medium';
    return 'text-slate-400';
  };

  const maxAbsOi = Math.max(1, ...displayData.map(d => Math.max(d.ce.oi, d.pe.oi)));
  const maxAbsChg = Math.max(1, ...displayData.map(d => Math.max(Math.abs(d.ce.chg), Math.abs(d.pe.chg))));

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 p-4 md:p-6 font-sans">
      <div className="max-w-[1400px] mx-auto space-y-6">
        
        {/* Header Section */}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center bg-slate-900 border border-slate-800 p-4 rounded-xl shadow-lg gap-4">
          <div>
            <h1 className="text-2xl font-bold bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent flex items-center gap-2">
              <Activity className="text-blue-400" />
              Live OI Analytics
            </h1>
            <p className="text-sm text-slate-400 mt-1 flex items-center gap-2">
              <Clock size={14} /> 
              Last Updated: {lastUpdated.toLocaleTimeString()} 
              <span className={`h-2 w-2 rounded-full ${isLive ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}></span>
              <span className={isDemoMode ? 'text-amber-400' : 'text-emerald-400'}>{connectionStatus}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            
            <div className="relative">
              <select 
                className="appearance-none bg-slate-800 border border-slate-700 text-slate-200 rounded-lg pl-4 pr-10 py-2 outline-none focus:border-blue-500 transition-colors font-medium cursor-pointer"
                value={selectedSymbol}
                onChange={(e) => {
                  setSelectedSymbol(e.target.value);
                  if (expiriesMap[e.target.value]) {
                    setSelectedExpiry(expiriesMap[e.target.value][0]);
                  }
                }}
              >
                {symbols.map(sym => <option key={sym} value={sym}>{sym}</option>)}
              </select>
              <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>

            <div className="relative">
              <select 
                className="appearance-none bg-slate-800 border border-slate-700 text-slate-200 rounded-lg pl-4 pr-10 py-2 outline-none focus:border-blue-500 transition-colors font-medium cursor-pointer"
                value={selectedExpiry}
                onChange={(e) => setSelectedExpiry(e.target.value)}
                disabled={!expiriesMap[selectedSymbol] || expiriesMap[selectedSymbol].length === 0}
              >
                {(expiriesMap[selectedSymbol] || []).map(exp => (
                  <option key={exp} value={exp}>{formatExpiryLabel(exp)}</option>
                ))}
              </select>
              <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>

            <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800">
              <button 
                onClick={() => setViewMode('chart')}
                className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all ${viewMode === 'chart' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'}`}
              >
                <BarChart2 size={16} /> Visual View
              </button>
              <button 
                onClick={() => setViewMode('table')}
                className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all ${viewMode === 'table' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'}`}
              >
                <List size={16} /> Table View
              </button>
            </div>

            <button 
              onClick={() => setIsLive(!isLive)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors ${isLive ? 'bg-slate-800 text-rose-400 hover:bg-slate-700' : 'bg-emerald-600/20 text-emerald-400 hover:bg-emerald-600/30'}`}
            >
              <RefreshCw size={16} className={isLive ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Global Controls & Stats Banner */}
        <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl shadow-lg flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <div className="bg-slate-800 px-3 py-1.5 rounded-md border border-slate-700 flex gap-2">
              <span className="text-slate-400">Spot ({selectedSymbol}):</span>
              <span className="font-bold text-amber-400">{formatNumber(dynamicSpotPrice)}</span>
            </div>
            <div className="bg-slate-800 px-3 py-1.5 rounded-md border border-slate-700 flex gap-2">
              <span className="text-slate-400">ATM Strike:</span>
              <span className="font-bold text-amber-400">{formatNumber(atmStrike)}</span>
            </div>
            <div className="bg-slate-800 px-3 py-1.5 rounded-md border border-slate-700 flex gap-2">
              <span className="text-slate-400">PCR (Overall):</span>
              <span className={`font-bold ${stats.pcr > 1 ? 'text-emerald-400' : 'text-rose-400'}`}>{stats.pcr}</span>
            </div>
            <div className="bg-slate-800 px-3 py-1.5 rounded-md border border-slate-700 flex gap-2">
              <span className="text-slate-400">MaxPain:</span>
              <span className="font-bold text-blue-400">{stats.maxPain}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 w-full md:w-auto flex-1 max-w-md">
            <span className="text-xs text-slate-400 whitespace-nowrap min-w-[75px]">
              OI Shift: <span className="text-amber-400 font-bold">{intervalMins === 0 ? 'Day Start' : `${intervalMins}m`}</span>
            </span>
            <input 
              type="range" min="0" max="60" step="5" value={intervalMins} 
              onChange={(e) => setIntervalMins(Number(e.target.value))}
              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
            />
          </div>
        </div>

        {chainData.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 p-12 rounded-xl shadow-lg flex flex-col items-center justify-center text-slate-400">
             <RefreshCw size={48} className="mb-4 text-amber-500 opacity-50 animate-spin" />
             <h2 className="text-xl font-bold text-slate-200 mb-2">{connectionStatus}</h2>
          </div>
        ) : (
          <>
            {/* VISUAL CHART VIEW */}
            {viewMode === 'chart' && (
              <div className="space-y-4">
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl shadow-lg overflow-x-auto relative">
                  <div className="min-w-[1000px]">
                    <h3 className="text-sm font-semibold text-slate-400 mb-6 flex justify-between items-end">
                      <span>Absolute Open Interest</span>
                      <div className="flex gap-4 text-xs">
                        <span className="flex items-center gap-1"><div className="w-3 h-3 bg-rose-500 rounded-sm"></div> Call OI (Resistance)</span>
                        <span className="flex items-center gap-1"><div className="w-3 h-3 bg-emerald-500 rounded-sm"></div> Put OI (Support)</span>
                      </div>
                    </h3>

                    <div className="h-64 flex items-end gap-1 relative border-b border-slate-700 pb-1">
                      <div className="absolute inset-0 flex flex-col justify-between pointer-events-none z-0">
                        {[1, 0.75, 0.5, 0.25].map(step => (
                          <div key={step} className="w-full border-t border-slate-800/50 flex items-start text-[10px] text-slate-500">
                            <span className="-mt-3 ml-1">{formatCompact(maxAbsOi * step)}</span>
                          </div>
                        ))}
                      </div>

                      {displayData.map((row) => {
                        const isAtm = row.strike === atmStrike;
                        return (
                          <div key={`abs-${row.strike}`} className="flex-1 flex flex-col items-center justify-end h-full relative z-10 group">
                            {isAtm && (
                              <div className="absolute -top-6 bottom-0 w-px border-l-2 border-dashed border-blue-500/50 z-20 flex flex-col items-center">
                                <span className="absolute -top-4 bg-slate-800 text-blue-400 text-[9px] px-2 py-0.5 rounded border border-blue-500/50 whitespace-nowrap font-medium shadow-md">
                                  ATM {row.strike}
                                </span>
                              </div>
                            )}
                            <div className="flex items-end justify-center w-full gap-[2px] h-full px-[1px]">
                              <div className="bg-rose-500 hover:bg-rose-400 transition-colors rounded-t-sm w-full max-w-[16px]" style={{ height: `${Math.max(1, (row.ce.oi / maxAbsOi) * 100)}%` }} title={`Strike: ${row.strike} | Call OI: ${formatNumber(row.ce.oi)}`}></div>
                              <div className="bg-emerald-500 hover:bg-emerald-400 transition-colors rounded-t-sm w-full max-w-[16px]" style={{ height: `${Math.max(1, (row.pe.oi / maxAbsOi) * 100)}%` }} title={`Strike: ${row.strike} | Put OI: ${formatNumber(row.pe.oi)}`}></div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex gap-1 py-2">
                      {displayData.map((row) => (
                        <div key={`label-${row.strike}`} className="flex-1 text-center">
                          <span className={`text-[10px] sm:text-xs block transform -rotate-45 sm:rotate-0 mt-2 sm:mt-0 ${row.strike === atmStrike ? 'text-blue-400 font-bold bg-blue-500/10 rounded px-1' : 'text-slate-400'}`}>
                            {row.strike}
                          </span>
                        </div>
                      ))}
                    </div>

                    <h3 className="text-sm font-semibold text-slate-400 mt-8 mb-2">Change in OI ({intervalMins === 0 ? 'Day Start' : `${intervalMins}m`})</h3>
                    <div className="h-48 flex items-center gap-1 relative mt-4">
                      <div className="absolute w-full h-px bg-slate-600 top-1/2 z-0"></div>
                      {displayData.map((row) => {
                        const ceHeight = (Math.abs(row.ce.chg) / maxAbsChg) * 50;
                        const peHeight = (Math.abs(row.pe.chg) / maxAbsChg) * 50;
                        return (
                          <div key={`chg-${row.strike}`} className="flex-1 h-full relative z-10 flex justify-center group px-[1px]">
                            <div className="absolute w-1/2 h-full max-w-[16px] right-1/2 border-r border-transparent pr-[1px]">
                              {row.ce.chg >= 0 ? (
                                <div className="absolute bottom-1/2 w-full bg-rose-500/90 rounded-t-sm" style={{ height: `${ceHeight}%` }} title={`Call Added: +${formatNumber(row.ce.chg)}`}></div>
                              ) : (
                                <div className="absolute top-1/2 w-full bg-rose-900/80 border border-rose-500/50 rounded-b-sm" style={{ height: `${ceHeight}%` }} title={`Call Unwound: ${formatNumber(row.ce.chg)}`}></div>
                              )}
                            </div>
                            <div className="absolute w-1/2 h-full max-w-[16px] left-1/2 border-l border-transparent pl-[1px]">
                              {row.pe.chg >= 0 ? (
                                <div className="absolute bottom-1/2 w-full bg-emerald-500/90 rounded-t-sm" style={{ height: `${peHeight}%` }} title={`Put Added: +${formatNumber(row.pe.chg)}`}></div>
                              ) : (
                                <div className="absolute top-1/2 w-full bg-emerald-900/80 border border-emerald-500/50 rounded-b-sm" style={{ height: `${peHeight}%` }} title={`Put Unwound: ${formatNumber(row.pe.chg)}`}></div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TABLE VIEW */}
            {viewMode === 'table' && (
              <div className="bg-slate-900 border border-slate-800 rounded-xl shadow-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-right border-collapse">
                    <thead>
                      <tr className="bg-slate-950/50">
                        <th colSpan={3} className="px-4 py-3 text-center border-b border-r border-slate-800 text-rose-400 font-semibold tracking-wider uppercase text-xs">Calls (Resistance)</th>
                        <th className="px-4 py-3 text-center border-b border-slate-800 text-slate-300 font-semibold tracking-wider uppercase text-xs">Underlying</th>
                        <th colSpan={3} className="px-4 py-3 text-center border-b border-l border-slate-800 text-emerald-400 font-semibold tracking-wider uppercase text-xs">Puts (Support)</th>
                      </tr>
                      <tr className="bg-slate-800/50 text-slate-400 text-xs uppercase tracking-wider">
                        <th className="px-4 py-3 font-medium border-b border-slate-800">Chg OI ({intervalMins === 0 ? 'Day Start' : `${intervalMins}m`})</th>
                        <th className="px-4 py-3 font-medium border-b border-slate-800">Total OI</th>
                        <th className="px-4 py-3 font-medium border-b border-r border-slate-800">LTP</th>
                        <th className="px-4 py-3 font-bold text-slate-200 border-b border-slate-800 text-center bg-slate-800">Strike</th>
                        <th className="px-4 py-3 font-medium border-b border-l border-slate-800">LTP</th>
                        <th className="px-4 py-3 font-medium border-b border-slate-800">Total OI</th>
                        <th className="px-4 py-3 font-medium border-b border-slate-800">Chg OI ({intervalMins === 0 ? 'Day Start' : `${intervalMins}m`})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {displayData.map((row) => {
                        const isAtm = row.strike === atmStrike;
                        return (
                          <tr key={row.strike} className={`hover:bg-slate-800/30 transition-colors ${isAtm ? 'bg-blue-900/10' : ''}`}>
                            <td className={`px-4 py-2 ${getHighlightClass(row.ce.chg)}`}>
                              <div className="flex items-center justify-end gap-1">
                                {row.ce.chg > 0 ? <TrendingUp size={14} className="opacity-70" /> : row.ce.chg < 0 ? <TrendingDown size={14} className="opacity-70"/> : null}
                                {formatNumber(row.ce.chg)}
                              </div>
                            </td>
                            <td className="px-4 py-2 text-slate-300">{formatNumber(row.ce.oi)}</td>
                            <td className="px-4 py-2 border-r border-slate-800 text-amber-400 font-mono">₹{row.ce.ltp}</td>
                            
                            <td className="px-4 py-2 font-bold text-center text-slate-100 bg-slate-900/50 relative">
                              {isAtm && (
                                <span className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center gap-1 text-[10px] text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20">
                                  <Crosshair size={10} /> ATM
                                </span>
                              )}
                              {formatNumber(row.strike)}
                            </td>
                            
                            <td className="px-4 py-2 border-l border-slate-800 text-amber-400 font-mono">₹{row.pe.ltp}</td>
                            <td className="px-4 py-2 text-slate-300">{formatNumber(row.pe.oi)}</td>
                            <td className={`px-4 py-2 ${getHighlightClass(row.pe.chg)}`}>
                              <div className="flex items-center justify-end gap-1">
                                {row.pe.chg > 0 ? <TrendingUp size={14} className="opacity-70" /> : row.pe.chg < 0 ? <TrendingDown size={14} className="opacity-70"/> : null}
                                {formatNumber(row.pe.chg)}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}