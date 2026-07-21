"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  paymentStatusMeta,
  formatAmount,
  PAYMENT_FILTER_PRESETS,
} from "@/app/utils/paymentStatus";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

interface SubmissionItem {
  id: string;
  orderNumber: string | null;
  submissionType: string;
  status: string;
  submittedAt: string;
  isRead: boolean;
  patient: { firstName: string; lastName: string; pesel: string; email?: string; phone?: string };
  medicinesCount: number;
  appointmentDate: string | null;
  appointmentTime: string | null;
  consultationMethod: string | null;
  specialization: string | null;
  assignedAdminId?: string;
  referralToPool?: boolean;
  paymentStatus: string;
  paidAt: string | null;
  baseAmount: number | null;
  discountAmount: number | null;
  finalAmount: number | null;
  discountCode: string | null;
  isTestTransaction: boolean;
  paymentFailureReason: string | null;
}

interface DoctorData {
  userId: { _id: string; firstName: string; lastName: string } | string;
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "—";

  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);

  // Data w przyszlosci - pokazujemy konkretny termin zamiast "-500 min temu".
  // Zdarza sie przy roznicy zegarow miedzy serwerem a przegladarka.
  if (diffMin < 0) {
    return d.toLocaleString("pl-PL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  if (diffMin < 1) return "przed chwilą";
  if (diffMin < 60) return `${diffMin} min temu`;

  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH} godz temu`;

  return d.toLocaleString("pl-PL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function getStatusBadgeBg(status: string): string {
  switch (status) {
    case "pending": return "bg-yellow-100 text-yellow-800";
    case "reviewed": return "bg-blue-100 text-blue-800";
    case "completed": return "bg-green-100 text-green-800";
    case "cancelled": return "bg-red-100 text-red-800";
    default: return "bg-gray-100 text-gray-800";
  }
}

function getStatusLabel(status: string): string {
  switch (status) {
    case "pending": return "Oczekujące";
    case "reviewed": return "Przeglądane";
    case "completed": return "Zakończone";
    case "cancelled": return "Anulowane";
    default: return status;
  }
}

export default function AdminAllSubmissions() {
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [doctors, setDoctors] = useState<DoctorData[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [reassignTargetId, setReassignTargetId] = useState<string | null>(null);
  // Domyslnie pokazujemy wylacznie transakcje zakonczone sukcesem - to jest
  // pierwszy widok, ktory ma zobaczyc handlowiec.
  const [paymentPreset, setPaymentPreset] = useState("paid");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [testMode, setTestMode] = useState<"hide" | "include" | "only">("hide");

  const fetchSubmissions = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (statusFilter) params.set("status", statusFilter);

      const preset = PAYMENT_FILTER_PRESETS.find(p => p.key === paymentPreset);
      if (preset?.value) params.set("paymentStatus", preset.value);

      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (testMode === "include") params.set("includeTest", "true");
      if (testMode === "only") params.set("includeTest", "only");

      const res = await fetch(`${API_URL}/api/patient/submissions?${params.toString()}`, { credentials: "include" });
      const data = await res.json();
      if (data.success) setSubmissions(data.data.submissions);
    } catch (err) { console.error(err); }
  }, [statusFilter, paymentPreset, dateFrom, dateTo, testMode]);

  const fetchDoctors = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/doctor`, { credentials: "include" });
      const data = await res.json();
      if (data.success) setDoctors(data.data);
    } catch (err) { console.error(err); }
  }, []);

  useEffect(() => { setLoading(true); fetchSubmissions().finally(() => setLoading(false)); }, [fetchSubmissions]);
  useEffect(() => { fetchDoctors(); }, [fetchDoctors]);

  const getDoctorName = (assignedAdminId?: string) => {
    if (!assignedAdminId) return "Nieprzypisany";
    const doc = doctors.find(d => {
      const uid = typeof d.userId === "object" ? d.userId._id : d.userId;
      return uid === assignedAdminId;
    });
    if (!doc) return assignedAdminId.slice(-6);
    return typeof doc.userId === "object" ? `${doc.userId.firstName} ${doc.userId.lastName}` : doc.userId;
  };

  const handleReassign = async (submissionId: string, newDoctorUserId: string) => {
    try {
      const res = await fetch(`${API_URL}/api/doctor/reassign-submission`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ submissionId, newDoctorUserId }),
      });
      const data = await res.json();
      if (data.success) {
        alert("Zgłoszenie przeniesione");
        fetchSubmissions();
      } else alert(data.message || "Błąd");
    } catch { alert("Błąd sieci"); }
    finally { setReassignTargetId(null); }
  };

  if (loading) return <div className="flex justify-center py-16"><div className="w-8 h-8 border-4 border-[#DAE9E6] border-t-[#064743] rounded-full animate-spin" /></div>;

  return (
    <div className="space-y-4">
      {/* Szybkie przelaczniki statusu platnosci - najczestsza operacja handlowca. */}
      <div className="flex flex-wrap items-center gap-2">
        {PAYMENT_FILTER_PRESETS.map(preset => (
          <button
            key={preset.key}
            onClick={() => setPaymentPreset(preset.key)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition ${
              paymentPreset === preset.key
                ? "bg-[#064743] text-white border-[#064743]"
                : "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 bg-white rounded-xl shadow-sm p-3">
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm">
          <option value="">Wszystkie statusy zgłoszeń</option>
          <option value="pending">Oczekujące</option>
          <option value="reviewed">Przeglądane</option>
          <option value="completed">Zakończone</option>
          <option value="cancelled">Anulowane</option>
        </select>

        <div className="flex items-center gap-2">
          <label className="text-xs text-gray-500">Od</label>
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="px-2 py-1.5 rounded-lg border border-gray-200 text-sm" />
          <label className="text-xs text-gray-500">Do</label>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="px-2 py-1.5 rounded-lg border border-gray-200 text-sm" />
          <button
            onClick={() => { const t = new Date().toISOString().slice(0, 10); setDateFrom(t); setDateTo(t); }}
            className="text-xs text-[#064743] hover:underline"
          >
            Dzisiaj
          </button>
          {(dateFrom || dateTo) && (
            <button onClick={() => { setDateFrom(""); setDateTo(""); }} className="text-xs text-gray-400 hover:underline">
              Wyczyść
            </button>
          )}
        </div>

        <select
          value={testMode}
          onChange={(e) => setTestMode(e.target.value as "hide" | "include" | "only")}
          className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm"
        >
          <option value="hide">Bez transakcji testowych</option>
          <option value="include">Łącznie z testowymi</option>
          <option value="only">Tylko testowe</option>
        </select>

        <span className="text-xs text-gray-400 ml-auto">{submissions.length} pozycji</span>
      </div>

      {submissions.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center"><p className="text-gray-500">Brak zgłoszeń.</p></div>
      ) : (
        <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 font-medium text-gray-700">Nr zamówienia</th>
                <th className="px-4 py-3 font-medium text-gray-700">Pacjent</th>
                <th className="px-4 py-3 font-medium text-gray-700">Płatność</th>
                <th className="px-4 py-3 font-medium text-gray-700">Kwota</th>
                <th className="px-4 py-3 font-medium text-gray-700">Typ</th>
                <th className="px-4 py-3 font-medium text-gray-700">Lekarz</th>
                <th className="px-4 py-3 font-medium text-gray-700">Status</th>
                <th className="px-4 py-3 font-medium text-gray-700">Data</th>
                <th className="px-4 py-3 font-medium text-gray-700">Przenieś</th>
                <th className="px-4 py-3 font-medium text-gray-700">Szczegóły</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {submissions.map((sub) => {
                const isFinished = sub.status === "completed" || sub.status === "cancelled";
                const pay = paymentStatusMeta(sub.paymentStatus);
                return (
                  <tr key={sub.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-medium text-gray-900">{sub.orderNumber || "—"}</div>
                      {sub.isTestTransaction && (
                        <span className="inline-flex items-center px-1.5 py-0.5 mt-1 rounded text-[10px] font-semibold bg-slate-200 text-slate-700">
                          TEST
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{sub.patient?.firstName || "—"} {sub.patient?.lastName || ""}</div>
                      <div className="text-xs text-gray-500">{sub.patient?.pesel || "—"}</div>
                      <div className="text-xs text-gray-400">{sub.specialization || "—"}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        title={pay.description}
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border ${pay.badge}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${pay.dot}`} />
                        {pay.label}
                      </span>
                      {sub.paymentFailureReason && (
                        <div className="text-[11px] text-red-600 mt-1 max-w-[180px] truncate" title={sub.paymentFailureReason}>
                          {sub.paymentFailureReason}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-gray-900">{formatAmount(sub.finalAmount)}</div>
                      {!!sub.discountAmount && sub.discountAmount > 0 && (
                        <div className="text-[11px] text-gray-500">
                          <span className="line-through">{formatAmount(sub.baseAmount)}</span>
                          {sub.discountCode && <span className="ml-1 text-green-700">{sub.discountCode}</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${sub.submissionType === "medical_leave" ? "bg-indigo-100 text-indigo-800" : "bg-blue-100 text-blue-800"}`}>
                        {sub.submissionType === "medical_leave" ? "L4" : "Kons."}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-700">{getDoctorName(sub.assignedAdminId)}</td>
                    <td className="px-4 py-3"><span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${getStatusBadgeBg(sub.status)}`}>{getStatusLabel(sub.status)}</span></td>
                    <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">{formatDate(sub.submittedAt)}</td>
                    <td className="px-4 py-3">
                      {isFinished ? (
                        <span className="text-xs text-gray-300">—</span>
                      ) : reassignTargetId === sub.id ? (
                        <div className="flex items-center gap-1">
                          <select
                            defaultValue=""
                            onChange={(e) => { if (e.target.value) handleReassign(sub.id, e.target.value); }}
                            className="text-xs border rounded px-1 py-0.5"
                          >
                            <option value="">Wybierz</option>
                            {doctors.filter(d => {
                              const duid = typeof d.userId === "object" ? d.userId._id : d.userId;
                              return duid !== sub.assignedAdminId;
                            }).map(d => {
                              const duid = typeof d.userId === "object" ? d.userId._id : d.userId;
                              const dname = typeof d.userId === "object" ? `${d.userId.firstName} ${d.userId.lastName}` : duid;
                              return <option key={duid} value={duid}>{dname}</option>;
                            })}
                            <option value="pool">→ Koszyk ogólny</option>
                          </select>
                          <button onClick={() => setReassignTargetId(null)} className="text-xs text-gray-400">✕</button>
                        </div>
                      ) : (
                        <button onClick={() => setReassignTargetId(sub.id)} className="text-xs text-blue-600 hover:underline">Przenieś</button>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/admin/submissions/${sub.id}`} className="text-blue-600 hover:underline text-xs font-medium">Szczegóły →</Link>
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