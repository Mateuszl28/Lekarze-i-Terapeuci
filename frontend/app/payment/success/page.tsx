"use client";

import { useEffect, useState, useCallback, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { CheckCircle2, ArrowRight, Clock } from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

function SuccessContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const submissionId = searchParams.get('submissionId');
  // Dowod uprawnienia do odczytu statusu. Bramka dokleja session_id do adresu
  // powrotnego; sciezki omijajace bramke (zamowienie zerowe, link ponowienia)
  // przekazuja podpisany token. Bez tego serwer odpowiada 404 - sam identyfikator
  // zgloszenia nie wystarcza, bo da sie go wyliczyc.
  const sessionId = searchParams.get('session_id');
  const token = searchParams.get('token');

  // Strona nie moze sama z siebie twierdzic, ze platnosc sie powiodla - wczesniej
  // komunikat o sukcesie widzial kazdy, kto wszedl na ten adres. Zrodlem prawdy
  // jest status po stronie serwera, ustawiany przez webhook bramki.
  const [paymentStatus, setPaymentStatus] = useState<string | null>(null);
  const [orderNumber, setOrderNumber] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    localStorage.removeItem('orderMedicines');
    localStorage.removeItem('medicalConsultation');
    localStorage.removeItem('orderContact');
    localStorage.removeItem('orderExpress');
    localStorage.removeItem('orderRefunded');
  }, []);

  const fetchStatus = useCallback(async () => {
    if (!submissionId) { setChecking(false); return null; }
    try {
      const q = new URLSearchParams();
      if (sessionId) q.set('sessionId', sessionId);
      if (token) q.set('token', token);
      const suffix = q.toString() ? `?${q}` : '';
      const res = await fetch(`${API_URL}/api/payments/status/${submissionId}${suffix}`, { credentials: 'include' });
      const data = await res.json();
      if (data.success) {
        setPaymentStatus(data.data.paymentStatus);
        setOrderNumber(data.data.orderNumber ?? null);
        return data.data.paymentStatus as string;
      }
    } catch (err) {
      console.error('Nie udało się pobrać statusu płatności', err);
    }
    return null;
  }, [submissionId, sessionId, token]);

  // Webhook bramki potrafi dotrzec z kilkusekundowym opoznieniem wzgledem
  // przekierowania klienta, wiec odpytujemy kilka razy zanim uznamy stan za ustalony.
  useEffect(() => {
    let cancelled = false;
    let attempts = 0;

    const poll = async () => {
      const status = await fetchStatus();
      attempts += 1;
      if (cancelled) return;
      if (status === 'paid' || attempts >= 5) {
        setChecking(false);
        return;
      }
      setTimeout(poll, 2000);
    };

    poll();
    return () => { cancelled = true; };
  }, [fetchStatus]);

  const isPaid = paymentStatus === 'paid';

  if (checking) {
    return (
      <div className="bg-white mt-20 rounded-2xl shadow-sm p-8 max-w-2xl w-full text-center border border-gray-100">
        <div className="w-12 h-12 border-4 border-[#DAE9E6] border-t-[#064743] rounded-full animate-spin mx-auto mb-6" />
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Potwierdzamy płatność…</h1>
        <p className="text-gray-600">To zajmie tylko chwilę. Prosimy nie zamykać tej strony.</p>
      </div>
    );
  }

  if (!isPaid) {
    return (
      <div className="bg-white mt-20 rounded-2xl shadow-sm p-8 max-w-2xl w-full text-center border border-gray-100">
        <div className="w-20 h-20 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6">
          <Clock className="w-10 h-10 text-amber-600" />
        </div>
        <h1 className="text-3xl font-bold text-gray-900 mb-4">Płatność jest przetwarzana</h1>
        <p className="text-gray-600 text-lg mb-8 leading-relaxed">
          Nie otrzymaliśmy jeszcze potwierdzenia z systemu płatności. Jeśli środki zostały pobrane,
          status zaktualizuje się automatycznie w ciągu kilku minut, a potwierdzenie wyślemy e-mailem.
        </p>
        {orderNumber && (
          <div className="bg-gray-50 rounded-xl p-4 mb-8 inline-block">
            <p className="text-sm text-gray-500 mb-1">Numer zamówienia</p>
            <p className="font-mono font-medium text-gray-900">{orderNumber}</p>
          </div>
        )}
        <div className="flex justify-center">
          <button
            onClick={() => router.push('/orders')}
            className="px-8 py-3.5 bg-[#064743] text-white rounded-xl font-medium hover:bg-[#064743] transition"
          >
            Sprawdź status zgłoszenia
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white mt-20 rounded-2xl shadow-sm p-8 max-w-2xl w-full text-center border border-gray-100">
      <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
        <CheckCircle2 className="w-10 h-10 text-green-600" />
      </div>
      
      <h1 className="text-3xl font-bold text-gray-900 mb-4">
        Płatność zakończona sukcesem!
      </h1>
      
      <p className="text-gray-600 text-lg mb-8 leading-relaxed">
        Dziękujemy. Twoje zgłoszenie zostało poprawnie opłacone i przekazane do weryfikacji przez lekarza. O decyzji poinformujemy Cię drogą mailową.
      </p>

      {(orderNumber || submissionId) && (
        <div className="bg-gray-50 rounded-xl p-4 mb-8 inline-block">
          <p className="text-sm text-gray-500 mb-1">Numer zamówienia</p>
          <p className="font-mono text-lg font-semibold text-gray-900 tracking-wide">{orderNumber || submissionId}</p>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
        <button
          onClick={() => router.push('/orders')}
          className="w-full sm:w-auto px-8 py-3.5 bg-[#064743] text-white rounded-xl font-medium hover:bg-[#064743] transition flex items-center justify-center gap-2"
        >
          Śledź status zgłoszenia
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

export default function PaymentSuccessPage() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Header />
      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <Suspense fallback={
          <div className="w-12 h-12 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin" />
        }>
          <SuccessContent />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
