'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';

interface Wallet { balance: number; currency: string; }
interface CoinPrice {
  id: string; symbol: string; name: string; image: string;
  current_price: number; price_change_percentage_24h: number;
  market_cap: number; total_volume: number;
}
interface Holding { coin_id: string; symbol: string; amount: number; }
interface Transaction {
  id: string; amount: number; description: string; created_at: string;
  status: string; tx_type: string; coin_id?: string; coin_symbol?: string;
  coin_amount?: number; coin_price_at_tx?: number;
  sender_username: string; receiver_username: string;
}
interface ChartPoint { date: number; price: number; }

const USD_TO_RON = 4.7;
const TABS = ['Portofoliu', 'Piață', 'Cumpără/Vinde', 'Trimite', 'Istoric'] as const;
type Tab = typeof TABS[number];

function MiniChart({ data }: { data: ChartPoint[] }) {
  if (!data.length) return null;
  const prices = data.map(d => d.price);
  const min = Math.min(...prices), max = Math.max(...prices);
  const range = max - min || 1;
  const w = 120, h = 40;
  const pts = data.map((d, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((d.price - min) / range) * h;
    return `${x},${y}`;
  }).join(' ');
  const isUp = prices[prices.length - 1] >= prices[0];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <polyline points={pts} fill="none" stroke={isUp ? '#22c55e' : '#ef4444'} strokeWidth="1.5" strokeLinejoin="round"/>
    </svg>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [prices, setPrices] = useState<CoinPrice[]>([]);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [charts, setCharts] = useState<Record<string, ChartPoint[]>>({});
  const [tab, setTab] = useState<Tab>('Portofoliu');
  const [selectedCoin, setSelectedCoin] = useState<CoinPrice | null>(null);
  const [tradeMode, setTradeMode] = useState<'buy' | 'sell'>('buy');
  const [tradeAmount, setTradeAmount] = useState('');
  const [tradeLoading, setTradeLoading] = useState(false);
  const [tradeMsg, setTradeMsg] = useState<{type:'ok'|'err', text:string}|null>(null);
  const [sendForm, setSendForm] = useState({ receiver_username:'', coin_id:'', coin_symbol:'', coin_amount:'', description:'' });
  const [sendMsg, setSendMsg] = useState<{type:'ok'|'err', text:string}|null>(null);
  const [sendLoading, setSendLoading] = useState(false);
  const [pricesLoading, setPricesLoading] = useState(true);
  const intervalRef = useRef<any>(null);

  const fetchCore = useCallback(async () => {
    try {
      const [w, h, t] = await Promise.all([
        api.get('/wallet'),
        api.get('/crypto/holdings'),
        api.get('/transactions/history'),
      ]);
      setWallet(w.data);
      setHoldings(h.data);
      setTransactions(t.data);
    } catch { router.push('/login'); }
  }, [router]);

  const fetchPrices = useCallback(async () => {
    try {
      const { data } = await api.get('/crypto/prices');
      setPrices(data);
      setPricesLoading(false);
    } catch { setPricesLoading(false); }
  }, []);

  const fetchChart = useCallback(async (coinId: string) => {
    if (charts[coinId]) return;
    try {
      const { data } = await api.get(`/crypto/chart/${coinId}`);
      setCharts(prev => ({ ...prev, [coinId]: data }));
    } catch {}
  }, [charts]);

  useEffect(() => {
    const token = localStorage.getItem('token');
    const u = localStorage.getItem('user');
    if (!token) { router.push('/login'); return; }
    if (u) setUser(JSON.parse(u));
    fetchCore();
    fetchPrices();
    intervalRef.current = setInterval(fetchPrices, 30000);
    return () => clearInterval(intervalRef.current);
  }, [fetchCore, fetchPrices]);

  useEffect(() => {
    if (tab === 'Piață') prices.forEach(c => fetchChart(c.id));
  }, [tab, prices, fetchChart]);

  const totalCryptoRon = holdings.reduce((sum, h) => {
    const coin = prices.find(p => p.id === h.coin_id);
    return sum + (coin ? h.amount * coin.current_price * USD_TO_RON : 0);
  }, 0);

  const handleTrade = async () => {
    if (!selectedCoin || !tradeAmount) return;
    setTradeLoading(true); setTradeMsg(null);
    try {
      if (tradeMode === 'buy') {
        await api.post('/crypto/buy', {
          coin_id: selectedCoin.id,
          coin_symbol: selectedCoin.symbol,
          coin_name: selectedCoin.name,
          amount_ron: parseFloat(tradeAmount),
          price_usd: selectedCoin.current_price,
          usd_to_ron: USD_TO_RON,
        });
        setTradeMsg({ type:'ok', text:`✅ Ai cumpărat ${selectedCoin.symbol.toUpperCase()} cu ${tradeAmount} RON!` });
      } else {
        await api.post('/crypto/sell', {
          coin_id: selectedCoin.id,
          coin_symbol: selectedCoin.symbol,
          coin_amount: parseFloat(tradeAmount),
          price_usd: selectedCoin.current_price,
          usd_to_ron: USD_TO_RON,
        });
        setTradeMsg({ type:'ok', text:`✅ Ai vândut ${tradeAmount} ${selectedCoin.symbol.toUpperCase()}!` });
      }
      setTradeAmount('');
      fetchCore();
    } catch (err: any) {
      setTradeMsg({ type:'err', text: err.response?.data?.detail || 'Eroare' });
    } finally { setTradeLoading(false); }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendLoading(true); setSendMsg(null);
    try {
      const coin = prices.find(p => p.id === sendForm.coin_id);
      await api.post('/crypto/send', {
        ...sendForm,
        coin_amount: parseFloat(sendForm.coin_amount),
        price_usd: coin?.current_price || 0,
        usd_to_ron: USD_TO_RON,
      });
      setSendMsg({ type:'ok', text:`✅ Transfer crypto efectuat cu succes!` });
      setSendForm({ receiver_username:'', coin_id:'', coin_symbol:'', coin_amount:'', description:'' });
      fetchCore();
    } catch (err: any) {
      setSendMsg({ type:'err', text: err.response?.data?.detail || 'Eroare' });
    } finally { setSendLoading(false); }
  };

  const logout = () => { localStorage.clear(); router.push('/login'); };

  const fmtRon = (n: number) => n.toLocaleString('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtUsd = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const inputCls = "w-full bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-purple-500 text-sm";
  const cardCls = "bg-gray-900 rounded-2xl border border-gray-800 p-5";

  return (
    <div className="min-h-screen bg-gray-950 text-white">

      {/* ── Header ── */}
      <header className="bg-gray-900 border-b border-gray-800 px-6 py-3 flex justify-between items-center sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-gradient-to-br from-purple-500 to-blue-600 rounded-xl flex items-center justify-center font-black text-sm">M</div>
          <div>
            <span className="font-bold text-base">MetaMax</span>
            <span className="text-xs text-gray-500 ml-2">Crypto Portfolio</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right hidden sm:block">
            <p className="text-xs text-gray-500">Portofoliu total</p>
            <p className="text-sm font-bold text-purple-400">{fmtRon((wallet?.balance || 0) + totalCryptoRon)} RON</p>
          </div>
          <button onClick={logout} className="text-xs px-3 py-1.5 rounded-lg border border-gray-700 hover:border-gray-500 text-gray-300 hover:text-white transition">Ieșire</button>
        </div>
      </header>

      {/* ── Nav ── */}
      <nav className="bg-gray-900 border-b border-gray-800 px-4 overflow-x-auto">
        <div className="flex min-w-max">
          {TABS.map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-5 py-3 text-sm font-medium border-b-2 transition whitespace-nowrap ${tab === t ? 'border-purple-500 text-purple-400' : 'border-transparent text-gray-400 hover:text-gray-200'}`}>
              {t}
            </button>
          ))}
        </div>
      </nav>

      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">

        {/* ════ PORTOFOLIU ════ */}
        {tab === 'Portofoliu' && (
          <>
            {/* Balance cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-1 bg-gradient-to-br from-purple-900 via-purple-800 to-blue-900 rounded-2xl p-5 border border-purple-700/30">
                <p className="text-purple-200 text-xs mb-1">Sold RON disponibil</p>
                <p className="text-3xl font-black">{fmtRon(wallet?.balance || 0)}</p>
                <p className="text-purple-300 text-xs mt-1">RON</p>
              </div>
              <div className="bg-gradient-to-br from-blue-900 via-blue-800 to-cyan-900 rounded-2xl p-5 border border-blue-700/30">
                <p className="text-blue-200 text-xs mb-1">Valoare Crypto</p>
                <p className="text-3xl font-black">{fmtRon(totalCryptoRon)}</p>
                <p className="text-blue-300 text-xs mt-1">RON echivalent</p>
              </div>
              <div className="bg-gradient-to-br from-emerald-900 via-emerald-800 to-teal-900 rounded-2xl p-5 border border-emerald-700/30">
                <p className="text-emerald-200 text-xs mb-1">Total portofoliu</p>
                <p className="text-3xl font-black">{fmtRon((wallet?.balance || 0) + totalCryptoRon)}</p>
                <p className="text-emerald-300 text-xs mt-1">RON</p>
              </div>
            </div>

            {/* Crypto holdings */}
            <div className={cardCls}>
              <h3 className="font-bold mb-4 text-sm text-gray-300 uppercase tracking-wider">Crypto deținut</h3>
              {holdings.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-gray-500 text-sm">Nu deții nicio criptomonedă</p>
                  <button onClick={() => setTab('Cumpără/Vinde')} className="mt-3 text-purple-400 text-sm hover:text-purple-300">
                    Cumpără acum →
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {holdings.map(h => {
                    const coin = prices.find(p => p.id === h.coin_id);
                    const valRon = coin ? h.amount * coin.current_price * USD_TO_RON : 0;
                    const change = coin?.price_change_percentage_24h || 0;
                    return (
                      <div key={h.coin_id} className="flex items-center justify-between bg-gray-800/50 rounded-xl p-3 hover:bg-gray-800 transition cursor-pointer"
                        onClick={() => { setSelectedCoin(coin || null); setTab('Cumpără/Vinde'); }}>
                        <div className="flex items-center gap-3">
                          {coin && <img src={coin.image} alt={coin.name} className="w-8 h-8 rounded-full" />}
                          <div>
                            <p className="font-semibold text-sm">{h.symbol}</p>
                            <p className="text-xs text-gray-400">{h.amount.toFixed(8)}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold text-sm">{fmtRon(valRon)} RON</p>
                          <p className={`text-xs ${change >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                            {change >= 0 ? '▲' : '▼'} {Math.abs(change).toFixed(2)}%
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Recent transactions */}
            <div className={cardCls}>
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold text-sm text-gray-300 uppercase tracking-wider">Tranzacții recente</h3>
                <button onClick={() => setTab('Istoric')} className="text-purple-400 text-xs hover:text-purple-300">Vezi tot</button>
              </div>
              {transactions.slice(0, 4).map(tx => {
                const isSent = tx.sender_username === user?.username;
                const isCrypto = tx.tx_type !== 'fiat';
                return (
                  <div key={tx.id} className="flex justify-between items-center py-3 border-b border-gray-800/50 last:border-0">
                    <div className="flex items-center gap-3">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold
                        ${tx.tx_type==='buy' ? 'bg-blue-900/50 text-blue-400' :
                          tx.tx_type==='sell' ? 'bg-orange-900/50 text-orange-400' :
                          isSent ? 'bg-red-900/50 text-red-400' : 'bg-green-900/50 text-green-400'}`}>
                        {tx.tx_type==='buy' ? '↓' : tx.tx_type==='sell' ? '↑' : isSent ? '→' : '←'}
                      </div>
                      <div>
                        <p className="text-sm font-medium">{tx.description || (isSent ? `→ @${tx.receiver_username}` : `← @${tx.sender_username}`)}</p>
                        <p className="text-xs text-gray-500">{new Date(tx.created_at).toLocaleDateString('ro-RO')}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      {isCrypto && tx.coin_symbol && (
                        <p className="text-xs text-gray-400">{tx.coin_amount?.toFixed(6)} {tx.coin_symbol}</p>
                      )}
                      <p className={`text-sm font-bold ${tx.tx_type==='buy' ? 'text-red-400' : tx.tx_type==='sell' ? 'text-green-400' : isSent ? 'text-red-400' : 'text-green-400'}`}>
                        {tx.tx_type==='buy' ? '-' : tx.tx_type==='sell' ? '+' : isSent ? '-' : '+'}{fmtRon(tx.amount)} RON
                      </p>
                    </div>
                  </div>
                );
              })}
              {transactions.length === 0 && <p className="text-center text-gray-500 py-6 text-sm">Nicio tranzacție</p>}
            </div>
          </>
        )}

        {/* ════ PIAȚĂ ════ */}
        {tab === 'Piață' && (
          <div className={cardCls}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold text-sm text-gray-300 uppercase tracking-wider">Piață Crypto Live</h3>
              <span className="text-xs text-gray-500 bg-gray-800 px-2 py-1 rounded-lg">
                1 USD = {USD_TO_RON} RON · refresh 30s
              </span>
            </div>
            {pricesLoading ? (
              <div className="space-y-3">
                {[...Array(6)].map((_, i) => (
                  <div key={i} className="h-16 bg-gray-800 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {prices.map(coin => {
                  const change = coin.price_change_percentage_24h;
                  const isUp = change >= 0;
                  return (
                    <div key={coin.id}
                      className="flex items-center justify-between bg-gray-800/50 hover:bg-gray-800 rounded-xl p-3 cursor-pointer transition group"
                      onClick={() => { setSelectedCoin(coin); setTab('Cumpără/Vinde'); }}>
                      <div className="flex items-center gap-3 min-w-0">
                        <img src={coin.image} alt={coin.name} className="w-9 h-9 rounded-full flex-shrink-0" />
                        <div className="min-w-0">
                          <p className="font-semibold text-sm">{coin.name}</p>
                          <p className="text-xs text-gray-400 uppercase">{coin.symbol}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="hidden sm:block">
                          <MiniChart data={charts[coin.id] || []} />
                        </div>
                        <div className="text-right min-w-[100px]">
                          <p className="font-bold text-sm">${fmtUsd(coin.current_price)}</p>
                          <p className="text-xs">{fmtRon(coin.current_price * USD_TO_RON)} RON</p>
                        </div>
                        <div className={`text-right min-w-[60px] ${isUp ? 'text-green-400' : 'text-red-400'}`}>
                          <p className="text-sm font-semibold">{isUp ? '▲' : '▼'} {Math.abs(change).toFixed(2)}%</p>
                          <p className="text-xs opacity-60">24h</p>
                        </div>
                        <div className="hidden sm:block">
                          <button className="text-xs bg-purple-600 hover:bg-purple-700 px-3 py-1.5 rounded-lg transition opacity-0 group-hover:opacity-100">
                            Trade
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ════ CUMPĂRĂ / VINDE ════ */}
        {tab === 'Cumpără/Vinde' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* Selectare coin */}
            <div className={cardCls}>
              <h3 className="font-bold text-sm text-gray-300 uppercase tracking-wider mb-4">Selectează moneda</h3>
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {prices.map(coin => {
                  const holding = holdings.find(h => h.coin_id === coin.id);
                  const isSelected = selectedCoin?.id === coin.id;
                  return (
                    <div key={coin.id}
                      onClick={() => { setSelectedCoin(coin); setTradeAmount(''); setTradeMsg(null); }}
                      className={`flex items-center justify-between p-3 rounded-xl cursor-pointer transition border
                        ${isSelected ? 'bg-purple-900/40 border-purple-600' : 'bg-gray-800/50 border-transparent hover:bg-gray-800'}`}>
                      <div className="flex items-center gap-3">
                        <img src={coin.image} alt={coin.name} className="w-8 h-8 rounded-full" />
                        <div>
                          <p className="font-semibold text-sm">{coin.symbol.toUpperCase()}</p>
                          <p className="text-xs text-gray-400">${fmtUsd(coin.current_price)}</p>
                        </div>
                      </div>
                      {holding && (
                        <p className="text-xs text-purple-300">{holding.amount.toFixed(5)}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Trade panel */}
            <div className={cardCls}>
              {selectedCoin ? (
                <>
                  <div className="flex items-center gap-3 mb-5">
                    <img src={selectedCoin.image} alt={selectedCoin.name} className="w-10 h-10 rounded-full" />
                    <div>
                      <h3 className="font-bold">{selectedCoin.name}</h3>
                      <p className="text-xs text-gray-400">${fmtUsd(selectedCoin.current_price)} · {fmtRon(selectedCoin.current_price * USD_TO_RON)} RON</p>
                    </div>
                    <div className={`ml-auto text-sm font-bold ${selectedCoin.price_change_percentage_24h >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                      {selectedCoin.price_change_percentage_24h >= 0 ? '▲' : '▼'} {Math.abs(selectedCoin.price_change_percentage_24h).toFixed(2)}%
                    </div>
                  </div>

                  {/* Buy/Sell toggle */}
                  <div className="flex bg-gray-800 rounded-xl p-1 mb-4">
                    <button onClick={() => { setTradeMode('buy'); setTradeAmount(''); setTradeMsg(null); }}
                      className={`flex-1 py-2 rounded-lg text-sm font-semibold transition ${tradeMode==='buy' ? 'bg-green-600 text-white' : 'text-gray-400 hover:text-white'}`}>
                      Cumpără
                    </button>
                    <button onClick={() => { setTradeMode('sell'); setTradeAmount(''); setTradeMsg(null); }}
                      className={`flex-1 py-2 rounded-lg text-sm font-semibold transition ${tradeMode==='sell' ? 'bg-red-600 text-white' : 'text-gray-400 hover:text-white'}`}>
                      Vinde
                    </button>
                  </div>

                  {tradeMode === 'buy' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Sumă RON de investit</label>
                        <input type="number" step="1" min="1" value={tradeAmount}
                          onChange={e => setTradeAmount(e.target.value)} className={inputCls} placeholder="ex: 500" />
                      </div>
                      {tradeAmount && parseFloat(tradeAmount) > 0 && (
                        <div className="bg-gray-800 rounded-xl p-3 text-xs space-y-1">
                          <div className="flex justify-between">
                            <span className="text-gray-400">Vei primi aproximativ</span>
                            <span className="text-white font-semibold">
                              {(parseFloat(tradeAmount) / (selectedCoin.current_price * USD_TO_RON)).toFixed(8)} {selectedCoin.symbol.toUpperCase()}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-400">Preț per unitate</span>
                            <span className="text-white">{fmtRon(selectedCoin.current_price * USD_TO_RON)} RON</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-400">Sold RON după</span>
                            <span className={`font-semibold ${(wallet?.balance || 0) - parseFloat(tradeAmount) < 0 ? 'text-red-400' : 'text-green-400'}`}>
                              {fmtRon((wallet?.balance || 0) - parseFloat(tradeAmount))} RON
                            </span>
                          </div>
                        </div>
                      )}
                      <div className="text-xs text-gray-500 flex justify-between">
                        <span>Sold disponibil</span>
                        <span className="text-white">{fmtRon(wallet?.balance || 0)} RON</span>
                      </div>
                      <div className="flex gap-2">
                        {[100, 250, 500].map(v => (
                          <button key={v} onClick={() => setTradeAmount(String(v))}
                            className="flex-1 bg-gray-800 hover:bg-gray-700 text-xs py-1.5 rounded-lg transition">
                            {v} RON
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Cantitate {selectedCoin.symbol.toUpperCase()} de vândut</label>
                        <input type="number" step="any" min="0" value={tradeAmount}
                          onChange={e => setTradeAmount(e.target.value)} className={inputCls} placeholder="ex: 0.001" />
                      </div>
                      {tradeAmount && parseFloat(tradeAmount) > 0 && (
                        <div className="bg-gray-800 rounded-xl p-3 text-xs space-y-1">
                          <div className="flex justify-between">
                            <span className="text-gray-400">Vei primi aproximativ</span>
                            <span className="text-green-400 font-semibold">
                              {fmtRon(parseFloat(tradeAmount) * selectedCoin.current_price * USD_TO_RON)} RON
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-400">Preț per unitate</span>
                            <span className="text-white">{fmtRon(selectedCoin.current_price * USD_TO_RON)} RON</span>
                          </div>
                        </div>
                      )}
                      <div className="text-xs text-gray-500 flex justify-between">
                        <span>Deții</span>
                        <span className="text-white">
                          {holdings.find(h => h.coin_id === selectedCoin.id)?.amount.toFixed(8) || '0'} {selectedCoin.symbol.toUpperCase()}
                        </span>
                      </div>
                      {(() => {
                        const h = holdings.find(x => x.coin_id === selectedCoin.id);
                        if (!h) return null;
                        return (
                          <div className="flex gap-2">
                            {[25, 50, 100].map(pct => (
                              <button key={pct} onClick={() => setTradeAmount(String(((h.amount * pct) / 100).toFixed(8)))}
                                className="flex-1 bg-gray-800 hover:bg-gray-700 text-xs py-1.5 rounded-lg transition">
                                {pct}%
                              </button>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {tradeMsg && (
                    <div className={`mt-3 px-4 py-3 rounded-xl text-sm ${tradeMsg.type==='ok' ? 'bg-green-900/40 border border-green-700 text-green-300' : 'bg-red-900/40 border border-red-700 text-red-300'}`}>
                      {tradeMsg.text}
                    </div>
                  )}

                  <button onClick={handleTrade} disabled={tradeLoading || !tradeAmount}
                    className={`w-full mt-4 font-semibold py-3 rounded-xl transition disabled:opacity-40 text-sm
                      ${tradeMode==='buy' ? 'bg-green-600 hover:bg-green-700' : 'bg-red-600 hover:bg-red-700'}`}>
                    {tradeLoading ? 'Se procesează...' : tradeMode==='buy' ? `Cumpără ${selectedCoin.symbol.toUpperCase()}` : `Vinde ${selectedCoin.symbol.toUpperCase()}`}
                  </button>
                </>
              ) : (
                <div className="h-full flex items-center justify-center py-16">
                  <div className="text-center">
                    <p className="text-4xl mb-3">📈</p>
                    <p className="text-gray-400 text-sm">Selectează o monedă din stânga</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ════ TRIMITE CRYPTO ════ */}
        {tab === 'Trimite' && (
          <div className="max-w-lg mx-auto">
            <div className={cardCls}>
              <h2 className="font-bold text-lg mb-6">Transfer Crypto P2P</h2>
              {sendMsg && (
                <div className={`mb-4 px-4 py-3 rounded-xl text-sm ${sendMsg.type==='ok' ? 'bg-green-900/40 border border-green-700 text-green-300' : 'bg-red-900/40 border border-red-700 text-red-300'}`}>
                  {sendMsg.text}
                </div>
              )}
              <form onSubmit={handleSend} className="space-y-4">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Username destinatar</label>
                  <input value={sendForm.receiver_username}
                    onChange={e => setSendForm({...sendForm, receiver_username: e.target.value})}
                    className={inputCls} placeholder="username" required />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Monedă crypto</label>
                  <select value={sendForm.coin_id}
                    onChange={e => {
                      const coin = prices.find(p => p.id === e.target.value);
                      setSendForm({...sendForm, coin_id: e.target.value, coin_symbol: coin?.symbol || ''});
                    }}
                    className={inputCls} required>
                    <option value="">Selectează moneda</option>
                    {holdings.filter(h => h.amount > 0).map(h => {
                      const coin = prices.find(p => p.id === h.coin_id);
                      return (
                        <option key={h.coin_id} value={h.coin_id}>
                          {h.symbol} — deții {h.amount.toFixed(6)} {coin ? `(≈ ${fmtRon(h.amount * (coin.current_price || 0) * USD_TO_RON)} RON)` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Cantitate de trimis</label>
                  <input type="number" step="any" min="0" value={sendForm.coin_amount}
                    onChange={e => setSendForm({...sendForm, coin_amount: e.target.value})}
                    className={inputCls} placeholder="0.00001" required />
                  {sendForm.coin_id && sendForm.coin_amount && (
                    <p className="text-xs text-gray-500 mt-1">
                      ≈ {fmtRon(parseFloat(sendForm.coin_amount || '0') * (prices.find(p=>p.id===sendForm.coin_id)?.current_price||0) * USD_TO_RON)} RON
                    </p>
                  )}
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Descriere (opțional)</label>
                  <input value={sendForm.description}
                    onChange={e => setSendForm({...sendForm, description: e.target.value})}
                    className={inputCls} placeholder="ex: Ramburs, Cadou..." />
                </div>
                <button type="submit" disabled={sendLoading || holdings.length === 0}
                  className="w-full bg-purple-600 hover:bg-purple-700 font-semibold py-3 rounded-xl transition disabled:opacity-40 text-sm">
                  {sendLoading ? 'Se trimite...' : 'Trimite Crypto'}
                </button>
                {holdings.length === 0 && (
                  <p className="text-center text-gray-500 text-xs">Nu deții nicio criptomonedă de trimis</p>
                )}
              </form>
            </div>
          </div>
        )}

        {/* ════ ISTORIC ════ */}
        {tab === 'Istoric' && (
          <div className={cardCls}>
            <h3 className="font-bold text-sm text-gray-300 uppercase tracking-wider mb-4">
              Toate tranzacțiile ({transactions.length})
            </h3>
            {transactions.length === 0 && (
              <p className="text-center text-gray-500 py-12 text-sm">Nicio tranzacție</p>
            )}
            <div className="space-y-2">
              {transactions.map(tx => {
                const isSent = tx.sender_username === user?.username;
                const typeColors: Record<string, string> = {
                  buy: 'bg-blue-900/50 text-blue-400',
                  sell: 'bg-orange-900/50 text-orange-400',
                  crypto_send: isSent ? 'bg-red-900/50 text-red-400' : 'bg-green-900/50 text-green-400',
                  fiat: isSent ? 'bg-red-900/50 text-red-400' : 'bg-green-900/50 text-green-400',
                };
                const typeLabel: Record<string, string> = {
                  buy: '↓ Cumpărare', sell: '↑ Vânzare',
                  crypto_send: isSent ? '→ Trimis' : '← Primit',
                  fiat: isSent ? '→ Trimis' : '← Primit',
                };
                return (
                  <div key={tx.id} className="flex items-center justify-between bg-gray-800/40 hover:bg-gray-800/70 rounded-xl p-3 transition">
                    <div className="flex items-center gap-3">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold flex-shrink-0 ${typeColors[tx.tx_type] || typeColors.fiat}`}>
                        {typeLabel[tx.tx_type]?.split(' ')[0]}
                      </div>
                      <div>
                        <p className="text-sm font-medium">{tx.description || typeLabel[tx.tx_type]}</p>
                        {tx.coin_symbol && (
                          <p className="text-xs text-gray-400">{tx.coin_amount?.toFixed(8)} {tx.coin_symbol} @ ${fmtUsd(tx.coin_price_at_tx || 0)}</p>
                        )}
                        <p className="text-xs text-gray-500">{new Date(tx.created_at).toLocaleString('ro-RO')}</p>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className={`text-sm font-bold ${tx.tx_type==='buy' || (tx.tx_type==='fiat' && isSent) || (tx.tx_type==='crypto_send' && isSent) ? 'text-red-400' : 'text-green-400'}`}>
                        {(tx.tx_type==='buy' || (isSent && tx.tx_type!=='sell')) ? '-' : '+'}{fmtRon(tx.amount)} RON
                      </p>
                      <span className="text-xs bg-gray-700 text-gray-300 px-2 py-0.5 rounded capitalize">{tx.tx_type}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      </main>
    </div>
  );
}