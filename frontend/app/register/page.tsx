"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import AlertMessage from "@/components/ui/AlertMessage";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export default function RegisterPage() {
  // Wybor typu rejestracji: pacjent (konto pacjenta) lub placowka (partner).
  const [tryb, setTryb] = useState<"pacjent" | "placowka">("pacjent");
  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
    // Pola placowki:
    placowkaName: "",
    type: "apteka",
    nip: "",
    address: "",
  });
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // Kod polecajacy z linku ?ref=KOD. Zapamietujemy go, bo uzytkownik moze wejsc
  // z linku polecajacego, pobuszowac po stronie i zarejestrowac sie dopiero pozniej.
  const [referralCode, setReferralCode] = useState("");
  const router = useRouter();

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("ref");
    if (fromUrl) {
      const kod = fromUrl.trim().toUpperCase();
      setReferralCode(kod);
      try { localStorage.setItem("referralCode", kod); } catch {}
    } else {
      try {
        const zapisany = localStorage.getItem("referralCode");
        if (zapisany) setReferralCode(zapisany);
      } catch {}
    }
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (formData.password !== formData.confirmPassword) {
      setError("Hasła nie są identyczne");
      return;
    }

    if (tryb === "placowka" && !formData.placowkaName.trim()) {
      setError("Podaj nazwę placówki");
      return;
    }

    if (!acceptTerms) {
      setError("Musisz zaakceptować regulamin");
      return;
    }

    setLoading(true);

    try {
      const endpoint = tryb === "placowka" ? "register-placowka" : "register";
      const body = tryb === "placowka"
        ? {
            placowkaName: formData.placowkaName,
            type: formData.type,
            nip: formData.nip,
            address: formData.address,
            firstName: formData.firstName,
            lastName: formData.lastName,
            email: formData.email,
            phone: formData.phone,
            password: formData.password,
          }
        : {
            firstName: formData.firstName,
            lastName: formData.lastName,
            email: formData.email,
            phone: formData.phone,
            password: formData.password,
            referralCode: referralCode || undefined,
          };

      const response = await fetch(`${API_URL}/api/auth/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        credentials: "include",
      });

      const data = await response.json();

      // Kod polecajacy zostawiamy w localStorage - formularz zamowienia wypelni
      // nim pole rabatu (polecony dostaje 10% znizki). Skasuje sie, gdy pacjent
      // sam usunie kod w formularzu.

      if (!response.ok) {
        
        if (data.errorCode === 'EMAIL_EXISTS') {
          throw new Error("Konto z tym adresem e-mail już istnieje");
        }
        if (data.errorCode === 'INVALID_EMAIL') {
          throw new Error("Podaj prawidłowy adres e-mail");
        }
        if (data.errorCode === 'WEAK_PASSWORD') {
          throw new Error("Hasło musi zawierać co najmniej 6 znaków");
        }
        throw new Error(data.message || "Rejestracja nie powiodła się. Spróbuj ponownie.");
      }

      router.push(tryb === "placowka" ? "/profile" : "/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wystąpił błąd podczas rejestracji. Spróbuj ponownie.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="bg-white rounded-xl shadow-sm p-8 w-full max-w-md">
        <h1 className="text-2xl font-semibold text-gray-900 mb-4 text-center">
          Rejestracja
        </h1>

        <div className="flex gap-2 mb-6 bg-slate-100 p-1 rounded-lg">
          <button type="button" onClick={() => setTryb("pacjent")} className={`flex-1 py-2 rounded-md text-sm font-medium transition ${tryb === "pacjent" ? "bg-white text-[#064743] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>Pacjent</button>
          <button type="button" onClick={() => setTryb("placowka")} className={`flex-1 py-2 rounded-md text-sm font-medium transition ${tryb === "placowka" ? "bg-white text-[#064743] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>Placówka</button>
        </div>

        {error && (
          <div className="mb-4">
            <AlertMessage 
              type="error" 
              title="Błąd rejestracji"
              message={error} 
            />
          </div>
        )}
        
        {referralCode && tryb === "pacjent" && (
          <div className="mb-4 flex items-center gap-2 rounded-lg bg-[#E8F3F1] border border-[#BBE5C8] px-4 py-2.5 text-sm text-[#0b3d38]">
            <span aria-hidden>🎁</span>
            <span>Rejestrujesz się z polecenia — kod <strong>{referralCode}</strong>. Dostajesz <strong>10% zniżki</strong> na zamówienie, a Twój znajomy prowizję (procent od wartości) po Twoim opłaconym zamówieniu.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" aria-label="Formularz rejestracji">
          {tryb === "placowka" && (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Nazwa placówki</label>
                <input
                  type="text" name="placowkaName" value={formData.placowkaName} onChange={handleChange} required
                  placeholder="np. Apteka Pod Orłem"
                  className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Typ</label>
                  <select
                    name="type" value={formData.type} onChange={handleChange}
                    className="w-full px-4 py-2.5 rounded-lg border border-gray-200 bg-white focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  >
                    <option value="apteka">Apteka</option>
                    <option value="stacja">Stacja</option>
                    <option value="sklep">Sklep</option>
                    <option value="firma">Firma</option>
                    <option value="przychodnia">Przychodnia</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">NIP</label>
                  <input
                    type="text" name="nip" value={formData.nip} onChange={handleChange}
                    className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Adres</label>
                <input
                  type="text" name="address" value={formData.address} onChange={handleChange}
                  placeholder="ul., nr, kod, miasto"
                  className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider pt-1">Osoba kontaktowa (login do konta)</p>
            </>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="firstName" className="block text-sm font-medium text-gray-700 mb-1">
                Imię
              </label>
              <input
                type="text"
                id="firstName"
                name="firstName"
                placeholder="Jan"
                value={formData.firstName}
                onChange={handleChange}
                required
                autoComplete="given-name"
                className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
            <div>
              <label htmlFor="lastName" className="block text-sm font-medium text-gray-700 mb-1">
                Nazwisko
              </label>
              <input
                type="text"
                id="lastName"
                name="lastName"
                placeholder="Kowalski"
                value={formData.lastName}
                onChange={handleChange}
                required
                autoComplete="family-name"
                className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>
          
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
              E-mail
            </label>
            <input
              type="email"
              id="email"
              name="email"
              placeholder="twoj@email.pl"
              value={formData.email}
              onChange={handleChange}
              required
              autoComplete="email"
              className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
          
          <div>
            <label htmlFor="phone" className="block text-sm font-medium text-gray-700 mb-1">
              Telefon
            </label>
            <input
              type="tel"
              id="phone"
              name="phone"
              placeholder="+48 123 456 789"
              value={formData.phone}
              onChange={handleChange}
              autoComplete="tel"
              className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
          
          <div>
            <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">
              Hasło
            </label>
            <input
              type="password"
              id="password"
              name="password"
              placeholder="••••••••"
              value={formData.password}
              onChange={handleChange}
              required
              minLength={6}
              autoComplete="new-password"
              className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
          
          <div>
            <label htmlFor="confirmPassword" className="block text-sm font-medium text-gray-700 mb-1">
              Powtórz hasło
            </label>
            <input
              type="password"
              id="confirmPassword"
              name="confirmPassword"
              placeholder="••••••••"
              value={formData.confirmPassword}
              onChange={handleChange}
              required
              minLength={6}
              autoComplete="new-password"
              className="w-full px-4 py-2.5 rounded-lg border border-gray-200 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
          
          <div className="flex items-start gap-2">
            <input
              type="checkbox"
              id="terms"
              checked={acceptTerms}
              onChange={(e) => setAcceptTerms(e.target.checked)}
              className="mt-1 w-4 h-4 text-green-500 rounded border-gray-300 focus:ring-green-500"
            />
            <label htmlFor="terms" className="text-sm text-gray-600">
              Akceptuję{" "}
              <a href="#" className="text-green-700 hover:underline focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2 rounded px-1">
                regulamin
              </a>{" "}
              i{" "}
              <a href="#" className="text-green-700 hover:underline focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2 rounded px-1">
                politykę prywatności
              </a>
            </label>
          </div>
          
          {tryb === "placowka" && (
            <p className="text-xs text-gray-500">Po rejestracji placówka oczekuje na zatwierdzenie i przypisanie handlowca przez administratora.</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#064743] text-white py-3 rounded-lg font-medium hover:bg-[#064743] transition disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-300 focus:ring-offset-2"
          >
            {loading ? "Rejestracja..." : (tryb === "placowka" ? "Zarejestruj placówkę" : "Zarejestruj się")}
          </button>
        </form>
        
        <p className="mt-4 text-center text-sm text-gray-600">
          Masz już konto?{" "}
          <a href="/login" className="text-green-600 hover:underline focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 rounded px-1">
            Zaloguj się
          </a>
        </p>
      </div>
    </div>
  );
}
