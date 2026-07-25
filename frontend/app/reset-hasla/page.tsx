"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

function ResetInner() {
  const params = useSearchParams();
  const token = params.get("token");

  // Tryb 1: prosba o link (bez tokenu). Tryb 2: ustawienie hasla (z tokenem).
  const [email, setEmail] = useState("");
  const [nowe, setNowe] = useState("");
  const [powtorz, setPowtorz] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ typ: "ok" | "err"; tekst: string } | null>(null);
  const [wyslano, setWyslano] = useState(false);

  const inputCls = "w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100";

  const prosba = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!email.trim()) { setMsg({ typ: "err", tekst: "Podaj adres e-mail." }); return; }
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/forgot-password`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const j = await res.json();
      setWyslano(true);
      setMsg({ typ: "ok", tekst: j.message || "Jeśli konto istnieje, wysłaliśmy link do zmiany hasła." });
    } catch { setMsg({ typ: "err", tekst: "Błąd sieci." }); }
    finally { setLoading(false); }
  };

  const ustaw = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!nowe) { setMsg({ typ: "err", tekst: "Podaj nowe hasło." }); return; }
    if (nowe !== powtorz) { setMsg({ typ: "err", tekst: "Hasła nie są takie same." }); return; }
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/reset-password`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: nowe }),
      });
      const j = await res.json();
      if (res.ok && j.success) {
        setMsg({ typ: "ok", tekst: j.message || "Hasło zostało zmienione. Możesz się zalogować." });
        setNowe(""); setPowtorz("");
      } else {
        setMsg({ typ: "err", tekst: j.message || "Nie udało się zmienić hasła." });
      }
    } catch { setMsg({ typ: "err", tekst: "Błąd sieci." }); }
    finally { setLoading(false); }
  };

  const komunikat = msg && (
    <div className={`text-sm rounded-lg px-3 py-2 ${msg.typ === "ok" ? "bg-green-50 text-green-800 border border-green-100" : "bg-red-50 text-red-700 border border-red-100"}`}>
      {msg.tekst}
    </div>
  );

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-100 p-8">
        <h1 className="text-2xl font-semibold text-slate-900 mb-1">
          {token ? "Ustaw nowe hasło" : "Odzyskiwanie hasła"}
        </h1>
        <p className="text-sm text-slate-500 mb-6">
          {token
            ? "Wpisz nowe hasło do swojego konta."
            : "Podaj adres e-mail konta — wyślemy link do ustawienia nowego hasła."}
        </p>

        {token ? (
          <form onSubmit={ustaw} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Nowe hasło</label>
              <input type="password" className={inputCls} value={nowe} onChange={(e) => setNowe(e.target.value)} autoComplete="new-password" placeholder="min. 8 znaków" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Powtórz nowe hasło</label>
              <input type="password" className={inputCls} value={powtorz} onChange={(e) => setPowtorz(e.target.value)} autoComplete="new-password" />
            </div>
            {komunikat}
            <button type="submit" disabled={loading} className="w-full bg-[#064743] text-white py-3 rounded-lg font-medium hover:bg-[#053734] transition disabled:opacity-50">
              {loading ? "Zapisywanie..." : "Zmień hasło"}
            </button>
          </form>
        ) : (
          <form onSubmit={prosba} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Adres e-mail</label>
              <input type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" disabled={wyslano} />
            </div>
            {komunikat}
            {!wyslano && (
              <button type="submit" disabled={loading} className="w-full bg-[#064743] text-white py-3 rounded-lg font-medium hover:bg-[#053734] transition disabled:opacity-50">
                {loading ? "Wysyłanie..." : "Wyślij link"}
              </button>
            )}
          </form>
        )}

        <p className="mt-5 text-center text-sm text-slate-600">
          <a href="/login" className="text-[#064743] hover:underline">Wróć do logowania</a>
        </p>
      </div>
    </div>
  );
}

export default function ResetHaslaPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-50"><div className="w-8 h-8 border-4 border-[#DAE9E6] border-t-[#064743] rounded-full animate-spin" /></div>}>
      <ResetInner />
    </Suspense>
  );
}
