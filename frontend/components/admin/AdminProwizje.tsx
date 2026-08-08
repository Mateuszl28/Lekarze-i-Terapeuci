"use client";

import React, { useEffect, useState } from "react";
import { Loader2, AlertTriangle } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const zl = (grosze: number) =>
  ((grosze ?? 0) / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " zł";
const pct = (u: number | null) => (u == null ? "—" : `${(u * 100).toFixed(2).replace(/\.?0+$/, "")}%`);

const TYPY: Record<string, string> = { apteka: "Apteka", stacja: "Stacja", sklep: "Sklep", firma: "Firma", przychodnia: "Przychodnia" };

// Kazdy dyrektor ma inny kolor naglowka karty.
const KOLORY_DYR = ["#064743", "#5b21b6", "#9a3412", "#155e75", "#9f1239", "#166534", "#3730a3", "#854d0e"];
const kolorDyr = (i: number) => KOLORY_DYR[i % KOLORY_DYR.length];

type Placowka = { id: string; name: string; type: string; isActive: boolean; commissionRate: number; obrot: number; prowizja: number };
type Rep = {
  id: string; name: string; email?: string; isActive: boolean;
  obrot: number; obrotMiesiac: number; prowizja: number; stawka: number; placowki: Placowka[];
};
type Dyr = {
  id: string; name: string; email?: string; isActive: boolean;
  aktywniPrzedstawiciele: number; obrotStruktury: number; obrotStrukturyMiesiac: number;
  stawkaProwizji: number; prowizjaRazem: number; przedstawiciele: Rep[];
};
type Dane = {
  dyrektorzy: Dyr[];
  podsumowanie: { obrotCalkowity: number; prowizjaPrzedstawicieli: number; prowizjaDyrektorow: number; prowizjaPartnerow: number; prowizjaRazem: number };
  progi: { prog1: number; progZesp2: number; progPlac2: number };
};

function Kafel({ etykieta, wartosc, mocny }: { etykieta: string; wartosc: string; mocny?: boolean }) {
  return (
    <div className={`rounded-xl px-4 py-3 border ${mocny ? "bg-[#064743] text-white border-[#064743]" : "bg-white border-gray-100 shadow-sm"}`}>
      <p className={`text-xs uppercase tracking-wide ${mocny ? "text-white/70" : "text-gray-400"}`}>{etykieta}</p>
      <p className={`text-xl font-semibold mt-0.5 ${mocny ? "text-white" : "text-gray-900"}`}>{wartosc}</p>
    </div>
  );
}

export default function AdminProwizje() {
  const [dane, setDane] = useState<Dane | null>(null);
  const [ladowanie, setLadowanie] = useState(true);
  const [blad, setBlad] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/api/sales-structure/commissions`, { credentials: "include" })
      .then((r) => r.json())
      .then((j) => { if (j.success) setDane(j.data); else setBlad(j.message || "Błąd ładowania prowizji."); })
      .catch(() => setBlad("Błąd sieci."))
      .finally(() => setLadowanie(false));
  }, []);

  if (ladowanie) return <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 text-[#064743] animate-spin" /></div>;
  if (blad) return <div className="bg-red-50 text-red-700 p-4 rounded-lg">{blad}</div>;
  if (!dane) return null;

  const { dyrektorzy, podsumowanie, progi } = dane;
  const p1 = zl(progi.prog1), pz2 = zl(progi.progZesp2), pp2 = zl(progi.progPlac2);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kafel etykieta="Obrót całkowity" wartosc={zl(podsumowanie.obrotCalkowity)} />
        <Kafel etykieta="Prowizja przedstawicieli (4/6/8%)" wartosc={zl(podsumowanie.prowizjaPrzedstawicieli)} />
        <Kafel etykieta="Prowizja dyrektorów (1/1,5/2%)" wartosc={zl(podsumowanie.prowizjaDyrektorow)} />
        <Kafel etykieta="Prowizja razem" wartosc={zl(podsumowanie.prowizjaRazem)} mocny />
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 text-sm text-gray-600">
        <p className="font-semibold text-gray-800 mb-1">Model prowizji — dwie ścieżki (progresywnie)</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
          <div className="rounded-lg bg-[#F4FAF9] border border-[#DAE9E6] p-3">
            <p className="font-medium text-[#064743]">Przedstawiciel — własne placówki</p>
            <p className="mt-1">do {p1} → <strong>4%</strong>, {p1}–{pp2} → <strong>6%</strong>, powyżej {pp2} → <strong>8%</strong> od obrotu własnego (placówki + własne kody).</p>
          </div>
          <div className="rounded-lg bg-[#F4FAF9] border border-[#DAE9E6] p-3">
            <p className="font-medium text-[#064743]">Dyrektor — zespół handlowców</p>
            <p className="mt-1">do {p1} → <strong>1%</strong>, {p1}–{pz2} → <strong>1,5%</strong>, powyżej {pz2} → <strong>2%</strong> od obrotu zespołu.</p>
          </div>
        </div>
        <p className="mt-2 text-xs">Prowizja liczona progresywnie (każdy próg tylko od swojej części). Placówka (partner) dodatkowo 5% własnego obrotu: <strong>{zl(podsumowanie.prowizjaPartnerow)}</strong>.</p>
      </div>

      <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
        <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
        <span>Obrót liczony z <strong>opłaconych</strong> zamówień po użytym kodzie rabatowym (kod przypisany do placówki → placówka, pozostałe → handlowiec, który kod wystawił), prowizja z obrotu <strong>bieżącego miesiąca</strong>.</span>
      </div>

      {dyrektorzy.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center text-gray-500">Brak dyrektorów w strukturze.</div>
      ) : dyrektorzy.map((d, i) => (
        <div key={d.id} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="p-5 text-white" style={{ backgroundColor: kolorDyr(i) }}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded">Dyrektor</span>
                  <h3 className="font-bold text-lg">{d.name}</h3>
                </div>
                <p className="text-sm text-white/70">{d.email}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-white/60 uppercase tracking-wide">Prowizja (bież. miesiąc)</p>
                <p className="text-2xl font-bold">{zl(d.prowizjaRazem)}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 text-sm">
              <div className="bg-white/10 rounded-lg px-3 py-2">
                <p className="text-white/60 text-xs">Obrót sieci własnej (mies.)</p>
                <p className="font-semibold">{zl(d.obrotStrukturyMiesiac)}</p>
              </div>
              <div className="bg-white/10 rounded-lg px-3 py-2">
                <p className="text-white/60 text-xs">Stawka efekt.</p>
                <p className="font-semibold">{pct(d.stawkaProwizji)}</p>
              </div>
              <div className="bg-white/10 rounded-lg px-3 py-2">
                <p className="text-white/60 text-xs">Obrót łączny</p>
                <p className="font-semibold">{zl(d.obrotStruktury)}</p>
              </div>
              <div className="bg-white/10 rounded-lg px-3 py-2">
                <p className="text-white/60 text-xs">Aktywni przedstawiciele</p>
                <p className="font-semibold">{d.aktywniPrzedstawiciele}</p>
              </div>
            </div>
          </div>

          <div className="p-5">
            {d.przedstawiciele.length === 0 ? (
              <p className="text-sm text-gray-400">Brak przypisanych przedstawicieli.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 border-b border-gray-100">
                      <th className="py-2 pr-3 font-medium">Przedstawiciel</th>
                      <th className="py-2 px-3 font-medium text-right">Obrót własny (mies.)</th>
                      <th className="py-2 px-3 font-medium text-right">Stawka</th>
                      <th className="py-2 px-3 font-medium text-right">Prowizja (4/6/8%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {d.przedstawiciele.map((r) => (
                      <React.Fragment key={r.id}>
                        <tr className="align-top">
                          <td className="py-2.5 pr-3">
                            <div className="font-medium text-gray-900">{r.name}{!r.isActive && <span className="ml-2 text-[10px] text-red-500">nieaktywny</span>}</div>
                            <div className="text-xs text-gray-400">{r.email}</div>
                          </td>
                          <td className="py-2.5 px-3 text-right text-gray-900">{zl(r.obrotMiesiac)}</td>
                          <td className="py-2.5 px-3 text-right text-gray-600">{pct(r.stawka)}</td>
                          <td className="py-2.5 px-3 text-right font-medium text-[#0b5f58]">{zl(r.prowizja)}</td>
                        </tr>
                        {r.placowki.length > 0 && (
                          <tr>
                            <td colSpan={4} className="pb-3 pl-4">
                              <div className="text-xs text-gray-500 space-y-0.5">
                                {r.placowki.map((pl) => (
                                  <div key={pl.id} className="flex justify-between max-w-md">
                                    <span>{pl.name} <span className="text-gray-400">· {TYPY[pl.type] ?? pl.type} · partner {pct(pl.commissionRate)}</span></span>
                                    <span className="text-gray-700">{zl(pl.obrot)} → <span className="font-medium">{zl(pl.prowizja)}</span></span>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
