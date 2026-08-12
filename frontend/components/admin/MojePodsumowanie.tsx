"use client";

import React, { useEffect, useState } from "react";
import { TrendingUp, Building2, Wallet } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const zl = (grosze: number) =>
  ((grosze ?? 0) / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " zł";
const pct = (u: number | null) => (u == null ? "—" : `${(u * 100).toFixed(2).replace(/\.?0+$/, "")}%`);

type Dane = {
  level: "director" | "representative" | null;
  obrotZrealizowany: number;
  iloscPlacowek: number;
  dochodPrognozowany: number;
  obrotMiesiac: number;
  stawka: number | null;
  obrotKodyWlasne?: number;
};

function Kafel({ ikona, etykieta, wartosc, opis, mocny }: { ikona: React.ReactNode; etykieta: string; wartosc: string; opis?: string; mocny?: boolean }) {
  return (
    <div className={`rounded-2xl px-5 py-4 border ${mocny ? "bg-[#064743] text-white border-[#064743]" : "bg-white border-gray-100 shadow-sm"}`}>
      <div className={`flex items-center gap-2 text-xs uppercase tracking-wide ${mocny ? "text-white/70" : "text-gray-400"}`}>
        {ikona}{etykieta}
      </div>
      <p className={`text-2xl font-bold mt-1 ${mocny ? "text-white" : "text-gray-900"}`}>{wartosc}</p>
      {opis && <p className={`text-xs mt-0.5 ${mocny ? "text-white/60" : "text-gray-400"}`}>{opis}</p>}
    </div>
  );
}

export default function MojePodsumowanie() {
  const [dane, setDane] = useState<Dane | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/api/sales-structure/my-summary`, { credentials: "include" })
      .then((r) => r.json())
      .then((j) => { if (j.success) setDane(j.data); })
      .catch(() => {});
  }, []);

  if (!dane || dane.level === null) return null;

  const rola = dane.level === "director" ? "dyrektor" : "przedstawiciel";

  return (
    <div className="mb-6">
      <h3 className="text-sm font-semibold text-gray-500 uppercase tracking-wider mb-3">Moje podsumowanie ({rola})</h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Kafel
          ikona={<TrendingUp className="w-4 h-4" />}
          etykieta="Obrót zrealizowany"
          wartosc={zl(dane.obrotZrealizowany)}
          opis={dane.obrotKodyWlasne ? `z opłaconych zamówień, w tym ${zl(dane.obrotKodyWlasne)} z Twoich kodów` : "z opłaconych zamówień"}
        />
        <Kafel ikona={<Building2 className="w-4 h-4" />} etykieta="Ilość placówek" wartosc={String(dane.iloscPlacowek)} opis={dane.level === "director" ? "w całej strukturze" : "pozyskanych przez Ciebie"} />
        <Kafel
          ikona={<Wallet className="w-4 h-4" />}
          etykieta="Dochód prognozowany"
          wartosc={zl(dane.dochodPrognozowany)}
          opis={dane.level === "director"
            ? `1/1,5/2% od obrotu zespołu ${zl(dane.obrotMiesiac)} (mies.), efekt. ${pct(dane.stawka)}`
            : `4/6/8% od obrotu własnego ${zl(dane.obrotMiesiac)} (mies.), efekt. ${pct(dane.stawka)}`}
          mocny
        />
      </div>
      <p className="text-xs text-gray-400 mt-2">
        {dane.level === "director"
          ? "Dyrektor (zespół handlowców): progresywnie 1% do 150k, 1,5% do 600k, 2% powyżej — od miesięcznego obrotu zespołu. "
          : "Przedstawiciel: progresywnie 4% do 150k, 6% do 500k, 8% powyżej — od obrotu własnego (placówki + Twoje kody rabatowe). "}
        Wartości liczone z opłaconych zamówień — ruszą po uruchomieniu płatności.
      </p>
    </div>
  );
}
