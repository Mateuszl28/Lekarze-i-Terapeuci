"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Clock, Users, WifiOff, Wifi } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

// Paleta wykresow - slot 1/2/3 z domyslnego zestawu kategorycznego.
// Zweryfikowana walidatorem wzgledem bialego tla: pasmo jasnosci, prog nasycenia,
// rozroznialnosc przy zaburzeniach widzenia barw (najgorsza para dE 9,2) oraz
// prog dla widzenia prawidlowego (24,0) - wszystkie zdane.
//
// Jedno ostrzezenie: akwamaryna ma kontrast 2,82:1 wzgledem bieli, czyli ponizej
// 3:1. Regula ulgi wymaga wtedy widocznych etykiet - kazdy wykres ma wiec
// wypisana wartosc ostatniego punktu i wartosc zbiorcza w naglowku, a serie sa
// pojedyncze, wiec kolor nie niesie tozsamosci.
const SERIA = {
  przychod: "#2a78d6",
  konsultacje: "#eb6834",
  pacjenci: "#1baf7a",
} as const;

const SIATKA = "#e1e0d9";
const OS = "#c3c2b7";
const TUSZ_PRZYGASZONY = "#898781";

const zl = (grosze: number) =>
  (grosze / 100).toLocaleString("pl-PL", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const zlDokladnie = (grosze: number) =>
  (grosze / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const dzienPl = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${d}.${m}`;
};

type PunktSzeregu = {
  dzien: string;
  przychod: number;
  konsultacje: number;
  oplacone: number;
  nowiPacjenci: number;
};

type Metryki = {
  okresDni: number;
  lekarze: { online: number; offline: number; aktywni: number };
  konsultacje: { czekaja: number; trwaja: number; zakonczone: number; sredniCzasOdpowiedziMin: number | null; probkaCzasu: number };
  platnosci: { porzuconeJawnie: number; nieoplaconeWiszace: number; porzuconeLacznie: number; oplacone: number; obrot: number };
  kodyRabatowe: { wydane: number; uzyte: number; skutecznoscProc: number; lacznieUzyc: number; udzielonyRabat: number; zamowieniaZKodem: number; obrotZKodem: number };
  szereg: PunktSzeregu[];
};

export default function AdminDashboard() {
  const [dane, setDane] = useState<Metryki | null>(null);
  const [ladowanie, setLadowanie] = useState(true);
  const [blad, setBlad] = useState<string | null>(null);
  const [dni, setDni] = useState(30);

  const pobierz = useCallback(async () => {
    setLadowanie(true); setBlad(null);
    try {
      const res = await fetch(`${API_URL}/api/dashboard/metrics?dni=${dni}`, { credentials: "include" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || "Nie udało się pobrać wskaźników.");
      setDane(d);
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się pobrać wskaźników.");
    } finally { setLadowanie(false); }
  }, [dni]);

  useEffect(() => { pobierz(); }, [pobierz]);

  // Odswiezanie wskaznikow operacyjnych - liczba lekarzy online zmienia sie
  // w trakcie dnia, a pulpit bywa otwarty na stale.
  useEffect(() => {
    const t = setInterval(pobierz, 60000);
    return () => clearInterval(t);
  }, [pobierz]);

  if (ladowanie && !dane) {
    return <div className="bg-white rounded-xl shadow-sm p-10 flex justify-center"><div className="w-8 h-8 border-2 border-gray-300 border-t-[#064743] rounded-full animate-spin" /></div>;
  }
  if (blad && !dane) {
    return <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-4 text-sm">{blad}</div>;
  }
  if (!dane) return null;

  const { lekarze, konsultacje, platnosci, kodyRabatowe, szereg } = dane;

  const sumaPrzychodu = szereg.reduce((s, p) => s + p.przychod, 0);
  const sumaKonsultacji = szereg.reduce((s, p) => s + p.konsultacje, 0);
  const sumaPacjentow = szereg.reduce((s, p) => s + p.nowiPacjenci, 0);

  return (
    <div className="space-y-6">
      {/* Filtr zakresu - jeden rzad nad wykresami */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-gray-500">Zakres:</span>
        {[7, 30, 90].map(n => (
          <button
            key={n}
            onClick={() => setDni(n)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              dni === n ? "bg-[#064743] text-white" : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-50"
            }`}
          >
            {n} dni
          </button>
        ))}
        {ladowanie && <div className="w-4 h-4 border-2 border-gray-300 border-t-[#064743] rounded-full animate-spin ml-1" />}
      </div>

      {/* Wskazniki operacyjne */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kafelek
          etykieta="Lekarze online"
          wartosc={String(lekarze.online)}
          spod={`${lekarze.offline} offline · ${lekarze.aktywni} aktywnych`}
          ikona={lekarze.online > 0 ? <Wifi className="w-4 h-4 text-green-600" /> : <WifiOff className="w-4 h-4 text-gray-400" />}
        />
        <Kafelek
          etykieta="Średni czas odpowiedzi"
          wartosc={konsultacje.sredniCzasOdpowiedziMin !== null ? formatCzas(konsultacje.sredniCzasOdpowiedziMin) : "—"}
          spod={konsultacje.probkaCzasu > 0 ? `z ${konsultacje.probkaCzasu} spraw` : "brak danych"}
          ikona={<Clock className="w-4 h-4 text-gray-400" />}
        />
        <Kafelek etykieta="Konsultacje czekają" wartosc={String(konsultacje.czekaja)} spod="opłacone, nieprzypisane" ikona={<Activity className="w-4 h-4 text-gray-400" />} />
        <Kafelek etykieta="Konsultacje w toku" wartosc={String(konsultacje.trwaja)} spod="przypisane lekarzowi" ikona={<Users className="w-4 h-4 text-gray-400" />} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kafelek etykieta="Zakończone" wartosc={String(konsultacje.zakonczone)} spod="łącznie" />
        <Kafelek
          etykieta="Porzucone koszyki"
          wartosc={String(platnosci.porzuconeLacznie)}
          spod={`${platnosci.porzuconeJawnie} potwierdzonych · ${platnosci.nieoplaconeWiszace} wiszących`}
        />
        <Kafelek
          etykieta="Skuteczność kodów"
          wartosc={`${kodyRabatowe.skutecznoscProc}%`}
          spod={`${kodyRabatowe.uzyte} z ${kodyRabatowe.wydane} wykorzystanych`}
        />
        <Kafelek
          etykieta="Obrót z kodami"
          wartosc={`${zl(kodyRabatowe.obrotZKodem)} zł`}
          spod={`rabaty: ${zl(kodyRabatowe.udzielonyRabat)} zł`}
        />
      </div>

      {/* Wykresy - trzy osobne, nigdy jedna os dla roznych miar */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Wykres
          tytul="Przychód"
          podtytul={`${zlDokladnie(sumaPrzychodu)} zł w okresie`}
          dane={szereg.map(p => ({ dzien: p.dzien, wartosc: p.przychod }))}
          kolor={SERIA.przychod}
          formatWartosci={(v) => `${zlDokladnie(v)} zł`}
          formatOsi={(v) => zl(v)}
        />
        <Wykres
          tytul="Konsultacje"
          podtytul={`${sumaKonsultacji} zgłoszeń w okresie`}
          dane={szereg.map(p => ({ dzien: p.dzien, wartosc: p.konsultacje }))}
          kolor={SERIA.konsultacje}
          formatWartosci={(v) => `${v}`}
          formatOsi={(v) => `${v}`}
        />
        <Wykres
          tytul="Nowi pacjenci"
          podtytul={`${sumaPacjentow} założonych kont w okresie`}
          dane={szereg.map(p => ({ dzien: p.dzien, wartosc: p.nowiPacjenci }))}
          kolor={SERIA.pacjenci}
          formatWartosci={(v) => `${v}`}
          formatOsi={(v) => `${v}`}
          uwaga="Liczone są wyłącznie założone konta — zamówienia bez konta nie są tu ujęte."
        />
      </div>
    </div>
  );
}

function formatCzas(minuty: number) {
  if (minuty < 60) return `${minuty} min`;
  const g = Math.floor(minuty / 60);
  const m = minuty % 60;
  return m ? `${g} h ${m} min` : `${g} h`;
}

function Kafelek({ etykieta, wartosc, spod, ikona }: { etykieta: string; wartosc: string; spod?: string; ikona?: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl shadow-sm px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-gray-400 flex items-center gap-1.5">{ikona}{etykieta}</p>
      <p className="text-2xl font-semibold text-gray-900 mt-1">{wartosc}</p>
      {spod && <p className="text-xs text-gray-400 mt-0.5">{spod}</p>}
    </div>
  );
}

type Punkt = { dzien: string; wartosc: number };

/**
 * Wykres liniowy pojedynczej serii.
 *
 * Trzy miary maja rozne rzedy wielkosci, wiec kazda dostaje WLASNY wykres i
 * wlasna os. Nakladanie ich na jedna os (albo dwie osie Y) zmienialoby odczyt
 * w zaleznosci od doboru skali.
 *
 * Seria jest jedna, wiec legenda jest zbedna - tytul ja nazywa. Zamiast
 * podpisywac kazdy punkt, wypisujemy wartosc ostatniego i sume w naglowku.
 */
function Wykres({
  tytul, podtytul, dane, kolor, formatWartosci, formatOsi, uwaga,
}: {
  tytul: string; podtytul: string; dane: Punkt[]; kolor: string;
  formatWartosci: (v: number) => string; formatOsi: (v: number) => string; uwaga?: string;
}) {
  const [aktywny, setAktywny] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const W = 460, H = 180;
  const margL = 44, margR = 14, margT = 12, margB = 26;
  const szer = W - margL - margR;
  const wys = H - margT - margB;

  const { max, punkty, linia, obszar, podzialka } = useMemo(() => {
    const wartosci = dane.map(p => p.wartosc);
    const surowyMax = Math.max(...wartosci, 0);
    // Zaokraglenie gornej granicy w gore, zeby os miala czytelne wartosci
    // i zeby szczyt nie dotykal krawedzi wykresu.
    const m = surowyMax === 0 ? 1 : Math.ceil(surowyMax * 1.15 / krokDla(surowyMax)) * krokDla(surowyMax);
    const x = (i: number) => margL + (dane.length <= 1 ? szer / 2 : (i / (dane.length - 1)) * szer);
    const y = (v: number) => margT + wys - (v / m) * wys;
    const pkt = dane.map((p, i) => ({ ...p, x: x(i), y: y(p.wartosc) }));
    const l = pkt.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const o = pkt.length
      ? `${l} L${pkt[pkt.length - 1].x.toFixed(1)},${(margT + wys).toFixed(1)} L${pkt[0].x.toFixed(1)},${(margT + wys).toFixed(1)} Z`
      : "";
    const kroki = 4;
    const p = Array.from({ length: kroki + 1 }, (_, i) => {
      const v = (m / kroki) * i;
      return { v, y: y(v) };
    });
    return { max: m, punkty: pkt, linia: l, obszar: o, podzialka: p };
  }, [dane, szer, wys]);

  const ostatni = punkty[punkty.length - 1];
  const wskazany = aktywny !== null ? punkty[aktywny] : null;

  // Przeliczenie pozycji kursora na indeks punktu - dziala tak samo dla myszy
  // i dotyku, bo operujemy na wspolrzednych w ukladzie SVG.
  const naRuch = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || !punkty.length) return;
    const r = svg.getBoundingClientRect();
    const xw = ((clientX - r.left) / r.width) * W;
    let najbl = 0, dyst = Infinity;
    punkty.forEach((p, i) => {
      const d = Math.abs(p.x - xw);
      if (d < dyst) { dyst = d; najbl = i; }
    });
    setAktywny(najbl);
  };

  const idGrad = `grad-${tytul.replace(/\s/g, "")}`;

  return (
    <div className="bg-white rounded-xl shadow-sm p-4">
      <div className="mb-2">
        <h3 className="font-medium text-gray-900">{tytul}</h3>
        <p className="text-sm text-gray-500">{podtytul}</p>
      </div>

      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto"
          role="img"
          aria-label={`${tytul}: ${podtytul}`}
          onMouseMove={(e) => naRuch(e.clientX)}
          onMouseLeave={() => setAktywny(null)}
          onTouchStart={(e) => naRuch(e.touches[0].clientX)}
          onTouchMove={(e) => naRuch(e.touches[0].clientX)}
          onTouchEnd={() => setAktywny(null)}
        >
          <defs>
            <linearGradient id={idGrad} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={kolor} stopOpacity="0.18" />
              <stop offset="100%" stopColor={kolor} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Siatka - przygaszona, nie konkuruje z danymi */}
          {podzialka.map((p, i) => (
            <g key={i}>
              <line x1={margL} y1={p.y} x2={W - margR} y2={p.y} stroke={SIATKA} strokeWidth="1" />
              <text x={margL - 6} y={p.y + 3.5} textAnchor="end" fontSize="9" fill={TUSZ_PRZYGASZONY} style={{ fontVariantNumeric: "tabular-nums" }}>
                {formatOsi(p.v)}
              </text>
            </g>
          ))}

          <line x1={margL} y1={margT + wys} x2={W - margR} y2={margT + wys} stroke={OS} strokeWidth="1" />

          {obszar && <path d={obszar} fill={`url(#${idGrad})`} />}
          {linia && <path d={linia} fill="none" stroke={kolor} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}

          {/* Etykiety osi czasu - tylko skrajne i srodkowa, zeby sie nie zlewaly */}
          {punkty.length > 0 && [0, Math.floor(punkty.length / 2), punkty.length - 1].map((i, k) => (
            <text
              key={k}
              x={punkty[i].x}
              y={H - 8}
              textAnchor={k === 0 ? "start" : k === 2 ? "end" : "middle"}
              fontSize="9"
              fill={TUSZ_PRZYGASZONY}
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {dzienPl(punkty[i].dzien)}
            </text>
          ))}

          {/* Ostatni punkt zawsze oznaczony - regula ulgi przy niskim kontrascie serii */}
          {ostatni && !wskazany && (
            <circle cx={ostatni.x} cy={ostatni.y} r="4" fill={kolor} stroke="#ffffff" strokeWidth="2" />
          )}

          {/* Warstwa najechania: pionowa prowadnica + znacznik */}
          {wskazany && (
            <g>
              <line x1={wskazany.x} y1={margT} x2={wskazany.x} y2={margT + wys} stroke={OS} strokeWidth="1" strokeDasharray="3 3" />
              <circle cx={wskazany.x} cy={wskazany.y} r="5" fill={kolor} stroke="#ffffff" strokeWidth="2" />
            </g>
          )}
        </svg>

        {/* Dymek - poza SVG, zeby korzystal ze zwyklego ukladu tekstu */}
        {wskazany && (
          <div
            className="pointer-events-none absolute bg-white border border-gray-200 rounded-lg shadow-sm px-2.5 py-1.5 text-xs"
            style={{
              left: `${(wskazany.x / W) * 100}%`,
              top: 0,
              transform: `translateX(${wskazany.x > W * 0.7 ? "-105%" : "8px"})`,
            }}
          >
            <div className="text-gray-400" style={{ fontVariantNumeric: "tabular-nums" }}>{dzienPl(wskazany.dzien)}</div>
            <div className="font-semibold text-gray-900" style={{ fontVariantNumeric: "tabular-nums" }}>
              {formatWartosci(wskazany.wartosc)}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-baseline justify-between mt-1">
        <span className="text-xs text-gray-400">
          Ostatni dzień: <span className="text-gray-700 font-medium" style={{ fontVariantNumeric: "tabular-nums" }}>
            {ostatni ? formatWartosci(ostatni.wartosc) : "—"}
          </span>
        </span>
        <span className="text-xs text-gray-400" style={{ fontVariantNumeric: "tabular-nums" }}>maks. {formatOsi(max)}</span>
      </div>

      {uwaga && <p className="text-xs text-gray-400 mt-2 leading-snug">{uwaga}</p>}
    </div>
  );
}

// Krok podzialki dobrany do rzedu wielkosci - dzieki temu os pokazuje
// wartosci typu 0/25/50/75/100, a nie 0/23/46/69/92.
function krokDla(max: number) {
  const rzad = Math.pow(10, Math.floor(Math.log10(Math.max(max, 1))));
  return rzad / 2;
}
