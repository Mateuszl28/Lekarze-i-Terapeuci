"use client";

import { useCallback, useEffect, useState } from "react";
import { History, ChevronLeft, ChevronRight } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

type Wpis = {
  _id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  actor?: { firstName?: string; lastName?: string; email?: string; role?: string } | null;
  changes: { field: string; from: unknown; to: unknown }[];
  createdAt: string;
};

const AKCJE: Record<string, string> = {
  create: "utworzenie", update: "zmiana", delete: "usunięcie",
  assign: "przypisanie", reassign: "przeniesienie",
  status_change: "zmiana statusu", login: "logowanie",
  note_add: "dodanie notatki", note_delete: "usunięcie notatki",
};

const ENCJE: Record<string, string> = {
  Placowka: "Firma", DiscountCode: "Kod rabatowy", Doctor: "Lekarz",
  PatientSubmission: "Zgłoszenie", SalesMember: "Struktura handlowa", User: "Użytkownik",
};

// Akcje o odmiennym ciezarze wyrozniamy kolorem tla znacznika, ale nazwa akcji
// jest zawsze wypisana slownie - kolor nie niesie znaczenia sam z siebie.
const TLO_AKCJI: Record<string, string> = {
  create: "bg-green-50 text-green-700",
  delete: "bg-red-50 text-red-700",
  note_delete: "bg-red-50 text-red-700",
  assign: "bg-amber-50 text-amber-700",
  reassign: "bg-amber-50 text-amber-700",
};

const dataGodzPl = (iso: string) =>
  new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });

const wartosc = (v: unknown) => {
  if (v === null || v === undefined || v === "") return "—";
  return String(v);
};

export default function AdminActivity() {
  const [wpisy, setWpisy] = useState<Wpis[]>([]);
  const [ladowanie, setLadowanie] = useState(true);
  const [blad, setBlad] = useState<string | null>(null);
  const [strona, setStrona] = useState(1);
  const [razem, setRazem] = useState(0);
  const [naStrone] = useState(50);
  const [typEncji, setTypEncji] = useState("");
  const [akcja, setAkcja] = useState("");

  const pobierz = useCallback(async () => {
    setLadowanie(true); setBlad(null);
    try {
      const p = new URLSearchParams({ page: String(strona), limit: String(naStrone) });
      if (typEncji) p.set("entityType", typEncji);
      if (akcja) p.set("action", akcja);
      const res = await fetch(`${API_URL}/api/activity?${p}`, { credentials: "include" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || "Nie udało się pobrać historii aktywności.");
      setWpisy(d.activity ?? []);
      setRazem(d.total ?? 0);
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się pobrać historii aktywności.");
    } finally { setLadowanie(false); }
  }, [strona, naStrone, typEncji, akcja]);

  useEffect(() => { pobierz(); }, [pobierz]);
  useEffect(() => { setStrona(1); }, [typEncji, akcja]);

  const stron = Math.max(Math.ceil(razem / naStrone), 1);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select value={typEncji} onChange={(e) => setTypEncji(e.target.value)} className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
          <option value="">Wszystkie obszary</option>
          {Object.entries(ENCJE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={akcja} onChange={(e) => setAkcja(e.target.value)} className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
          <option value="">Wszystkie działania</option>
          {Object.entries(AKCJE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <span className="text-sm text-gray-400">{razem} {razem === 1 ? "wpis" : "wpisów"}</span>
        {ladowanie && <div className="w-5 h-5 border-2 border-gray-300 border-t-[#064743] rounded-full animate-spin" />}
      </div>

      {blad && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-4 text-sm">{blad}</div>}

      {!ladowanie && wpisy.length === 0 && !blad && (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center">
          <History className="w-10 h-10 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500">Brak zarejestrowanych działań w wybranym zakresie.</p>
        </div>
      )}

      {wpisy.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 font-medium text-gray-700">Kiedy</th>
                <th className="px-4 py-3 font-medium text-gray-700">Kto</th>
                <th className="px-4 py-3 font-medium text-gray-700">Działanie</th>
                <th className="px-4 py-3 font-medium text-gray-700">Czego dotyczy</th>
                <th className="px-4 py-3 font-medium text-gray-700">Zmiany</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {wpisy.map(w => {
                const kto = w.actor
                  ? `${w.actor.firstName ?? ""} ${w.actor.lastName ?? ""}`.trim() || w.actor.email
                  : w.actorEmail;
                return (
                  <tr key={w._id} className="align-top">
                    <td className="px-4 py-3 text-gray-500 whitespace-nowrap" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {dataGodzPl(w.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      {/* Migawka adresu zapisana przy zdarzeniu - wpis pozostaje
                          czytelny takze po usunieciu konta autora. */}
                      <div className="text-gray-900">{kto || "—"}</div>
                      <div className="text-xs text-gray-400">{w.actor?.role ?? w.actorRole ?? ""}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${TLO_AKCJI[w.action] ?? "bg-gray-100 text-gray-700"}`}>
                        {AKCJE[w.action] ?? w.action}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-gray-900">{w.entityLabel || "—"}</div>
                      <div className="text-xs text-gray-400">{ENCJE[w.entityType] ?? w.entityType}</div>
                    </td>
                    <td className="px-4 py-3">
                      {w.changes?.length ? (
                        <ul className="space-y-0.5">
                          {w.changes.map((z, i) => (
                            <li key={i} className="text-xs text-gray-600">
                              <span className="text-gray-400">{z.field}:</span>{" "}
                              <span className="line-through text-gray-400">{wartosc(z.from)}</span>{" → "}
                              <span className="text-gray-900">{wartosc(z.to)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : <span className="text-xs text-gray-400">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {stron > 1 && (
        <div className="flex items-center justify-between">
          <button
            onClick={() => setStrona(s => Math.max(s - 1, 1))}
            disabled={strona <= 1}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-200 text-sm disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />Poprzednia
          </button>
          <span className="text-sm text-gray-500">Strona {strona} z {stron}</span>
          <button
            onClick={() => setStrona(s => Math.min(s + 1, stron))}
            disabled={strona >= stron}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-200 text-sm disabled:opacity-40"
          >
            Następna<ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      <p className="text-xs text-gray-400">
        Treść notatek lekarskich nie jest zapisywana w historii — widoczny jest wyłącznie
        fakt jej dodania. Zgłoszenia oznaczane są numerem zamówienia, nigdy danymi pacjenta.
      </p>
    </div>
  );
}
