"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Megaphone, Plus, FileDown, Trash2, Loader2, X, Check } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const zl = (grosze: number) =>
  ((grosze ?? 0) / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " zł";
const proc = (v: number) => `${(+v).toFixed(2).replace(/\.?0+$/, "")}%`;

type Influencer = {
  id: string;
  influencerName: string;
  code: string;
  discountPercent: number;
  commissionPercent: number;
  isActive: boolean;
  validUntil: string | null;
  uzycia: number;
  obrot: number;
  udzieloneRabaty: number;
  prowizja: number;
};

type TydzienInflu = { influencerName: string; code: string; obrot: number; uzycia: number; prowizja: number };
type TydzienT = {
  key: string; label: string; start: string; end: string;
  obrot: number; uzycia: number; rabaty: number; prowizja: number;
  influencerzy: TydzienInflu[];
};

export default function AdminInfluencerzy() {
  const [lista, setLista] = useState<Influencer[]>([]);
  const [ladowanie, setLadowanie] = useState(true);
  const [blad, setBlad] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pobierany, setPobierany] = useState<string | null>(null);

  const pusty = { influencerName: "", code: "", discountPercent: "10", commissionPercent: "15", validUntil: "" };
  const [form, setForm] = useState(pusty);
  const [zapis, setZapis] = useState(false);

  // Widok: lista kodow vs zestawienie tygodniowe.
  const [widok, setWidok] = useState<"kody" | "tydzien">("kody");
  const [tygodnie, setTygodnie] = useState<TydzienT[]>([]);
  const [ladowanieT, setLadowanieT] = useState(false);
  const [rozwiniety, setRozwiniety] = useState<string | null>(null);
  const [pdfTyg, setPdfTyg] = useState<string | null>(null);

  const pobierz = useCallback(async () => {
    setLadowanie(true); setBlad(null);
    try {
      const res = await fetch(`${API_URL}/api/influencers`, { credentials: "include" });
      const j = await res.json();
      if (!res.ok || j.success === false) throw new Error(j.message || "Nie udało się pobrać listy.");
      setLista(j.data || []);
    } catch (e) { setBlad(e instanceof Error ? e.message : "Błąd."); }
    finally { setLadowanie(false); }
  }, []);

  useEffect(() => { pobierz(); }, [pobierz]);

  const flash = (m: string) => { setNotice(m); setTimeout(() => setNotice(null), 4000); };

  const dodaj = async (e: React.FormEvent) => {
    e.preventDefault(); setBlad(null);
    if (!form.influencerName.trim() || !form.code.trim()) { setBlad("Podaj nazwę influencera i kod."); return; }
    setZapis(true);
    try {
      const res = await fetch(`${API_URL}/api/influencers`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({
          influencerName: form.influencerName.trim(),
          code: form.code.trim().toUpperCase(),
          discountPercent: parseInt(form.discountPercent, 10),
          commissionPercent: parseFloat(form.commissionPercent),
          validUntil: form.validUntil || null,
        }),
      });
      const j = await res.json();
      if (!res.ok || j.success === false) throw new Error(j.message || "Nie udało się dodać.");
      setForm(pusty); flash("Kod influencera dodany."); pobierz();
    } catch (e) { setBlad(e instanceof Error ? e.message : "Błąd."); }
    finally { setZapis(false); }
  };

  const przelacz = async (inf: Influencer) => {
    try {
      await fetch(`${API_URL}/api/influencers/${inf.id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ isActive: !inf.isActive }),
      });
      setLista((prev) => prev.map((x) => (x.id === inf.id ? { ...x, isActive: !x.isActive } : x)));
    } catch { setBlad("Nie udało się zmienić statusu."); }
  };

  const usun = async (inf: Influencer) => {
    if (!confirm(`Usunąć kod influencera „${inf.influencerName}" (${inf.code})?`)) return;
    try {
      const res = await fetch(`${API_URL}/api/influencers/${inf.id}`, { method: "DELETE", credentials: "include" });
      const j = await res.json();
      if (!res.ok || j.success === false) throw new Error(j.message || "Błąd.");
      setLista((prev) => prev.filter((x) => x.id !== inf.id));
    } catch (e) { setBlad(e instanceof Error ? e.message : "Błąd."); }
  };

  const raportPdf = async (inf: Influencer) => {
    setPobierany(inf.id);
    try {
      const res = await fetch(`${API_URL}/api/influencers/${inf.id}/report`, { credentials: "include" });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `raport-${inf.influencerName.replace(/[^\w]/g, "_")}-${inf.code}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch { setBlad("Nie udało się pobrać raportu PDF."); }
    finally { setPobierany(null); }
  };

  const pobierzTygodnie = useCallback(async () => {
    setLadowanieT(true);
    try {
      const res = await fetch(`${API_URL}/api/influencers/weekly?weeks=12`, { credentials: "include" });
      const j = await res.json();
      if (j.success) setTygodnie(j.data?.tygodnie || []);
    } catch { /* ignorujemy - pokazemy pusto */ }
    finally { setLadowanieT(false); }
  }, []);

  useEffect(() => {
    if (widok === "tydzien" && tygodnie.length === 0) pobierzTygodnie();
  }, [widok, tygodnie.length, pobierzTygodnie]);

  const raportTydzienPdf = async (t: TydzienT) => {
    setPdfTyg(t.key);
    try {
      const res = await fetch(`${API_URL}/api/influencers/weekly/report?week=${encodeURIComponent(t.key)}`, { credentials: "include" });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `zestawienie-influencerzy-${t.key}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch { setBlad("Nie udało się pobrać zestawienia PDF."); }
    finally { setPdfTyg(null); }
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2 flex-wrap">
        <button type="button" onClick={() => setWidok("kody")} className={`px-4 py-2 rounded-lg text-sm font-medium ${widok === "kody" ? "bg-[#064743] text-white" : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-50"}`}>Kody influencerów</button>
        <button type="button" onClick={() => setWidok("tydzien")} className={`px-4 py-2 rounded-lg text-sm font-medium ${widok === "tydzien" ? "bg-[#064743] text-white" : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-50"}`}>Zestawienie tygodniowe</button>
      </div>

      {notice && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg p-3 text-sm flex justify-between gap-3"><span>{notice}</span><button onClick={() => setNotice(null)}><X className="w-4 h-4" /></button></div>}
      {blad && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 text-sm flex justify-between gap-3"><span>{blad}</span><button onClick={() => setBlad(null)}><X className="w-4 h-4" /></button></div>}

      {widok === "kody" && (
      <div className="space-y-4">
      <form onSubmit={dodaj} className="bg-white rounded-xl shadow-sm p-5 border border-gray-100 space-y-3">
        <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Megaphone className="w-4 h-4 text-[#064743]" /> Dodaj kod influencera</h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="col-span-2 md:col-span-2"><label className="block text-xs font-medium text-gray-500 mb-1">Influencer (imię/nazwa)</label>
            <input className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" value={form.influencerName} onChange={(e) => setForm({ ...form, influencerName: e.target.value })} placeholder="np. Anna Kowalska / @annak" /></div>
          <div><label className="block text-xs font-medium text-gray-500 mb-1">Kod</label>
            <input className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-mono uppercase" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="ANNA10" /></div>
          <div><label className="block text-xs font-medium text-gray-500 mb-1">Zniżka klienta (%)</label>
            <input type="number" min={1} max={100} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" value={form.discountPercent} onChange={(e) => setForm({ ...form, discountPercent: e.target.value })} /></div>
          <div><label className="block text-xs font-medium text-gray-500 mb-1">Prowizja influencera (%)</label>
            <input type="number" min={0} max={100} step="0.5" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" value={form.commissionPercent} onChange={(e) => setForm({ ...form, commissionPercent: e.target.value })} /></div>
        </div>
        <div className="flex items-end gap-3">
          <div><label className="block text-xs font-medium text-gray-500 mb-1">Ważny do (opcjonalnie)</label>
            <input type="date" className="px-3 py-2 border border-gray-200 rounded-lg text-sm" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} /></div>
          <button type="submit" disabled={zapis} className="inline-flex items-center gap-2 px-4 py-2 bg-[#064743] text-white rounded-lg hover:bg-[#053734] text-sm font-medium disabled:opacity-50">
            {zapis ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Dodaj
          </button>
        </div>
      </form>

      {ladowanie ? (
        <div className="bg-white rounded-xl shadow-sm p-8 flex justify-center"><Loader2 className="w-6 h-6 text-[#064743] animate-spin" /></div>
      ) : lista.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center text-gray-500">Brak kodów influencerów. Dodaj pierwszy powyżej.</div>
      ) : (
        <div className="bg-white rounded-xl shadow-sm overflow-x-auto border border-gray-100">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase font-semibold text-gray-600">
              <tr>
                <th className="px-4 py-3">Influencer / kod</th>
                <th className="px-4 py-3 text-center">Zniżka</th>
                <th className="px-4 py-3 text-center">Prowizja</th>
                <th className="px-4 py-3 text-center">Użycia</th>
                <th className="px-4 py-3 text-right">Obrót</th>
                <th className="px-4 py-3 text-right">Prowizja (zł)</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Akcje</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {lista.map((inf) => (
                <tr key={inf.id} className="hover:bg-gray-50/50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900">{inf.influencerName}</div>
                    <div className="text-xs font-mono text-[#064743]">{inf.code}</div>
                  </td>
                  <td className="px-4 py-3 text-center text-gray-700">{inf.discountPercent}%</td>
                  <td className="px-4 py-3 text-center text-gray-700">{proc(inf.commissionPercent)}</td>
                  <td className="px-4 py-3 text-center text-gray-700">{inf.uzycia}</td>
                  <td className="px-4 py-3 text-right text-gray-900">{zl(inf.obrot)}</td>
                  <td className="px-4 py-3 text-right font-semibold text-[#0b5f58]">{zl(inf.prowizja)}</td>
                  <td className="px-4 py-3 text-center">
                    <button onClick={() => przelacz(inf)} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium ${inf.isActive ? "bg-green-100 text-green-800 hover:bg-green-200" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                      {inf.isActive ? <><Check className="w-3 h-3" /> aktywny</> : <><X className="w-3 h-3" /> wyłączony</>}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button onClick={() => raportPdf(inf)} disabled={pobierany === inf.id} title="Raport PDF" className="text-gray-500 hover:text-[#064743] hover:bg-gray-100 p-2 rounded-lg">
                      {pobierany === inf.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
                    </button>
                    <button onClick={() => usun(inf)} title="Usuń" className="text-red-500 hover:text-red-700 hover:bg-red-50 p-2 rounded-lg"><Trash2 className="w-4 h-4" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-gray-400">
        Kod influencera działa w kasie jak zwykły kod procentowy (zniżka dla klienta). Obrót i prowizja liczone są z opłaconych zamówień z danym kodem. Raport PDF to rozliczenie prowizji influencera.
      </p>
      </div>
      )}

      {widok === "tydzien" && (
        <div className="space-y-3">
          {ladowanieT ? (
            <div className="bg-white rounded-xl shadow-sm p-8 flex justify-center"><Loader2 className="w-6 h-6 text-[#064743] animate-spin" /></div>
          ) : tygodnie.length === 0 ? (
            <div className="bg-white rounded-xl shadow-sm p-8 text-center text-gray-500">Brak opłaconych zamówień z kodami influencerów. Zestawienie wypełni się po pierwszych transakcjach.</div>
          ) : (
            tygodnie.map((t) => {
              const otwarty = rozwiniety === t.key;
              return (
                <div key={t.key} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
                  <div className="p-4 flex flex-wrap items-center gap-x-5 gap-y-2 cursor-pointer hover:bg-gray-50/50" onClick={() => setRozwiniety(otwarty ? null : t.key)}>
                    <div className="flex items-center gap-2">
                      <span className="text-gray-400">{otwarty ? "▾" : "▸"}</span>
                      <span className="font-semibold text-gray-900">{t.label}</span>
                    </div>
                    <div className="text-sm text-gray-600">Użycia: <span className="font-medium text-gray-900">{t.uzycia}</span></div>
                    <div className="text-sm text-gray-600">Obrót: <span className="font-medium text-gray-900">{zl(t.obrot)}</span></div>
                    <div className="text-sm text-gray-600">Prowizja: <span className="font-semibold text-[#0b5f58]">{zl(t.prowizja)}</span></div>
                    <div className="ml-auto" onClick={(e) => e.stopPropagation()}>
                      <button onClick={() => raportTydzienPdf(t)} disabled={pdfTyg === t.key} className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 border border-[#064743] text-[#064743] rounded-lg hover:bg-[#DAE9E6]/30 font-medium disabled:opacity-50">
                        {pdfTyg === t.key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />} PDF
                      </button>
                    </div>
                  </div>
                  {otwarty && (
                    <div className="border-t border-gray-100 overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-gray-50 text-xs uppercase font-semibold text-gray-600">
                          <tr>
                            <th className="px-4 py-2">Influencer / kod</th>
                            <th className="px-4 py-2 text-center">Użycia</th>
                            <th className="px-4 py-2 text-right">Obrót</th>
                            <th className="px-4 py-2 text-right">Prowizja</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {t.influencerzy.map((inf, i) => (
                            <tr key={i}>
                              <td className="px-4 py-2"><span className="font-medium text-gray-900">{inf.influencerName}</span> <span className="text-xs font-mono text-[#064743]">{inf.code}</span></td>
                              <td className="px-4 py-2 text-center text-gray-700">{inf.uzycia}</td>
                              <td className="px-4 py-2 text-right text-gray-900">{zl(inf.obrot)}</td>
                              <td className="px-4 py-2 text-right font-semibold text-[#0b5f58]">{zl(inf.prowizja)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
          <p className="text-xs text-gray-400">Zestawienie grupowane po tygodniach ISO (poniedziałek–niedziela), z opłaconych zamówień. „PDF" pobiera zestawienie danego tygodnia.</p>
        </div>
      )}
    </div>
  );
}
