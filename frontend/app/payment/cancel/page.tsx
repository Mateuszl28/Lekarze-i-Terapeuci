"use client";

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { XCircle, RefreshCw, List } from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

function CancelContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const submissionId = searchParams.get('submissionId');
  const sessionId = searchParams.get('session_id');
  const [orderNumber, setOrderNumber] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  // Zgloszenie sredniej reki: informujemy backend, ze klient przerwal platnosc.
  // Wczesniej powrot z bramki nie zmienial niczego po stronie serwera, wiec
  // porzucone zamowienie bylo nie do odroznienia od nowo zlozonego.
  useEffect(() => {
    if (!submissionId || !sessionId) return;
    fetch(`${API_URL}/api/payments/abandon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ submissionId, sessionId }),
    }).catch(err => console.error('Nie udało się oznaczyć płatności jako przerwanej', err));
  }, [submissionId, sessionId]);

  useEffect(() => {
    if (!submissionId) return;
    // sessionId jest dowodem uprawnienia do odczytu statusu - bez niego serwer
    // odpowiada 404, bo sam identyfikator zgloszenia da sie wyliczyc.
    const q = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
    fetch(`${API_URL}/api/payments/status/${submissionId}${q}`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => { if (d.success) setOrderNumber(d.data?.orderNumber ?? null); })
      .catch(() => {});
  }, [submissionId, sessionId]);

  // Ponowienie platnosci tworzy nowa sesje w bramce. Przycisk wczesniej tylko
  // przekierowywal na liste zgloszen, mimo etykiety "Spróbuj opłacić ponownie".
  const handleRetry = async () => {
    if (!submissionId) { router.push('/orders'); return; }
    setRetrying(true);
    try {
      const res = await fetch(`${API_URL}/api/patient/submissions/${submissionId}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        // Zamowienie zlozone bez konta wymaga dowodu uprawnienia - inaczej
        // dowolna osoba mogłaby utworzyć sesję płatności dla cudzego zgłoszenia.
        body: JSON.stringify(sessionId ? { sessionId } : {}),
      });
      const data = await res.json();
      if (data.success && data.data?.payment?.paymentUrl) {
        window.location.href = data.data.payment.paymentUrl;
        return;
      }
      router.push('/orders');
    } catch {
      router.push('/orders');
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl mt-20 shadow-sm p-8 max-w-2xl w-full text-center border border-gray-100">
      <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-6">
        <XCircle className="w-10 h-10 text-red-500" />
      </div>
      
      <h1 className="text-3xl font-bold text-gray-900 mb-4">
        Płatność anulowana
      </h1>
      
      <p className="text-gray-600 text-lg mb-8 leading-relaxed">
        Proces płatności za Twoje zgłoszenie został przerwany lub odrzucony. Twoje zgłoszenie zostało zapisane, ale lekarz nie rozpocznie weryfikacji dopóki nie zostanie ono opłacone.
      </p>

      {(orderNumber || submissionId) && (
        <div className="bg-gray-50 rounded-xl p-4 mb-8 inline-block">
          <p className="text-sm text-gray-500 mb-1">Numer zamówienia</p>
          <p className="font-mono font-medium text-gray-900">{orderNumber || submissionId}</p>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
        <button
          onClick={() => router.push('/orders')}
          className="w-full sm:w-auto px-8 py-3.5 bg-[#064743] text-white rounded-xl font-medium hover:bg-[#064743] transition flex items-center justify-center gap-2"
        >
          <List className="w-5 h-5" />
          Przejdź do listy zgłoszeń
        </button>
        <button
          onClick={handleRetry}
          disabled={retrying}
          className="w-full sm:w-auto px-8 py-3.5 bg-white text-gray-700 border border-gray-200 rounded-xl font-medium hover:bg-gray-50 transition flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <RefreshCw className={`w-5 h-5 ${retrying ? 'animate-spin' : ''}`} />
          {retrying ? 'Przekierowywanie…' : 'Spróbuj opłacić ponownie'}
        </button>
      </div>
    </div>
  );
}

export default function PaymentCancelPage() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Header />
      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <Suspense fallback={
          <div className="w-12 h-12 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin" />
        }>
          <CancelContent />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
