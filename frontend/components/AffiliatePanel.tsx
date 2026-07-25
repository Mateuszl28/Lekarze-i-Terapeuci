"use client";

import { useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const zl = (v: number) => (v ?? 0).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " zł";

interface HistoryItem {
  date: string;
  delta: number;
  deltaPln: number;
  balanceAfter: number;
  type: string;
  note: string | null;
}
interface AffiliateData {
  referralCode: string;
  referralLink: string;
  balanceGrosze: number;
  balancePln: number;
  referralPercent: number;
  minRedeemGrosze: number;
  minRedeemPln: number;
  referredCount: number;
  totalEarnedPln: number;
  history: HistoryItem[];
}

export default function AffiliatePanel() {
  const [data, setData] = useState<AffiliateData | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const [redeemZl, setRedeemZl] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await fetch(`${API_URL}/api/affiliate/me`, { credentials: "include" });
      const json = await res.json();
      if (json.success) setData(json.data);
    } catch {
      /* cicho - panel po prostu sie nie pokaze */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const copy = async (text: string, what: "link" | "code") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* przegladarka bez schowka - pomijamy */
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setNewCode(null);
    const kwotaZl = parseFloat(redeemZl.replace(",", "."));
    if (!Number.isFinite(kwotaZl) || kwotaZl <= 0) {
      setMessage({ type: "err", text: "Podaj kwotę do wymiany." });
      return;
    }
    const amountGrosze = Math.round(kwotaZl * 100);
    setRedeeming(true);
    try {
      const res = await fetch(`${API_URL}/api/affiliate/redeem`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ amountGrosze }),
      });
      const json = await res.json();
      if (json.success) {
        setNewCode(json.data.code);
        setMessage({ type: "ok", text: json.message });
        setRedeemZl("");
        load();
      } else {
        setMessage({ type: "err", text: json.message || "Nie udało się wymienić środków." });
      }
    } catch {
      setMessage({ type: "err", text: "Błąd sieci." });
    } finally {
      setRedeeming(false);
    }
  };

  if (loading || !data) return null;

  const zaMalo = data.balancePln < data.minRedeemPln;

  return (
    <div className="mb-8">
      <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-3">Program poleceń</h3>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        {/* Saldo */}
        <div className="p-6 bg-gradient-to-br from-[#064743] to-[#0b5f58] text-white">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-wider text-white/70">Twoje saldo</p>
              <p className="text-4xl font-bold leading-none mt-1">{zl(data.balancePln)}</p>
              <p className="text-sm text-white/80 mt-1">do wymiany na kod zniżkowy</p>
            </div>
            <div className="text-right text-sm text-white/80">
              <p><span className="font-semibold text-white">{data.referredCount}</span> poleconych osób</p>
              <p><span className="font-semibold text-white">{zl(data.totalEarnedPln)}</span> zarobione łącznie</p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <p className="text-sm text-slate-600">
            Poleć znajomym — za każde ich opłacone zamówienie dostajesz <strong>{data.referralPercent}% od wartości ich zamówienia</strong>.
            Twój znajomy dostaje <strong>10% zniżki</strong> po skorzystaniu z Twojego linku lub kodu.
          </p>

          {/* Link polecajacy */}
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Twój link polecający</label>
            <div className="flex gap-2">
              <input
                readOnly
                value={data.referralLink}
                className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-700 font-mono"
                onFocus={(e) => e.target.select()}
              />
              <button
                onClick={() => copy(data.referralLink, "link")}
                className="px-4 py-2 bg-[#064743] hover:bg-[#053734] text-white rounded-lg text-sm font-semibold transition whitespace-nowrap cursor-pointer"
              >
                {copied === "link" ? "Skopiowano ✓" : "Kopiuj link"}
              </button>
            </div>
            <p className="text-xs text-slate-400 mt-1.5">
              Kod: <button onClick={() => copy(data.referralCode, "code")} className="font-mono font-semibold text-[#064743] hover:underline cursor-pointer">{data.referralCode}</button>
              {copied === "code" && <span className="ml-1 text-green-600">skopiowano ✓</span>}
            </p>
          </div>

          {/* Wymiana salda na kod */}
          <div className="border-t border-slate-100 pt-5">
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Wymień saldo na kod zniżkowy</label>
            <form onSubmit={handleRedeem} className="flex flex-wrap gap-2 items-center">
              <div className="relative">
                <input
                  type="number"
                  step="0.01"
                  min={data.minRedeemPln}
                  max={data.balancePln}
                  value={redeemZl}
                  onChange={(e) => setRedeemZl(e.target.value)}
                  placeholder={`min. ${data.minRedeemPln.toFixed(2)}`}
                  disabled={zaMalo}
                  className="w-40 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 pr-8 text-sm text-slate-900 focus:outline-none focus:border-[#064743] focus:bg-white transition disabled:opacity-50"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">zł</span>
              </div>
              <button
                type="submit"
                disabled={redeeming || zaMalo}
                className="px-4 py-2 border border-[#064743] text-[#064743] hover:bg-[#DAE9E6]/30 rounded-lg text-sm font-semibold transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {redeeming ? "Wymieniam..." : "Wymień"}
              </button>
              {zaMalo && (
                <span className="text-xs text-slate-400">Zbierz min. {zl(data.minRedeemPln)}, aby wymienić.</span>
              )}
            </form>

            {message && (
              <div className={`mt-3 text-sm rounded-lg px-3 py-2 ${message.type === "ok" ? "bg-green-50 text-green-800 border border-green-100" : "bg-red-50 text-red-700 border border-red-100"}`}>
                {message.text}
              </div>
            )}
            {newCode && (
              <div className="mt-2 flex items-center gap-2 text-sm">
                <span className="text-slate-500">Twój kod:</span>
                <code className="font-mono font-bold text-[#064743] bg-[#E8F3F1] px-2 py-1 rounded">{newCode}</code>
                <button onClick={() => copy(newCode, "code")} className="text-[#064743] hover:underline text-xs cursor-pointer">kopiuj</button>
                <span className="text-slate-400 text-xs">— wpisz go przy kolejnym zamówieniu.</span>
              </div>
            )}
          </div>

          {/* Historia */}
          {data.history.length > 0 && (
            <div className="border-t border-slate-100 pt-4">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Historia salda</p>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {data.history.map((h, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span className="text-slate-600 truncate pr-3">{h.note || (h.type === "earn_referral" ? "Prowizja za polecenie" : "Operacja")}</span>
                    <span className={`font-semibold whitespace-nowrap ${h.delta >= 0 ? "text-green-600" : "text-slate-500"}`}>
                      {h.delta >= 0 ? "+" : "−"}{zl(Math.abs(h.deltaPln))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
