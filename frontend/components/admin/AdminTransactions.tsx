"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Loader2, Download, RefreshCw } from "lucide-react";
import {
  paymentStatusMeta,
  formatAmount,
  PAYMENT_FILTER_PRESETS,
} from "@/app/utils/paymentStatus";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

interface TransactionRow {
  id: string;
  orderNumber: string | null;
  submittedAt: string;
  paidAt: string | null;
  patient: { firstName: string; lastName: string; email?: string };
  serviceType: string | null;
  submissionType: string;
  paymentStatus: string;
  baseAmount: number | null;
  discountAmount: number | null;
  finalAmount: number | null;
  discountCode: string | null;
  isTestTransaction: boolean;
  paymentFailureReason: string | null;
  paymentProvider: string | null;
}

interface Summary {
  paidCount: number;
  revenue: number;
  discountsGranted: number;
  unfinishedCount: number;
  lostAmount: number;
  pendingCount: number;
  refundedAmount: number;
  all: number;
}

const todayWarsaw = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const formatDateTime = (iso: string | null) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Warsaw",
  });
};

export default function AdminTransactions() {
  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Domyslnie wylacznie transakcje zakonczone sukcesem - wymaganie klienta
  // dotyczace pierwszego widoku.
  const [preset, setPreset] = useState("paid");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [testMode, setTestMode] = useState<"hide" | "include" | "only">("hide");
  const [search, setSearch] = useState("");

  const buildParams = useCallback(() => {
    const params = new URLSearchParams();
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    if (testMode === "include") params.set("includeTest", "true");
    if (testMode === "only") params.set("includeTest", "only");
    return params;
  }, [dateFrom, dateTo, testMode]);

  const fetchAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const listParams = buildParams();
      listParams.set("limit", "200");
      const selected = PAYMENT_FILTER_PRESETS.find(p => p.key === preset);
      if (selected?.value) listParams.set("paymentStatus", selected.value);
      if (search.trim()) listParams.set("search", search.trim());

      // Podsumowanie celowo BEZ filtra statusu - kafelki maja pokazywac obraz
      // calego okresu, a nie tylko aktualnie wybranej kategorii.
      const [listRes, sumRes] = await Promise.all([
        fetch(`${API_URL}/api/patient/submissions?${listParams.toString()}`, { credentials: "include" }),
        fetch(`${API_URL}/api/patient/transactions-summary?${buildParams().toString()}`, { credentials: "include" }),
      ]);

      const listData = await listRes.json();
      if (listData.success) setRows(listData.data.submissions);

      const sumData = await sumRes.json();
      if (sumData.success) setSummary(sumData.data.totals);
    } catch (err) {
      console.error("Nie udało się pobrać transakcji", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [buildParams, preset, search]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const setToday = () => { const t = todayWarsaw(); setDateFrom(t); setDateTo(t); };
  const setLastDays = (days: number) => {
    const to = new Date();
    const from = new Date(to.getTime() - days * 86400000);
    const fmt = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    setDateFrom(fmt(from)); setDateTo(fmt(to));
  };

  // Eksport tego, co aktualnie widac na ekranie - bez ponownego odpytywania,
  // zeby plik zgadzal sie z tym, co handlowiec ma przed soba.
  const exportCsv = () => {
    const header = ["Numer zamowienia", "Data zlozenia", "Data oplacenia", "Pacjent", "E-mail", "Usluga", "Status platnosci", "Cena bazowa", "Rabat", "Do zaplaty", "Kod rabatowy", "Testowa"];
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = rows.map(r => [
      r.orderNumber, formatDateTime(r.submittedAt), formatDateTime(r.paidAt),
      `${r.patient?.firstName ?? ""} ${r.patient?.lastName ?? ""}`.trim(),
      r.patient?.email, r.serviceType, paymentStatusMeta(r.paymentStatus).label,
      r.baseAmount != null ? (r.baseAmount / 100).toFixed(2) : "",
      r.discountAmount ? (r.discountAmount / 100).toFixed(2) : "",
      r.finalAmount != null ? (r.finalAmount / 100).toFixed(2) : "",
      r.discountCode, r.isTestTransaction ? "tak" : "nie",
    ].map(escape).join(";"));

    // BOM, zeby Excel poprawnie odczytal polskie znaki.
    const blob = new Blob(["﻿" + [header.map(escape).join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `transakcje-${dateFrom || "wszystkie"}_${dateTo || ""}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (loading) {
    return <div className="flex items-center justify-center p-12"><Loader2 className="w-8 h-8 animate-spin text-[#064743]" /></div>;
  }

  const tiles = summary ? [
    { label: "Przychód", value: formatAmount(summary.revenue), hint: `${summary.paidCount} opłaconych`, accent: "text-green-700" },
    { label: "Nieukończone", value: formatAmount(summary.lostAmount), hint: `${summary.unfinishedCount} transakcji`, accent: "text-orange-700" },
    { label: "Oczekujące", value: String(summary.pendingCount), hint: "czekają na płatność", accent: "text-amber-700" },
    { label: "Udzielone rabaty", value: formatAmount(summary.discountsGranted), hint: "w opłaconych", accent: "text-slate-700" },
  ] : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3 bg-white p-5 rounded-xl shadow-sm">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Transakcje</h2>
          <p className="text-sm text-gray-500 mt-1">Wszystkie płatności z podziałem na statusy</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchAll} disabled={refreshing} className="flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            Odśwież
          </button>
          <button onClick={exportCsv} disabled={!rows.length} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#064743] text-white text-sm font-medium hover:bg-[#147A60] disabled:opacity-50">
            <Download className="w-4 h-4" />
            Eksport CSV
          </button>
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {tiles.map(t => (
            <div key={t.label} className="bg-white rounded-xl shadow-sm p-4">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t.label}</p>
              <p className={`text-2xl font-bold mt-1 ${t.accent}`}>{t.value}</p>
              <p className="text-xs text-gray-400 mt-0.5">{t.hint}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {PAYMENT_FILTER_PRESETS.map(p => (
          <button
            key={p.key}
            onClick={() => setPreset(p.key)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition ${
              preset === p.key ? "bg-[#064743] text-white border-[#064743]" : "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 bg-white rounded-xl shadow-sm p-3">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Szukaj: numer zamówienia, nazwisko, PESEL"
          className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm min-w-[260px] focus:border-[#064743] focus:ring-1 focus:ring-[#064743] outline-none"
        />
        <div className="flex items-center gap-2">
          <label className="text-xs text-gray-500">Od</label>
          <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="px-2 py-1.5 rounded-lg border border-gray-200 text-sm" />
          <label className="text-xs text-gray-500">Do</label>
          <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="px-2 py-1.5 rounded-lg border border-gray-200 text-sm" />
        </div>
        <div className="flex items-center gap-1">
          <button onClick={setToday} className="text-xs px-2 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50">Dzisiaj</button>
          <button onClick={() => setLastDays(7)} className="text-xs px-2 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50">7 dni</button>
          <button onClick={() => setLastDays(30)} className="text-xs px-2 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50">30 dni</button>
          {(dateFrom || dateTo) && (
            <button onClick={() => { setDateFrom(""); setDateTo(""); }} className="text-xs px-2 py-1 text-gray-400 hover:underline">Wyczyść</button>
          )}
        </div>
        <select value={testMode} onChange={e => setTestMode(e.target.value as "hide" | "include" | "only")} className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm">
          <option value="hide">Bez testowych</option>
          <option value="include">Łącznie z testowymi</option>
          <option value="only">Tylko testowe</option>
        </select>
        <span className="text-xs text-gray-400 ml-auto">{rows.length} pozycji</span>
      </div>

      {rows.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-12 text-center">
          <p className="text-gray-500">Brak transakcji spełniających wybrane kryteria.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase font-semibold text-gray-600">
              <tr>
                <th className="px-4 py-3">Nr zamówienia</th>
                <th className="px-4 py-3">Data</th>
                <th className="px-4 py-3">Pacjent</th>
                <th className="px-4 py-3">Usługa</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Kwota</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(r => {
                const pay = paymentStatusMeta(r.paymentStatus);
                return (
                  <tr key={r.id} className="hover:bg-gray-50/60">
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-semibold text-gray-900">{r.orderNumber || "—"}</div>
                      {r.isTestTransaction && (
                        <span className="inline-flex items-center px-1.5 py-0.5 mt-1 rounded text-[10px] font-semibold bg-slate-200 text-slate-700">TEST</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">
                      <div>{formatDateTime(r.submittedAt)}</div>
                      {r.paidAt && <div className="text-green-700">opł. {formatDateTime(r.paidAt)}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{r.patient?.firstName} {r.patient?.lastName}</div>
                      <div className="text-xs text-gray-500">{r.patient?.email || "—"}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600">{r.serviceType || "—"}</td>
                    <td className="px-4 py-3">
                      <span title={pay.description} className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border ${pay.badge}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${pay.dot}`} />
                        {pay.label}
                      </span>
                      {r.paymentFailureReason && (
                        <div className="text-[11px] text-red-600 mt-1 max-w-[200px] truncate" title={r.paymentFailureReason}>{r.paymentFailureReason}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="font-semibold text-gray-900">{formatAmount(r.finalAmount)}</div>
                      {!!r.discountAmount && r.discountAmount > 0 && (
                        <div className="text-[11px] text-gray-500">
                          <span className="line-through">{formatAmount(r.baseAmount)}</span>
                          {r.discountCode && <span className="ml-1 text-green-700">{r.discountCode}</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/admin/submissions/${r.id}`} className="text-xs text-blue-600 hover:underline font-medium">Szczegóły →</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
