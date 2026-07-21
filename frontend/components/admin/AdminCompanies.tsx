"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Search, ChevronLeft, Users, GitBranch, Receipt, StickyNote, Trash2, Plus, X } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

// Kwoty przychodza z serwera w GROSZACH - tak jak w calym projekcie.
const zl = (grosze: number | null | undefined) =>
  ((grosze ?? 0) / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const dataPl = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";

const dataGodzPl = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

type Handlowiec = {
  _id: string;
  level: string;
  user?: { firstName?: string; lastName?: string; email?: string } | null;
} | null;

type FirmaWiersz = {
  _id: string;
  name: string;
  type: string;
  nip: string | null;
  address: string | null;
  contactPerson: string | null;
  isActive: boolean;
  acquiredBy: Handlowiec;
  liczbaOddzialow: number;
  liczbaLekarzy: number;
  liczbaKodow: number;
  liczbaKonsultacji: number;
  obrot: number;
  liczbaNotatek: number;
};

type Notatka = {
  _id: string;
  text: string;
  createdAt: string;
  author?: { firstName?: string; lastName?: string; email?: string } | null;
};

type KodStat = {
  _id: string; code: string; type: string; value: number; isActive: boolean;
  validUntil: string | null; maxUses: number | null; usageCount: number;
  liczbaUzyc: number; obrot: number; udzieloneRabaty: number;
};

type Szczegoly = {
  company: FirmaWiersz & { notes?: Notatka[]; email?: string | null; phone?: string | null };
  oddzialy: { _id: string; name: string; type: string; address: string | null; isActive: boolean }[];
  lekarze: { _id: string; specializations: string[]; isActive: boolean; userId?: { firstName?: string; lastName?: string; email?: string } | null }[];
  kody: KodStat[];
  podsumowanie: { liczbaOddzialow: number; liczbaLekarzy: number; liczbaKonsultacji: number; obrot: number };
};

const nazwaHandlowca = (h: Handlowiec) =>
  h?.user ? `${h.user.firstName ?? ""} ${h.user.lastName ?? ""}`.trim() || h.user.email || "—" : "—";

const TYPY: Record<string, string> = {
  apteka: "Apteka", stacja: "Stacja", sklep: "Sklep",
  firma: "Firma", przychodnia: "Przychodnia",
};

export default function AdminCompanies({ isAdmin }: { isAdmin: boolean }) {
  const [firmy, setFirmy] = useState<FirmaWiersz[]>([]);
  const [ladowanie, setLadowanie] = useState(true);
  const [blad, setBlad] = useState<string | null>(null);
  const [szukaj, setSzukaj] = useState("");
  const [typ, setTyp] = useState("");
  const [wybrana, setWybrana] = useState<string | null>(null);

  const pobierz = useCallback(async () => {
    setLadowanie(true); setBlad(null);
    try {
      const p = new URLSearchParams();
      if (szukaj.trim()) p.set("search", szukaj.trim());
      if (typ) p.set("type", typ);
      const res = await fetch(`${API_URL}/api/companies?${p}`, { credentials: "include" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || "Nie udało się pobrać listy firm.");
      setFirmy(d.companies ?? []);
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się pobrać listy firm.");
    } finally { setLadowanie(false); }
  }, [szukaj, typ]);

  // Odpytujemy z opoznieniem, zeby pisanie w polu szukania nie generowalo
  // zapytania na kazdy znak.
  useEffect(() => {
    const t = setTimeout(pobierz, 300);
    return () => clearTimeout(t);
  }, [pobierz]);

  if (wybrana) {
    return <KartaFirmy id={wybrana} isAdmin={isAdmin} onPowrot={() => { setWybrana(null); pobierz(); }} />;
  }

  const sumaKonsultacji = firmy.reduce((s, f) => s + f.liczbaKonsultacji, 0);
  const sumaObrotu = firmy.reduce((s, f) => s + f.obrot, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={szukaj}
            onChange={(e) => setSzukaj(e.target.value)}
            placeholder="Szukaj po nazwie, NIP lub osobie kontaktowej…"
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-gray-200 text-sm focus:border-[#064743] focus:ring-1 focus:ring-[#064743] outline-none"
          />
        </div>
        <select value={typ} onChange={(e) => setTyp(e.target.value)} className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
          <option value="">Wszystkie typy</option>
          {Object.entries(TYPY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {ladowanie && <div className="w-5 h-5 border-2 border-gray-300 border-t-[#064743] rounded-full animate-spin" />}
      </div>

      {firmy.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Kafelek etykieta="Partnerów" wartosc={String(firmy.length)} />
          <Kafelek etykieta="Oddziałów" wartosc={String(firmy.reduce((s, f) => s + f.liczbaOddzialow, 0))} />
          <Kafelek etykieta="Konsultacji" wartosc={String(sumaKonsultacji)} />
          <Kafelek etykieta="Obrót" wartosc={`${zl(sumaObrotu)} zł`} />
        </div>
      )}

      {blad && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-4 text-sm">{blad}</div>}

      {!ladowanie && firmy.length === 0 && !blad && (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center">
          <Building2 className="w-10 h-10 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500">
            {szukaj || typ ? "Brak firm spełniających kryteria." : "Nie dodano jeszcze żadnej firmy."}
          </p>
        </div>
      )}

      {firmy.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 font-medium text-gray-700">Firma</th>
                <th className="px-4 py-3 font-medium text-gray-700">Handlowiec</th>
                <th className="px-4 py-3 font-medium text-gray-700 text-center">Oddziały</th>
                <th className="px-4 py-3 font-medium text-gray-700 text-center">Lekarze</th>
                <th className="px-4 py-3 font-medium text-gray-700 text-center">Konsultacje</th>
                <th className="px-4 py-3 font-medium text-gray-700 text-right">Obrót</th>
                <th className="px-4 py-3 font-medium text-gray-700 text-center">Notatki</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {firmy.map((f) => (
                <tr key={f._id} onClick={() => setWybrana(f._id)} className="hover:bg-gray-50 cursor-pointer">
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900">{f.name}</div>
                    <div className="text-xs text-gray-400">
                      {TYPY[f.type] ?? f.type}{f.nip ? ` · NIP ${f.nip}` : ""}
                      {!f.isActive && <span className="ml-2 text-red-500">nieaktywna</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{nazwaHandlowca(f.acquiredBy)}</td>
                  <td className="px-4 py-3 text-center text-gray-600">{f.liczbaOddzialow}</td>
                  <td className="px-4 py-3 text-center text-gray-600">{f.liczbaLekarzy}</td>
                  <td className="px-4 py-3 text-center text-gray-600">{f.liczbaKonsultacji}</td>
                  <td className="px-4 py-3 text-right font-medium text-gray-900">{zl(f.obrot)} zł</td>
                  <td className="px-4 py-3 text-center text-gray-500">{f.liczbaNotatek || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {firmy.length > 0 && (
        <p className="text-xs text-gray-400">
          Konsultacje i obrót przypisywane są firmie przez kody rabatowe do niej przypisane.
          Liczone są wyłącznie zamówienia opłacone.
        </p>
      )}
    </div>
  );
}

function Kafelek({ etykieta, wartosc }: { etykieta: string; wartosc: string }) {
  return (
    <div className="bg-white rounded-xl shadow-sm px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-gray-400">{etykieta}</p>
      <p className="text-xl font-semibold text-gray-900 mt-0.5">{wartosc}</p>
    </div>
  );
}

function KartaFirmy({ id, isAdmin, onPowrot }: { id: string; isAdmin: boolean; onPowrot: () => void }) {
  const [dane, setDane] = useState<Szczegoly | null>(null);
  const [ladowanie, setLadowanie] = useState(true);
  const [blad, setBlad] = useState<string | null>(null);
  const [nowaNotatka, setNowaNotatka] = useState("");
  const [zapis, setZapis] = useState(false);

  const pobierz = useCallback(async () => {
    setLadowanie(true); setBlad(null);
    try {
      const res = await fetch(`${API_URL}/api/companies/${id}`, { credentials: "include" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || "Nie udało się pobrać danych firmy.");
      setDane(d);
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się pobrać danych firmy.");
    } finally { setLadowanie(false); }
  }, [id]);

  useEffect(() => { pobierz(); }, [pobierz]);

  const dodajNotatke = async () => {
    const tekst = nowaNotatka.trim();
    if (!tekst) return;
    setZapis(true);
    try {
      const res = await fetch(`${API_URL}/api/companies/${id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text: tekst }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || "Nie udało się dodać notatki.");
      setNowaNotatka("");
      await pobierz();
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się dodać notatki.");
    } finally { setZapis(false); }
  };

  const usunNotatke = async (noteId: string) => {
    if (!confirm("Usunąć tę notatkę?")) return;
    try {
      const res = await fetch(`${API_URL}/api/companies/${id}/notes/${noteId}`, {
        method: "DELETE", credentials: "include",
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || "Nie udało się usunąć notatki.");
      await pobierz();
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się usunąć notatki.");
    }
  };

  if (ladowanie) {
    return <div className="bg-white rounded-xl shadow-sm p-10 flex justify-center"><div className="w-8 h-8 border-2 border-gray-300 border-t-[#064743] rounded-full animate-spin" /></div>;
  }
  if (blad && !dane) {
    return (
      <div className="space-y-4">
        <button onClick={onPowrot} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900"><ChevronLeft className="w-4 h-4" />Wróć do listy</button>
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-4 text-sm">{blad}</div>
      </div>
    );
  }
  if (!dane) return null;

  const { company, oddzialy, lekarze, kody, podsumowanie } = dane;
  const notatki = company.notes ?? [];

  return (
    <div className="space-y-4">
      <button onClick={onPowrot} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
        <ChevronLeft className="w-4 h-4" />Wróć do listy
      </button>

      {blad && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 text-sm flex items-start justify-between gap-3">
          <span>{blad}</span>
          <button onClick={() => setBlad(null)} aria-label="Zamknij komunikat"><X className="w-4 h-4" /></button>
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold text-gray-900">{company.name}</h2>
            <p className="text-sm text-gray-500 mt-1">
              {TYPY[company.type] ?? company.type}
              {company.nip ? ` · NIP ${company.nip}` : ""}
              {company.address ? ` · ${company.address}` : ""}
            </p>
            <p className="text-sm text-gray-500 mt-1">
              Handlowiec: <span className="text-gray-900 font-medium">{nazwaHandlowca(company.acquiredBy)}</span>
            </p>
            {(company.contactPerson || company.email || company.phone) && (
              <p className="text-sm text-gray-500 mt-1">
                Kontakt: {[company.contactPerson, company.email, company.phone].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          {!company.isActive && <span className="px-2 py-1 rounded-full bg-red-100 text-red-700 text-xs font-semibold">nieaktywna</span>}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-5">
          <Metryka ikona={<GitBranch className="w-4 h-4" />} etykieta="Oddziały" wartosc={String(podsumowanie.liczbaOddzialow)} />
          <Metryka ikona={<Users className="w-4 h-4" />} etykieta="Lekarze" wartosc={String(podsumowanie.liczbaLekarzy)} />
          <Metryka ikona={<Receipt className="w-4 h-4" />} etykieta="Konsultacje" wartosc={String(podsumowanie.liczbaKonsultacji)} />
          <Metryka ikona={<Receipt className="w-4 h-4" />} etykieta="Obrót" wartosc={`${zl(podsumowanie.obrot)} zł`} />
        </div>
      </div>

      <Sekcja tytul="Oddziały" pusto="Firma nie ma zarejestrowanych oddziałów.">
        {oddzialy.length > 0 && (
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200"><tr>
              <th className="px-4 py-2 font-medium text-gray-700">Nazwa</th>
              <th className="px-4 py-2 font-medium text-gray-700">Typ</th>
              <th className="px-4 py-2 font-medium text-gray-700">Adres</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {oddzialy.map(o => (
                <tr key={o._id}>
                  <td className="px-4 py-2 text-gray-900">{o.name}{!o.isActive && <span className="ml-2 text-xs text-red-500">nieaktywny</span>}</td>
                  <td className="px-4 py-2 text-gray-600">{TYPY[o.type] ?? o.type}</td>
                  <td className="px-4 py-2 text-gray-600">{o.address || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Sekcja>

      <Sekcja tytul="Lekarze" pusto="Do firmy nie przypisano lekarzy.">
        {lekarze.length > 0 && (
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200"><tr>
              <th className="px-4 py-2 font-medium text-gray-700">Lekarz</th>
              <th className="px-4 py-2 font-medium text-gray-700">Specjalizacje</th>
              <th className="px-4 py-2 font-medium text-gray-700">Status</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {lekarze.map(l => (
                <tr key={l._id}>
                  <td className="px-4 py-2 text-gray-900">{`${l.userId?.firstName ?? ""} ${l.userId?.lastName ?? ""}`.trim() || l.userId?.email || "—"}</td>
                  <td className="px-4 py-2 text-gray-600">{l.specializations?.join(", ") || "—"}</td>
                  <td className="px-4 py-2">{l.isActive ? <span className="text-green-700">aktywny</span> : <span className="text-gray-400">nieaktywny</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Sekcja>

      <Sekcja tytul="Kody rabatowe i ich skuteczność" pusto="Do firmy nie przypisano kodów rabatowych.">
        {kody.length > 0 && (
          <>
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 border-b border-gray-200"><tr>
                <th className="px-4 py-2 font-medium text-gray-700">Kod</th>
                <th className="px-4 py-2 font-medium text-gray-700">Rabat</th>
                <th className="px-4 py-2 font-medium text-gray-700 text-center">Użycia</th>
                <th className="px-4 py-2 font-medium text-gray-700 text-right">Obrót</th>
                <th className="px-4 py-2 font-medium text-gray-700 text-right">Udzielony rabat</th>
                <th className="px-4 py-2 font-medium text-gray-700">Ważny do</th>
              </tr></thead>
              <tbody className="divide-y divide-gray-100">
                {kody.map(k => (
                  <tr key={k._id}>
                    <td className="px-4 py-2 font-mono text-gray-900">
                      {k.code}
                      {!k.isActive && <span className="ml-2 text-xs text-red-500">nieaktywny</span>}
                    </td>
                    <td className="px-4 py-2 text-gray-600">{k.type === "percentage" ? `${k.value}%` : `${zl(k.value)} zł`}</td>
                    <td className="px-4 py-2 text-center text-gray-600">{k.liczbaUzyc}{k.maxUses ? ` / ${k.maxUses}` : ""}</td>
                    <td className="px-4 py-2 text-right font-medium text-gray-900">{zl(k.obrot)} zł</td>
                    <td className="px-4 py-2 text-right text-gray-600">{zl(k.udzieloneRabaty)} zł</td>
                    <td className="px-4 py-2 text-gray-600">{dataPl(k.validUntil)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-4 py-2 text-xs text-gray-400">
              Obrót liczony z zamówień opłaconych, w których użyto danego kodu.
            </p>
          </>
        )}
      </Sekcja>

      <div className="bg-white rounded-xl shadow-sm">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2">
          <StickyNote className="w-4 h-4 text-gray-400" />
          <h3 className="font-medium text-gray-900">Notatki</h3>
          <span className="text-xs text-gray-400">({notatki.length})</span>
        </div>

        <div className="p-6 space-y-4">
          <div className="flex flex-col sm:flex-row gap-2">
            <textarea
              value={nowaNotatka}
              onChange={(e) => setNowaNotatka(e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder="Krótka notatka po rozmowie z klientem…"
              className="flex-1 px-3 py-2 rounded-lg border border-gray-200 text-sm resize-none focus:border-[#064743] focus:ring-1 focus:ring-[#064743] outline-none"
            />
            <button
              onClick={dodajNotatke}
              disabled={zapis || !nowaNotatka.trim()}
              className="self-start inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-[#064743] text-white text-sm font-medium disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />Dodaj
            </button>
          </div>

          {notatki.length === 0 ? (
            <p className="text-sm text-gray-400">Brak notatek.</p>
          ) : (
            <ul className="space-y-3">
              {[...notatki].reverse().map(n => (
                <li key={n._id} className="border border-gray-100 rounded-lg p-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm text-gray-800 whitespace-pre-wrap flex-1">{n.text}</p>
                    <button
                      onClick={() => usunNotatke(n._id)}
                      title="Usuń notatkę"
                      aria-label="Usuń notatkę"
                      className="text-gray-300 hover:text-red-500 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs text-gray-400 mt-2">
                    {`${n.author?.firstName ?? ""} ${n.author?.lastName ?? ""}`.trim() || n.author?.email || "—"}
                    {" · "}{dataGodzPl(n.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {!isAdmin && (
            <p className="text-xs text-gray-400">
              Możesz usuwać wyłącznie własne notatki.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function Metryka({ ikona, etykieta, wartosc }: { ikona: React.ReactNode; etykieta: string; wartosc: string }) {
  return (
    <div className="border border-gray-100 rounded-lg px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-gray-400 flex items-center gap-1">{ikona}{etykieta}</p>
      <p className="text-lg font-semibold text-gray-900 mt-0.5">{wartosc}</p>
    </div>
  );
}

function Sekcja({ tytul, pusto, children }: { tytul: string; pusto: string; children: React.ReactNode }) {
  const maTresc = Array.isArray(children) ? children.some(Boolean) : Boolean(children);
  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-100">
        <h3 className="font-medium text-gray-900">{tytul}</h3>
      </div>
      {maTresc ? <div className="overflow-x-auto">{children}</div> : <p className="px-6 py-5 text-sm text-gray-400">{pusto}</p>}
    </div>
  );
}
