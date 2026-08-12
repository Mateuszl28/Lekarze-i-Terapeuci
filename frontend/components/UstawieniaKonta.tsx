"use client";

import React, { useState } from "react";
import { KeyRound, Eye, EyeOff, Loader2 } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export default function UstawieniaKonta() {
  const [obecne, setObecne] = useState("");
  const [nowe, setNowe] = useState("");
  const [powtorz, setPowtorz] = useState("");
  const [pokaz, setPokaz] = useState(false);
  const [zapis, setZapis] = useState(false);
  const [msg, setMsg] = useState<{ typ: "ok" | "err"; tekst: string } | null>(null);

  const zmien = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!obecne || !nowe) { setMsg({ typ: "err", tekst: "Podaj obecne i nowe hasło." }); return; }
    if (nowe !== powtorz) { setMsg({ typ: "err", tekst: "Nowe hasła nie są takie same." }); return; }
    setZapis(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ currentPassword: obecne, newPassword: nowe }),
      });
      const j = await res.json();
      if (res.ok && j.success) {
        setMsg({ typ: "ok", tekst: j.message || "Hasło zostało zmienione." });
        setObecne(""); setNowe(""); setPowtorz("");
      } else {
        setMsg({ typ: "err", tekst: j.message || "Nie udało się zmienić hasła." });
      }
    } catch {
      setMsg({ typ: "err", tekst: "Błąd sieci." });
    } finally {
      setZapis(false);
    }
  };

  const inputCls = "w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 pr-10 text-sm text-slate-900 focus:outline-none focus:border-[#064743] focus:bg-white transition";
  const labelCls = "block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5";

  return (
    <div className="mb-8">
      <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-3">Ustawienia konta</h3>
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-9 h-9 rounded-full bg-[#EAF3F0] text-[#147A60] flex items-center justify-center flex-shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <p className="font-medium text-slate-900">Zmiana hasła</p>
            <p className="text-xs text-slate-500">Ustaw nowe hasło do swojego konta.</p>
          </div>
        </div>

        <form onSubmit={zmien} className="space-y-3 max-w-md">
          <div className="relative">
            <label className={labelCls}>Obecne hasło</label>
            <input type={pokaz ? "text" : "password"} className={inputCls} value={obecne} onChange={(e) => setObecne(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="relative">
            <label className={labelCls}>Nowe hasło</label>
            <input type={pokaz ? "text" : "password"} className={inputCls} value={nowe} onChange={(e) => setNowe(e.target.value)} autoComplete="new-password" placeholder="min. 8 znaków" />
            <button type="button" onClick={() => setPokaz((v) => !v)} className="absolute right-3 top-[34px] text-slate-400 hover:text-slate-600" aria-label={pokaz ? "Ukryj" : "Pokaż"}>
              {pokaz ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <div className="relative">
            <label className={labelCls}>Powtórz nowe hasło</label>
            <input type={pokaz ? "text" : "password"} className={inputCls} value={powtorz} onChange={(e) => setPowtorz(e.target.value)} autoComplete="new-password" />
          </div>

          {msg && (
            <div className={`text-sm rounded-lg px-3 py-2 ${msg.typ === "ok" ? "bg-green-50 text-green-800 border border-green-100" : "bg-red-50 text-red-700 border border-red-100"}`}>
              {msg.tekst}
            </div>
          )}

          <button type="submit" disabled={zapis} className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#064743] hover:bg-[#053734] text-white rounded-lg text-sm font-semibold transition disabled:opacity-50">
            {zapis ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            Zmień hasło
          </button>
        </form>
      </div>
    </div>
  );
}
