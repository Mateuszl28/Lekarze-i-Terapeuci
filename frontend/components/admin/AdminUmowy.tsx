"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Upload, Download, Trash2, Loader2, X, Search } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

type Osoba = { id: string; firstName: string; lastName: string; email: string; role: string };
type Umowa = {
  id: string;
  title: string;
  originalName: string;
  size: number;
  createdAt: string;
  user?: { id: string; firstName: string; lastName: string; email: string } | string;
};

const rozmiar = (b: number) => (!b ? "" : b < 1024 * 1024 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const dataPl = (iso: string) => new Date(iso).toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const osobaLabel = (o: Osoba) => `${o.firstName} ${o.lastName}`.trim() ? `${o.firstName} ${o.lastName} (${o.email})` : o.email;

export default function AdminUmowy() {
  const [users, setUsers] = useState<Osoba[]>([]);
  const [umowy, setUmowy] = useState<Umowa[]>([]);
  const [ladowanie, setLadowanie] = useState(true);
  const [blad, setBlad] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [userId, setUserId] = useState("");
  const [title, setTitle] = useState("");
  const [plik, setPlik] = useState<File | null>(null);
  const [wysylanie, setWysylanie] = useState(false);
  const [pobierany, setPobierany] = useState<string | null>(null);
  const [szukaj, setSzukaj] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const pobierzUmowy = useCallback(async () => {
    setLadowanie(true); setBlad(null);
    try {
      const res = await fetch(`${API_URL}/api/umowy`, { credentials: "include" });
      const j = await res.json();
      if (!res.ok || j.success === false) throw new Error(j.message || "Nie udało się pobrać umów.");
      setUmowy(j.data || []);
    } catch (e) {
      setBlad(e instanceof Error ? e.message : "Nie udało się pobrać umów.");
    } finally { setLadowanie(false); }
  }, []);

  useEffect(() => {
    fetch(`${API_URL}/api/auth/users`, { credentials: "include" })
      .then((r) => r.json())
      .then((j) => { if (j.success) setUsers(j.data?.users || []); })
      .catch(() => {});
    pobierzUmowy();
  }, [pobierzUmowy]);

  const flash = (m: string) => { setNotice(m); setTimeout(() => setNotice(null), 4000); };

  const wgraj = async (e: React.FormEvent) => {
    e.preventDefault(); setBlad(null);
    if (!userId) { setBlad("Wybierz użytkownika, do którego przypisać umowę."); return; }
    if (!plik) { setBlad("Wybierz plik do wgrania."); return; }
    setWysylanie(true);
    try {
      const fd = new FormData();
      fd.append("plik", plik);
      fd.append("userId", userId);
      if (title.trim()) fd.append("title", title.trim());
      const res = await fetch(`${API_URL}/api/umowy`, { method: "POST", credentials: "include", body: fd });
      const j = await res.json();
      if (!res.ok || j.success === false) throw new Error(j.message || "Nie udało się wgrać pliku.");
      setTitle(""); setPlik(null); if (fileRef.current) fileRef.current.value = "";
      flash("Umowa została wgrana.");
      pobierzUmowy();
    } catch (e2) {
      setBlad(e2 instanceof Error ? e2.message : "Nie udało się wgrać pliku.");
    } finally { setWysylanie(false); }
  };

  const pobierz = async (u: Umowa) => {
    setPobierany(u.id);
    try {
      const res = await fetch(`${API_URL}/api/umowy/${u.id}/download`, { credentials: "include" });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = u.originalName || "umowa";
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch { setBlad("Nie udało się pobrać pliku."); }
    finally { setPobierany(null); }
  };

  const usun = async (u: Umowa) => {
    if (!confirm(`Usunąć umowę „${u.title || u.originalName}"?`)) return;
    try {
      const res = await fetch(`${API_URL}/api/umowy/${u.id}`, { method: "DELETE", credentials: "include" });
      const j = await res.json();
      if (!res.ok || j.success === false) throw new Error(j.message || "Nie udało się usunąć.");
      setUmowy((prev) => prev.filter((x) => x.id !== u.id));
    } catch (e) { setBlad(e instanceof Error ? e.message : "Nie udało się usunąć."); }
  };

  const nazwaUsera = (u: Umowa) =>
    u.user && typeof u.user === "object" ? `${u.user.firstName} ${u.user.lastName}`.trim() || u.user.email : "—";
  const emailUsera = (u: Umowa) => (u.user && typeof u.user === "object" ? u.user.email : "");

  const widoczne = umowy.filter((u) => {
    if (!szukaj.trim()) return true;
    const s = szukaj.toLowerCase();
    return (u.title || "").toLowerCase().includes(s) || u.originalName.toLowerCase().includes(s)
      || nazwaUsera(u).toLowerCase().includes(s) || emailUsera(u).toLowerCase().includes(s);
  });

  return (
    <div className="space-y-4">
      {/* Wgrywanie */}
      <form onSubmit={wgraj} className="bg-white rounded-xl shadow-sm p-5 border border-gray-100 space-y-3">
        <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Upload className="w-4 h-4 text-[#064743]" /> Wgraj umowę dla użytkownika</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Użytkownik</label>
            <select value={userId} onChange={(e) => setUserId(e.target.value)} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm">
              <option value="">— wybierz użytkownika —</option>
              {users.map((o) => <option key={o.id} value={o.id}>{osobaLabel(o)}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Tytuł (opcjonalnie)</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="np. Umowa o współpracy" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-gray-500 mb-1">Plik (PDF, JPG, PNG, DOC, DOCX — do 15 MB)</label>
            <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,application/pdf,image/jpeg,image/png" onChange={(e) => setPlik(e.target.files?.[0] || null)} className="w-full text-sm text-gray-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-[#DAE9E6] file:text-[#064743] file:font-medium hover:file:bg-[#c9e0dc]" />
          </div>
        </div>
        <button type="submit" disabled={wysylanie} className="inline-flex items-center gap-2 px-4 py-2 bg-[#064743] text-white rounded-lg hover:bg-[#053734] text-sm font-medium disabled:opacity-50">
          {wysylanie ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Wgraj umowę
        </button>
      </form>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg p-3 text-sm flex items-start justify-between gap-3">
          <span>{notice}</span><button onClick={() => setNotice(null)} aria-label="Zamknij"><X className="w-4 h-4" /></button>
        </div>
      )}
      {blad && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 text-sm flex items-start justify-between gap-3"><span>{blad}</span><button onClick={() => setBlad(null)} aria-label="Zamknij"><X className="w-4 h-4" /></button></div>}

      {/* Lista */}
      <div className="relative">
        <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input value={szukaj} onChange={(e) => setSzukaj(e.target.value)} placeholder="Szukaj po nazwie umowy lub użytkowniku…" className="w-full pl-9 pr-3 py-2 rounded-lg border border-gray-200 text-sm focus:border-[#064743] focus:ring-1 focus:ring-[#064743] outline-none" />
      </div>

      {ladowanie ? (
        <div className="bg-white rounded-xl shadow-sm p-8 flex justify-center"><Loader2 className="w-6 h-6 text-[#064743] animate-spin" /></div>
      ) : widoczne.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center text-gray-500">Brak wgranych umów.</div>
      ) : (
        <div className="bg-white rounded-xl shadow-sm overflow-x-auto border border-gray-100">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase font-semibold text-gray-600">
              <tr>
                <th className="px-6 py-4">Umowa</th>
                <th className="px-6 py-4">Użytkownik</th>
                <th className="px-6 py-4">Wgrano</th>
                <th className="px-6 py-4 text-right">Akcje</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {widoczne.map((u) => (
                <tr key={u.id} className="hover:bg-gray-50/50">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#147A60] flex-shrink-0" />
                      <div>
                        <div className="font-medium text-gray-900">{u.title || u.originalName}</div>
                        {u.title && <div className="text-xs text-gray-400">{u.originalName}{u.size ? ` · ${rozmiar(u.size)}` : ""}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-gray-600">
                    <div>{nazwaUsera(u)}</div>
                    <div className="text-xs text-gray-400">{emailUsera(u)}</div>
                  </td>
                  <td className="px-6 py-4 text-gray-500">{dataPl(u.createdAt)}</td>
                  <td className="px-6 py-4 text-right whitespace-nowrap">
                    <button onClick={() => pobierz(u)} disabled={pobierany === u.id} className="text-gray-500 hover:text-[#064743] hover:bg-gray-100 p-2 rounded-lg" title="Pobierz">
                      {pobierany === u.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    </button>
                    <button onClick={() => usun(u)} className="text-red-500 hover:text-red-700 hover:bg-red-50 p-2 rounded-lg" title="Usuń"><Trash2 className="w-4 h-4" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
