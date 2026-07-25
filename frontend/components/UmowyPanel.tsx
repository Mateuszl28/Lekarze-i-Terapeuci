"use client";

import React, { useEffect, useState } from "react";
import { FileText, Download, Loader2 } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

type Umowa = {
  id: string;
  title: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
};

const rozmiar = (b: number) => {
  if (!b) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
};

const dataPl = (iso: string) =>
  new Date(iso).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric" });

export default function UmowyPanel() {
  const [umowy, setUmowy] = useState<Umowa[]>([]);
  const [ladowanie, setLadowanie] = useState(true);
  const [pobierany, setPobierany] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/api/umowy/mine`, { credentials: "include" })
      .then((r) => r.json())
      .then((j) => { if (j.success) setUmowy(j.data || []); })
      .catch(() => {})
      .finally(() => setLadowanie(false));
  }, []);

  const pobierz = async (u: Umowa) => {
    setPobierany(u.id);
    try {
      const res = await fetch(`${API_URL}/api/umowy/${u.id}/download`, { credentials: "include" });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = u.originalName || "umowa";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      alert("Nie udało się pobrać pliku.");
    } finally {
      setPobierany(null);
    }
  };

  // Nie pokazujemy sekcji, gdy nie ma umów (i nie trwa ładowanie) - profil zostaje czysty.
  if (!ladowanie && umowy.length === 0) return null;

  return (
    <div className="mb-8">
      <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-3">Umowy i dokumenty</h3>
      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
        {ladowanie ? (
          <div className="p-8 flex justify-center"><Loader2 className="w-6 h-6 text-[#064743] animate-spin" /></div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {umowy.map((u) => (
              <li key={u.id} className="flex items-center gap-4 p-4">
                <div className="w-10 h-10 rounded-xl bg-[#EAF3F0] text-[#147A60] flex items-center justify-center flex-shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-slate-900 truncate">{u.title || u.originalName}</p>
                  <p className="text-xs text-slate-400">{dataPl(u.createdAt)}{u.size ? ` · ${rozmiar(u.size)}` : ""}</p>
                </div>
                <button
                  onClick={() => pobierz(u)}
                  disabled={pobierany === u.id}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#064743] text-white text-sm font-semibold hover:bg-[#053734] transition disabled:opacity-50"
                >
                  {pobierany === u.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  Pobierz
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
