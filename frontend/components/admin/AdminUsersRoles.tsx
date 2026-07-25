"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Search, ShieldCheck, Loader2, X } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

type Rola = "administrator" | "sales" | "doctor" | "user";

type Uzytkownik = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  role: Rola;
  createdAt?: string;
};

// Etykiety i kolory ról – spójne z opisem uprawnień w modelu User.
const ROLE: Record<Rola, { label: string; chip: string }> = {
  administrator: { label: "Administrator", chip: "bg-purple-50 text-purple-700 border border-purple-100" },
  sales: { label: "Handlowiec", chip: "bg-blue-50 text-blue-700 border border-blue-100" },
  doctor: { label: "Lekarz", chip: "bg-emerald-50 text-emerald-700 border border-emerald-100" },
  user: { label: "Pacjent / Użytkownik", chip: "bg-slate-50 text-slate-600 border border-slate-200" },
};

const ROLE_KEYS: Rola[] = ["administrator", "sales", "doctor", "user"];

const dataPl = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";

export default function AdminUsersRoles({ currentUserId }: { currentUserId?: string }) {
  const [users, setUsers] = useState<Uzytkownik[]>([]);
  const [ladowanie, setLadowanie] = useState(true);
  const [blad, setBlad] = useState<string | null>(null);
  const [szukaj, setSzukaj] = useState("");
  const [filtrRoli, setFiltrRoli] = useState<"" | Rola>("");
  const [zapisywanyId, setZapisywanyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const pobierz = useCallback(async () => {
    setLadowanie(true); setBlad(null);
    try {
      const p = new URLSearchParams();
      if (szukaj.trim()) p.set("search", szukaj.trim());
      if (filtrRoli) p.set("role", filtrRoli);
      const res = await fetch(`${API_URL}/api/auth/users?${p}`, { credentials: "include" });
      const d = await res.json();
      if (!res.ok || d.success === false) throw new Error(d.message || "Nie udało się pobrać użytkowników.");
      setUsers(d.data?.users ?? []);
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się pobrać użytkowników.");
    } finally { setLadowanie(false); }
  }, [szukaj, filtrRoli]);

  useEffect(() => {
    const t = setTimeout(pobierz, 300);
    return () => clearTimeout(t);
  }, [pobierz]);

  const resetHaslo = async (u: Uzytkownik) => {
    const nowe = window.prompt(`Nowe hasło dla ${u.firstName} ${u.lastName} (${u.email}):`, "");
    if (nowe == null) return;
    if (nowe.trim().length < 8) { setBlad("Hasło musi mieć co najmniej 8 znaków."); return; }
    setZapisywanyId(u.id); setBlad(null);
    try {
      const res = await fetch(`${API_URL}/api/auth/users/${u.id}/password`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ newPassword: nowe }),
      });
      const d = await res.json();
      if (!res.ok || d.success === false) throw new Error(d.message || "Nie udało się zresetować hasła.");
      setNotice(`Zresetowano hasło konta ${u.email}.`);
      setTimeout(() => setNotice(null), 4000);
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się zresetować hasła.");
    } finally { setZapisywanyId(null); }
  };

  const zmienRole = async (u: Uzytkownik, nowa: Rola) => {
    if (nowa === u.role) return;
    const etyk = ROLE[nowa].label;
    if (!confirm(`Nadać rolę „${etyk}" użytkownikowi ${u.firstName} ${u.lastName}?`)) return;
    setZapisywanyId(u.id); setBlad(null);
    try {
      const res = await fetch(`${API_URL}/api/auth/users/${u.id}/role`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ role: nowa }),
      });
      const d = await res.json();
      if (!res.ok || d.success === false) throw new Error(d.message || "Nie udało się zmienić roli.");
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, role: nowa } : x)));
      setNotice(`Nadano rolę „${etyk}" użytkownikowi ${u.firstName} ${u.lastName}.`);
      setTimeout(() => setNotice(null), 4000);
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się zmienić roli.");
    } finally { setZapisywanyId(null); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 bg-white rounded-xl shadow-sm p-4 border border-gray-100">
        <div className="w-9 h-9 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center flex-shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Użytkownicy i role</h3>
          <p className="text-sm text-gray-500">Role nadaje wyłącznie administrator. Zmiana roli jest zapisywana w historii aktywności.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={szukaj}
            onChange={(e) => setSzukaj(e.target.value)}
            placeholder="Szukaj po imieniu, nazwisku, e-mailu lub telefonie…"
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-gray-200 text-sm focus:border-[#064743] focus:ring-1 focus:ring-[#064743] outline-none"
          />
        </div>
        <select value={filtrRoli} onChange={(e) => setFiltrRoli(e.target.value as "" | Rola)} className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
          <option value="">Wszystkie role</option>
          {ROLE_KEYS.map((r) => <option key={r} value={r}>{ROLE[r].label}</option>)}
        </select>
        {ladowanie && <Loader2 className="w-5 h-5 text-[#064743] animate-spin" />}
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg p-3 text-sm flex items-start justify-between gap-3">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} aria-label="Zamknij komunikat"><X className="w-4 h-4" /></button>
        </div>
      )}
      {blad && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-4 text-sm">{blad}</div>}

      {!ladowanie && users.length === 0 && !blad ? (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center text-gray-500">Brak użytkowników spełniających kryteria.</div>
      ) : (
        <div className="bg-white rounded-xl shadow-sm overflow-x-auto border border-gray-100">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase font-semibold text-gray-600">
              <tr>
                <th className="px-6 py-4">Użytkownik</th>
                <th className="px-6 py-4">Kontakt</th>
                <th className="px-6 py-4">Obecna rola</th>
                <th className="px-6 py-4">Dołączył</th>
                <th className="px-6 py-4 text-right">Nadaj rolę</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users.map((u) => {
                const toJa = currentUserId && String(currentUserId) === String(u.id);
                return (
                  <tr key={u.id} className="hover:bg-gray-50/50">
                    <td className="px-6 py-4">
                      <div className="font-medium text-gray-900">{`${u.firstName} ${u.lastName}`.trim() || "—"}{toJa && <span className="ml-2 text-[10px] px-1.5 py-0.5 bg-slate-100 text-slate-500 rounded">to Ty</span>}</div>
                    </td>
                    <td className="px-6 py-4 text-gray-600">
                      <div>{u.email}</div>
                      {u.phone && <div className="text-xs text-gray-400">{u.phone}</div>}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${ROLE[u.role].chip}`}>{ROLE[u.role].label}</span>
                    </td>
                    <td className="px-6 py-4 text-gray-500">{dataPl(u.createdAt)}</td>
                    <td className="px-6 py-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        {zapisywanyId === u.id && <Loader2 className="w-4 h-4 text-[#064743] animate-spin" />}
                        <select
                          value={u.role}
                          disabled={!!toJa || zapisywanyId === u.id}
                          onChange={(e) => zmienRole(u, e.target.value as Rola)}
                          title={toJa ? "Nie możesz zmienić własnej roli" : "Nadaj rolę"}
                          className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {ROLE_KEYS.map((r) => <option key={r} value={r}>{ROLE[r].label}</option>)}
                        </select>
                        <button
                          onClick={() => resetHaslo(u)}
                          disabled={zapisywanyId === u.id}
                          title="Resetuj hasło"
                          className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                        >
                          Resetuj hasło
                        </button>
                      </div>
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
