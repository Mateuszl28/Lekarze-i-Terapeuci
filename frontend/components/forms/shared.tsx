"use client";

import React, { useState, useEffect } from "react";
import { Info, Lock, ArrowRight } from "lucide-react";
import Link from "next/link";

export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export const getServicePriceAndType = (serviceParam: string | null, fallbackType: string) => {
  if (!serviceParam) return { amount: 7900, type: fallbackType };
  const lower = serviceParam.toLowerCase();

  if (lower.includes("e-recepta")) return { amount: 5900, type: serviceParam };
  if (lower.includes("l4") || lower.includes("zwolnienie")) return { amount: 7900, type: serviceParam };
  if (lower.includes("kontynuacja")) return { amount: 5900, type: serviceParam };
  if (lower.includes("psychiatr")) return { amount: 25900, type: serviceParam };
  if (lower.includes("psycholog") || lower.includes("terapeut")) return { amount: 16900, type: serviceParam };
  if (lower.includes("otyłoś")) return { amount: 12900, type: serviceParam };
  if (lower.includes("testosteron") || lower.includes("trt")) return { amount: 19900, type: serviceParam };
  if (lower.includes("antykoncepcja")) return { amount: 5900, type: serviceParam };
  if (lower.includes("dzień po")) return { amount: 4500, type: serviceParam };
  if (lower.includes("dermatologi")) return { amount: 19900, type: serviceParam };
  if (lower.includes("konsultacja") || lower.includes("wizyta lekarska ogólna")) return { amount: 7900, type: serviceParam };

  return { amount: 7900, type: serviceParam };
};


// Kod polecajacy dla wstepnego wypelnienia pola rabatu: najpierw z linku ?ref=KOD,
// potem z localStorage (zapisany przy wejsciu z polecenia). Dziala jak kod znizkowy
// 10% - polecony dostaje rabat, a polecajacy punkty (osobno, przez referredBy).
export function getReferralCodeFromClient(): string {
  if (typeof window === "undefined") return "";
  try {
    const zUrl = new URLSearchParams(window.location.search).get("ref");
    const kod = (zUrl || window.localStorage.getItem("referralCode") || "").trim().toUpperCase();
    return kod;
  } catch {
    return "";
  }
}

export const inputCls =
  "w-full bg-[#F5F7FA] border border-transparent hover:border-slate-200 focus:border-slate-300 focus:bg-white rounded-lg px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none transition-all";
export const textareaCls =
  "w-full bg-[#F5F7FA] border border-transparent hover:border-slate-200 focus:border-slate-300 focus:bg-white rounded-lg px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none transition-all resize-none";
export const inputErrorCls =
  "w-full bg-red-50/50 border border-red-300 focus:border-red-500 focus:bg-white rounded-lg px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none transition-all";
export const textareaErrorCls =
  "w-full bg-red-50/50 border border-red-300 focus:border-red-500 focus:bg-white rounded-lg px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none transition-all resize-none";
export const labelCls = "block text-[11px] font-bold text-slate-500 mb-1";

export function FormErrorAlert({ errors }: { errors: Record<string, string> }) {
  const errorList = Object.entries(errors).filter(([key]) => key !== "submit");
  const submitError = errors.submit;

  if (errorList.length === 0 && !submitError) return null;

  return (
    <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex gap-3 text-red-800">
      <Info className="w-5.5 h-5.5 text-red-500 flex-shrink-0 mt-0.5" />
      <div>
        <h4 className="text-sm font-extrabold text-red-900">
          Formularz zawiera błędy walidacji:
        </h4>
        <ul className="list-disc list-inside text-xs mt-1.5 space-y-1 font-medium">
          {submitError && <li className="text-red-700 font-bold">{submitError}</li>}
          {errorList.map(([key, value]) => (
            <li key={key}>{value}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// Dane adresowe pacjenta - wspolne dla wszystkich formularzy zamowien.
// Zapisywane w zaszyfrowanym `contact` zgloszenia (backend obsluguje te pola).
export type Address = { street: string; houseNumber: string; apartmentNumber: string; postalCode: string; city: string };
export const emptyAddress: Address = { street: "", houseNumber: "", apartmentNumber: "", postalCode: "", city: "" };

// Walidacja adresu - ulica, nr domu, kod pocztowy (format 00-000) i miasto sa
// WYMAGANE (nr lokalu opcjonalny). Zwraca mape bledow (puste = OK).
export function validateAddress(a: Address): Record<string, string> {
  const e: Record<string, string> = {};
  if (!a.street.trim()) e.street = "Ulica jest wymagana.";
  if (!a.houseNumber.trim()) e.houseNumber = "Numer domu jest wymagany.";
  if (!/^\d{2}-\d{3}$/.test(a.postalCode.trim())) e.postalCode = "Podaj poprawny kod pocztowy (format 00-000).";
  if (!a.city.trim()) e.city = "Miasto jest wymagane.";
  return e;
}

export function AddressFields({ address, setAddress, errors = {} }: { address: Address; setAddress: (a: Address) => void; errors?: Record<string, string> }) {
  const upd = (k: keyof Address, v: string) => setAddress({ ...address, [k]: v });
  const cls = (k: string) => (errors[k] ? inputErrorCls : inputCls);
  const req = <span className="text-red-500">*</span>;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
      <div className="col-span-2 sm:col-span-4">
        <label className={labelCls}>Ulica {req}</label>
        <input className={cls("street")} value={address.street} onChange={(e) => upd("street", e.target.value)} placeholder="np. Kwiatowa" />
        {errors.street && <p className="text-xs text-red-500 font-medium mt-1">{errors.street}</p>}
      </div>
      <div>
        <label className={labelCls}>Nr domu {req}</label>
        <input className={cls("houseNumber")} value={address.houseNumber} onChange={(e) => upd("houseNumber", e.target.value)} placeholder="12" />
        {errors.houseNumber && <p className="text-xs text-red-500 font-medium mt-1">{errors.houseNumber}</p>}
      </div>
      <div>
        <label className={labelCls}>Nr lok.</label>
        <input className={inputCls} value={address.apartmentNumber} onChange={(e) => upd("apartmentNumber", e.target.value)} placeholder="3" />
      </div>
      <div className="col-span-2 sm:col-span-2">
        <label className={labelCls}>Kod pocztowy {req}</label>
        <input className={cls("postalCode")} value={address.postalCode} onChange={(e) => upd("postalCode", e.target.value)} placeholder="00-001" />
        {errors.postalCode && <p className="text-xs text-red-500 font-medium mt-1">{errors.postalCode}</p>}
      </div>
      <div className="col-span-2 sm:col-span-4">
        <label className={labelCls}>Miasto {req}</label>
        <input className={cls("city")} value={address.city} onChange={(e) => upd("city", e.target.value)} placeholder="Warszawa" />
        {errors.city && <p className="text-xs text-red-500 font-medium mt-1">{errors.city}</p>}
      </div>
    </div>
  );
}

export function SectionHeader({ icon: Icon, title, color, accent }: { icon: any; title: string; color?: string; accent?: string }) {
  return (
    <div className={`flex items-center gap-2 mb-3 pb-2 border-b border-slate-100`}>
      <div
        className={`w-6 h-6 rounded-full ${accent ? "" : color ?? ""} flex items-center justify-center flex-shrink-0`}
        style={accent ? { backgroundColor: accent } : undefined}
      >
        <Icon className="w-3 h-3 text-white" />
      </div>
      <span className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">{title}</span>
    </div>
  );
}

export function RadioGroup({ name, options, value, onChange }: { name: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex gap-4 mt-1">
      {options.map((opt) => (
        <label key={opt} className="flex items-center gap-1.5 cursor-pointer text-sm text-slate-700">
          <input
            type="radio"
            name={name}
            value={opt}
            checked={value === opt}
            onChange={() => onChange(opt)}
            className="accent-current"
          />
          {opt}
        </label>
      ))}
    </div>
  );
}

export function ConsentCheckbox({ id, children, checked, onChange }: { id: string; children: React.ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex items-start gap-2 cursor-pointer group">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 w-3.5 h-3.5 flex-shrink-0 accent-current cursor-pointer"
      />
      <span className="text-xs text-slate-600 leading-snug group-hover:text-slate-800 transition-colors">{children}</span>
    </label>
  );
}

export function SubmitBtn({ label, color, loading, accent }: { label: string; color?: string; loading: boolean; accent?: string }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className={`w-full ${accent ? "" : color ?? ""} text-white font-extrabold py-3.5 rounded-xl flex items-center justify-center gap-2 text-sm tracking-wide transition-all hover:opacity-90 active:scale-[0.99] disabled:opacity-60 cursor-pointer mt-6 shadow-lg`}
      style={accent ? { backgroundColor: accent } : undefined}
    >
      <Lock className="w-4 h-4" />
      <span>{loading ? "Przetwarzanie..." : label}</span>
      {!loading && <ArrowRight className="w-4 h-4" />}
    </button>
  );
}

export function FormNote() {
  return (
    <p className="text-center text-[11px] text-slate-400 mt-3 leading-snug">
      Po dokonaniu płatności formularz zostanie przekazany do lekarza.<br />
      W razie potrzeby lekarz skontaktuje się z Tobą telefonicznie lub online.
    </p>
  );
}

export function useAuthPrefill(setters: {
  setFullName?: (v: string) => void;
  setEmail?: (v: string) => void;
  setPhone?: (v: string) => void;
  setPesel?: (v: string) => void;
}) {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  useEffect(() => {
    fetch(`${API_URL}/api/auth/me`, { credentials: "include" })
      .then(res => res.json())
      .then(data => {
        if (data?.success && data?.data?.user) {
          setIsLoggedIn(true);
          const u = data.data.user;
          if (u.firstName && u.lastName && setters.setFullName) setters.setFullName(`${u.firstName} ${u.lastName}`);
          if (u.email && setters.setEmail) setters.setEmail(u.email);
          if (u.phone && setters.setPhone) setters.setPhone(u.phone);
          if (u.pesel && setters.setPesel) setters.setPesel(u.pesel);
        }
      })
      .catch(() => { });
    
  }, []);
  return isLoggedIn;
}

export function DiscountSection({
  baseAmount,
  serviceType,
  onDiscountApplied,
  disabled = false,
  // Kolor akcentu (hex) dobrany z uslugi - domyslnie firmowa zielen.
  accent = "#147A60",
  // Kod wstepnie wpisany (np. kod polecajacy z linku ?ref=) - auto-zastosuje sie,
  // gdy tylko pole odblokuje sie po uzupelnieniu danych.
  initialCode = ""
}: {
  baseAmount: number,
  serviceType: string,
  onDiscountApplied: (code: string, newAmount: number) => void,
  // Zablokowane, dopoki pacjent nie uzupelni wymaganych danych (dane osobowe + adres).
  disabled?: boolean,
  accent?: string,
  initialCode?: string
}) {
  const [code, setCode] = useState(initialCode || "");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  // Kwota po rabacie pochodzi z serwera, nie z przeliczenia w przegladarce.
  // Wczesniej formularz liczyl rabat sam i wysylal juz obnizona kwote razem z kodem,
  // a backend odejmowal rabat drugi raz - kod 50% dawal w sumie 75% upustu.
  const [discountedAmount, setDiscountedAmount] = useState<number | null>(null);

  const handleApply = async () => {
    if (disabled || !code.trim()) return;
    setStatus("loading");
    setMessage("");
    try {
      // serviceType jest potrzebny, bo cena bazowa jest ustalana po stronie serwera.
      const params = new URLSearchParams({ serviceType });
      const res = await fetch(
        `${API_URL}/api/discounts/validate/${encodeURIComponent(code.trim())}?${params.toString()}`,
        { credentials: "include" }
      );
      const data = await res.json();
      if (data.success) {
        setStatus("success");
        setMessage("Kod rabatowy został zastosowany!");
        setDiscountedAmount(data.data.finalAmount);
        onDiscountApplied(code.trim(), data.data.finalAmount);
      } else {
        setStatus("error");
        setMessage(data.message || "Nieprawidłowy kod");
        setDiscountedAmount(null);
        onDiscountApplied("", baseAmount);
      }
    } catch {
      setStatus("error");
      setMessage("Błąd podczas sprawdzania kodu");
      setDiscountedAmount(null);
      onDiscountApplied("", baseAmount);
    }
  };

  const handleClear = () => {
    setCode("");
    setStatus("idle");
    setMessage("");
    setDiscountedAmount(null);
    onDiscountApplied("", baseAmount);
    // Usuniecie kodu kasuje tez zapamietany kod polecajacy - inaczej wroci przy
    // nastepnym wejsciu do formularza.
    try { window.localStorage.removeItem("referralCode"); } catch {}
  };

  // Kod polecajacy z linku: zastosuj automatycznie, gdy tylko pole sie odblokuje
  // (po uzupelnieniu danych). Robimy to raz - pozniej pacjent steruje recznie.
  const autoApplied = React.useRef(false);
  useEffect(() => {
    if (!autoApplied.current && initialCode && !disabled && status === "idle" && code.trim()) {
      autoApplied.current = true;
      handleApply();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, initialCode, status, code]);

  const displayAmount = discountedAmount ?? baseAmount;

  // Ramka "mieniaca sie" przyciaga wzrok do pola kodu - tylko gdy pole jest
  // aktywne (dane uzupelnione) i kod jeszcze nie zastosowany.
  const shimmer = !disabled && status !== "success";
  // Migoczaca ramka w kolorze akcentu (dwa jasniejsze przystanki przez alpha hex).
  const grad = `linear-gradient(90deg, ${accent}, ${accent}99, ${accent}44, ${accent}99, ${accent})`;

  return (
    <div className="mt-5 pt-4 border-t border-slate-100">
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center mb-4">
        <div className="w-full sm:w-1/2">
          <label className={labelCls}>Masz kod rabatowy?</label>

          <div className={`rounded-xl ${shimmer ? "discount-shimmer p-[2px]" : "p-0"}`} style={shimmer ? { backgroundImage: grad } : undefined}>
            <div className={shimmer ? "bg-white rounded-[10px] p-2" : ""}>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder={disabled ? "Najpierw uzupełnij dane i adres" : "Wpisz kod"}
                  className={inputCls}
                  value={code}
                  onChange={e => {
                    setCode(e.target.value.toUpperCase());
                    if (status !== "idle") {
                      setStatus("idle");
                      setMessage("");
                      setDiscountedAmount(null);
                      onDiscountApplied("", baseAmount);
                    }
                  }}
                  disabled={disabled || status === "success"}
                />
                {status === "success" ? (
                  <button type="button" onClick={handleClear} className="text-center bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-lg text-sm font-bold transition-colors">
                    Usuń
                  </button>
                ) : (
                  <button type="button" onClick={handleApply} disabled={disabled || !code.trim() || status === "loading"} className="px-6 w-50 text-center text-white rounded-lg text-sm font-bold transition-all hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: accent }}>
                    {status === "loading" ? "..." : "Zastosuj"}
                  </button>
                )}
              </div>
            </div>
          </div>

          {disabled ? (
            <p className="text-xs font-semibold mt-1.5 text-amber-600">🔒 Uzupełnij dane pacjenta i adres, aby użyć kodu rabatowego.</p>
          ) : message && (
            <p className={`text-xs font-bold mt-1.5 ${status === "success" ? "text-green-600" : "text-red-500"}`}>
              {message}
            </p>
          )}
        </div>

        <div className="text-right">
          <p className="text-xs text-slate-500 font-bold uppercase tracking-wider">Do zapłaty</p>
          <div className="flex items-baseline gap-2 justify-end">
            {discountedAmount !== null && discountedAmount !== baseAmount && (
              <span className="text-sm text-slate-400 line-through">{(baseAmount / 100).toFixed(2)} zł</span>
            )}
            <span className="text-2xl font-black" style={{ color: accent }}>{(displayAmount / 100).toFixed(2)} zł</span>
          </div>
        </div>
      </div>

      <style jsx>{`
        .discount-shimmer {
          background-size: 300% 100%;
          animation: discountShimmer 2.5s linear infinite;
        }
        @keyframes discountShimmer {
          0% { background-position: 0% 0; }
          100% { background-position: 300% 0; }
        }
      `}</style>
    </div>
  );
}
