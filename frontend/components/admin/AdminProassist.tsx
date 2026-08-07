"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, CheckCircle2, AlertTriangle, Clock } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

// Widok zaleglosci integracji z ProAssist. Powstal dlatego, ze nieudana wysylka
// wizyty konczyla sie wpisem w logu kontenera i niczym wiecej - pacjent mial
// oplacona wizyte, ktorej w ProAssist nie bylo, i nikt sie o tym nie dowiadywal.

type Zgloszenie = {
  id: string;
  orderNumber: string | null;
  submissionType: string;
  status: string;
  paidAt: string | null;
  appointmentDate: string | null;
  appointmentTime: string | null;
  doctorName: string | null;
  syncStatus: "pending" | "failed";
  attempts: number;
  lastError: string | null;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
};

type Odpowiedz = {
  integracjaSkonfigurowana: boolean;
  oczekujace: number;
  bledy: number;
  zgloszenia: Zgloszenie[];
};

const TYPY: Record<string, string> = {
  prescription: "e-Recepta",
  consultation: "Konsultacja",
  treatment_continuation: "Kontynuacja leczenia",
  medical_leave: "Zwolnienie lekarskie",
};

const dataGodzPl = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pl-PL", {
        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
      })
    : "—";

export default function AdminProassist() {
  const [dane, setDane] = useState<Odpowiedz | null>(null);
  const [ladowanie, setLadowanie] = useState(true);
  const [blad, setBlad] = useState<string | null>(null);
  const [wysylane, setWysylane] = useState<string | null>(null);
  const [komunikat, setKomunikat] = useState<{ id: string; tekst: string; ok: boolean } | null>(null);

  const pobierz = useCallback(async () => {
    setLadowanie(true); setBlad(null);
    try {
      const res = await fetch(`${API_URL}/api/patient/proassist/queue`, { credentials: "include" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || "Nie udało się pobrać stanu integracji.");
      setDane(d.data);
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się pobrać stanu integracji.");
    } finally { setLadowanie(false); }
  }, []);

  useEffect(() => { pobierz(); }, [pobierz]);

  const wyslijPonownie = async (id: string) => {
    setWysylane(id); setKomunikat(null);
    try {
      const res = await fetch(`${API_URL}/api/patient/submissions/${id}/proassist-sync`, {
        method: "POST",
        credentials: "include",
      });
      const d = await res.json();
      setKomunikat({ id, tekst: d.message || (res.ok ? "Wysłano." : "Wysyłka nieudana."), ok: res.ok });
      if (res.ok) await pobierz();
    } catch {
      setKomunikat({ id, tekst: "Nie udało się połączyć z serwerem.", ok: false });
    } finally { setWysylane(null); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-medium text-gray-900">Synchronizacja z ProAssist</h2>
        <button
          onClick={pobierz}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-sm hover:bg-gray-50"
        >
          <RefreshCw className={`w-4 h-4 ${ladowanie ? "animate-spin" : ""}`} />Odśwież
        </button>
      </div>

      {dane && !dane.integracjaSkonfigurowana && (
        <div className="flex items-start gap-2 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg p-4 text-sm">
          <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <span>
            <strong>Integracja nie jest skonfigurowana.</strong> Brakuje zmiennych{" "}
            <code className="bg-amber-100 px-1 rounded">PROASSIST_USERNAME</code> i{" "}
            <code className="bg-amber-100 px-1 rounded">PROASSIST_API_KEY</code> po stronie serwera.
            Wizyty są odkładane w kolejce i zostaną wysłane automatycznie po uzupełnieniu kluczy —
            żadne zgłoszenie nie przepada.
          </span>
        </div>
      )}

      {blad && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-4 text-sm">{blad}</div>}

      {dane && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white rounded-xl shadow-sm p-5 flex items-center gap-3">
            <Clock className="w-8 h-8 text-yellow-500" />
            <div>
              <p className="text-2xl font-bold text-yellow-600">{dane.oczekujace}</p>
              <p className="text-sm text-gray-500">czeka na wysyłkę</p>
            </div>
          </div>
          <div className="bg-white rounded-xl shadow-sm p-5 flex items-center gap-3">
            <AlertTriangle className="w-8 h-8 text-red-500" />
            <div>
              <p className="text-2xl font-bold text-red-600">{dane.bledy}</p>
              <p className="text-sm text-gray-500">wymaga reakcji (wyczerpane próby)</p>
            </div>
          </div>
        </div>
      )}

      {dane && dane.zgloszenia.length === 0 && !ladowanie && (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center">
          <CheckCircle2 className="w-10 h-10 text-green-400 mx-auto mb-3" />
          <p className="text-gray-500">Wszystkie opłacone zgłoszenia mają wizytę w ProAssist.</p>
        </div>
      )}

      {dane && dane.zgloszenia.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 font-medium text-gray-700">Zamówienie</th>
                <th className="px-4 py-3 font-medium text-gray-700">Typ</th>
                <th className="px-4 py-3 font-medium text-gray-700">Termin</th>
                <th className="px-4 py-3 font-medium text-gray-700">Lekarz</th>
                <th className="px-4 py-3 font-medium text-gray-700">Stan</th>
                <th className="px-4 py-3 font-medium text-gray-700">Przyczyna</th>
                <th className="px-4 py-3 font-medium text-gray-700">Akcje</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {dane.zgloszenia.map(z => (
                <tr key={z.id} className="align-top">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="text-gray-900">{z.orderNumber || z.id}</div>
                    <div className="text-xs text-gray-400">opłacone {dataGodzPl(z.paidAt)}</div>
                  </td>
                  <td className="px-4 py-3 text-gray-700">{TYPY[z.submissionType] ?? z.submissionType}</td>
                  <td className="px-4 py-3 text-gray-700 whitespace-nowrap">
                    {z.appointmentDate
                      ? `${new Date(z.appointmentDate).toLocaleDateString("pl-PL")} ${z.appointmentTime ?? ""}`
                      : "—"}
                  </td>
                  <td className="px-4 py-3 text-gray-700">
                    {z.doctorName || <span className="text-red-600">nieprzypisany</span>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                      z.syncStatus === "failed" ? "bg-red-50 text-red-700" : "bg-yellow-50 text-yellow-700"
                    }`}>
                      {z.syncStatus === "failed" ? "wymaga reakcji" : "w kolejce"}
                    </span>
                    <div className="text-xs text-gray-400 mt-1">
                      prób: {z.attempts}
                      {z.nextAttemptAt && <> · następna {dataGodzPl(z.nextAttemptAt)}</>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-600 max-w-xs">{z.lastError || "—"}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <button
                      onClick={() => wyslijPonownie(z.id)}
                      disabled={wysylane === z.id}
                      className="px-3 py-1.5 rounded-lg bg-[#064743] text-white text-xs font-medium disabled:opacity-50"
                    >
                      {wysylane === z.id ? "Wysyłanie…" : "Wyślij ponownie"}
                    </button>
                    {komunikat?.id === z.id && (
                      <div className={`text-xs mt-1 ${komunikat.ok ? "text-green-700" : "text-red-700"}`}>
                        {komunikat.tekst}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-gray-400">
        Do ProAssist trafiają wyłącznie zgłoszenia opłacone. Nieudana wysyłka jest ponawiana
        automatycznie w rosnących odstępach (do 8 prób w ciągu doby); po ich wyczerpaniu
        zgłoszenie czeka tutaj na usunięcie przyczyny i ręczne wysłanie.
      </p>
    </div>
  );
}
