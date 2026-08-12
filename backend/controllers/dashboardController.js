const PatientSubmission = require('../models/PatientSubmission');
const DiscountCode = require('../models/DiscountCode');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const { CLINIC_TIMEZONE } = require('../utils/datetime');

// Po tylu minutach nieoplacone zamowienie traktujemy jako porzucone, nawet gdy
// bramka nie zdazyla jeszcze ustawic statusu 'abandoned'/'expired'. Bez progu
// kazde zamowienie zlozone przed chwila liczyloby sie jako porzucony koszyk.
const PROG_PORZUCENIA_MIN = 60;

/**
 * Lekarze online - odczyt z zywych polaczen Socket.IO.
 *
 * OGRANICZENIE: liczba dotyczy TEJ instancji procesu. Przy uruchomieniu wielu
 * instancji za rownowazarium obciazenia trzeba podpiac wspolny adapter (Redis),
 * inaczej kazda instancja widzi wylacznie wlasne polaczenia. Obecne wdrozenie
 * to jeden kontener, wiec liczba jest prawdziwa.
 */
function lekarzeOnline(req) {
  const io = req.app.get('io');
  if (!io) return new Set();

  const idki = new Set();
  for (const socket of io.sockets.sockets.values()) {
    if (socket.user?.role === 'doctor' && socket.user.id) {
      idki.add(String(socket.user.id));
    }
  }
  return idki;
}

/**
 * GET /api/dashboard/metrics?dni=30
 *
 * Komplet wskaznikow operacyjnych panelu. Jedna odpowiedz zamiast osmiu zapytan -
 * panel odswieza sie czesto, a kazda z tych liczb to osobna agregacja.
 */
exports.getMetrics = async (req, res) => {
  try {
    const dni = Math.min(Math.max(parseInt(req.query.dni, 10) || 30, 1), 365);
    const od = new Date(Date.now() - dni * 24 * 60 * 60 * 1000);
    const progPorzucenia = new Date(Date.now() - PROG_PORZUCENIA_MIN * 60 * 1000);

    // Handlowiec widzi TYLKO swoja siec: konsultacje/platnosci/porzucone/kody z
    // jego placowek. Metryki calej firmy (lekarze, nowi pacjenci, sredni czas
    // odpowiedzi) sa dla niego zerowane - ma tylko swoja siec.
    const isSales = req.user.role === 'sales';
    let salesCodes = [];
    if (isSales) {
      const { salesScope } = require('../services/salesScope');
      salesCodes = (await salesScope(req.user.id)).codes;
    }
    const subMatch = isSales ? { discountCode: { $in: salesCodes } } : {};

    const [
      online,
      lekarzeAktywni,
      statusy,
      czasOdpowiedzi,
      platnosci,
      wiszace,
      kody,
      szereg,
      nowiZarejestrowani
    ] = await Promise.all([
      Promise.resolve(isSales ? new Set() : lekarzeOnline(req)),

      isSales ? Promise.resolve(0) : Doctor.countDocuments({ isActive: true }),

      // Czeka / trwa / zakonczone.
      //
      // Model nie ma statusu "w trakcie" - `reviewed` znaczy "przejrzane", nie
      // "trwa". Przyjeta wykladnia: o tym, czy sprawa jest w toku, decyduje
      // przypisanie do lekarza, nie status.
      //   czeka  - niezakonczone i nieprzypisane (nikt sie nie zajal)
      //   trwa   - niezakonczone i przypisane do lekarza
      //
      // Liczymy WYLACZNIE zgloszenia oplacone. Nieoplacone nie trafiaja do
      // kolejki lekarza, wiec bez tego warunku porzucone koszyki podbijalyby
      // liczbe "konsultacji czekajacych" - to osobny wskaznik, nizej.
      PatientSubmission.aggregate([
        { $match: { status: { $ne: 'cancelled' }, paymentStatus: 'paid', ...subMatch } },
        {
          $group: {
            _id: null,
            czekaja: {
              $sum: {
                $cond: [
                  { $and: [
                    { $in: ['$status', ['pending', 'reviewed']] },
                    { $eq: ['$assignedAdminId', null] }
                  ] }, 1, 0
                ]
              }
            },
            trwaja: {
              $sum: {
                $cond: [
                  { $and: [
                    { $in: ['$status', ['pending', 'reviewed']] },
                    { $ne: ['$assignedAdminId', null] }
                  ] }, 1, 0
                ]
              }
            },
            zakonczone: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }
          }
        }
      ]),

      // Sredni czas odpowiedzi: od przypisania lekarzowi do rozstrzygniecia.
      // Handlowiec ma tylko swoja siec - zerujemy (Promise.resolve([])).
      isSales ? Promise.resolve([]) : PatientSubmission.aggregate([
        {
          $match: {
            assignedAt: { $ne: null },
            reviewedAt: { $ne: null },
            submittedAt: { $gte: od }
          }
        },
        {
          $group: {
            _id: null,
            sredniaMs: { $avg: { $subtract: ['$reviewedAt', '$assignedAt'] } },
            medianaProbka: { $sum: 1 }
          }
        }
      ]),

      // Rozklad statusow platnosci w okresie.
      PatientSubmission.aggregate([
        { $match: { submittedAt: { $gte: od }, isTestTransaction: { $ne: true }, ...subMatch } },
        { $group: { _id: '$paymentStatus', ile: { $sum: 1 }, kwota: { $sum: '$finalAmount' } } }
      ]),

      // Nieoplacone, ktore przekroczyly prog czasowy - faktycznie porzucone,
      // choc bramka nie zdazyla jeszcze zmienic statusu.
      PatientSubmission.countDocuments({
        paymentStatus: { $in: ['created', 'pending'] },
        submittedAt: { $lt: progPorzucenia, $gte: od },
        isTestTransaction: { $ne: true },
        ...subMatch
      }),

      // Skutecznosc kodow rabatowych (dla handlowca tylko jego kody).
      DiscountCode.aggregate([
        ...(isSales ? [{ $match: { code: { $in: salesCodes } } }] : []),
        {
          $group: {
            _id: null,
            wydane: { $sum: 1 },
            uzyte: { $sum: { $cond: [{ $gt: ['$usageCount', 0] }, 1, 0] } },
            lacznieUzyc: { $sum: '$usageCount' },
            udzielonyRabat: { $sum: { $sum: '$redemptions.amountOff' } }
          }
        }
      ]),

      // Szereg dzienny do wykresow: przychod i liczba konsultacji.
      // Doby liczone w strefie placowki, spojnie z reszta panelu.
      PatientSubmission.aggregate([
        { $match: { submittedAt: { $gte: od }, isTestTransaction: { $ne: true }, ...subMatch } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$submittedAt', timezone: CLINIC_TIMEZONE } },
            konsultacje: { $sum: 1 },
            przychod: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, '$finalAmount', 0] } },
            oplacone: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, 1, 0] } }
          }
        },
        { $sort: { _id: 1 } }
      ]),

      // Nowi pacjenci.
      //
      // UWAGA: liczymy wylacznie zalozone konta. Zamowienia skladane bez konta
      // maja dane kontaktowe w polu zaszyfrowanym, wiec nie da sie ich zgrupowac
      // po adresie w agregacji - liczba jest zanizona wzgledem faktycznej liczby
      // nowych pacjentow. Rzetelne liczenie wymaga osobnego, jawnego znacznika
      // "pierwsze zamowienie" ustawianego przy skladaniu.
      isSales ? Promise.resolve([]) : User.aggregate([
        { $match: { role: 'user', createdAt: { $gte: od } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: CLINIC_TIMEZONE } },
            ile: { $sum: 1 }
          }
        },
        { $sort: { _id: 1 } }
      ])
    ]);

    const s = statusy[0] || { czekaja: 0, trwaja: 0, zakonczone: 0 };
    const czas = czasOdpowiedzi[0] || null;
    const k = kody[0] || { wydane: 0, uzyte: 0, lacznieUzyc: 0, udzielonyRabat: 0 };

    const wgStatusu = Object.fromEntries(platnosci.map(p => [p._id, p]));
    const porzuconeJawnie =
      (wgStatusu.abandoned?.ile || 0) + (wgStatusu.expired?.ile || 0);

    // Obrot z kodow rabatowych - z zamowien oplaconych, ktore uzyly kodu.
    const [obrotZKodow] = await PatientSubmission.aggregate([
      {
        $match: {
          paymentStatus: 'paid',
          discountCode: isSales ? { $in: salesCodes } : { $ne: null },
          submittedAt: { $gte: od },
          isTestTransaction: { $ne: true }
        }
      },
      { $group: { _id: null, ile: { $sum: 1 }, obrot: { $sum: '$finalAmount' } } }
    ]);

    // Scalenie szeregow w jedna os czasu - wykres potrzebuje kompletu dni,
    // takze tych bez zdarzen, inaczej linia "przeskakuje" puste doby.
    const nowiWgDnia = Object.fromEntries(nowiZarejestrowani.map(d => [d._id, d.ile]));
    const szeregWgDnia = Object.fromEntries(szereg.map(d => [d._id, d]));
    const os = [];
    for (let i = dni - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const klucz = new Intl.DateTimeFormat('sv-SE', { timeZone: CLINIC_TIMEZONE }).format(d);
      const w = szeregWgDnia[klucz];
      os.push({
        dzien: klucz,
        przychod: w?.przychod || 0,
        konsultacje: w?.konsultacje || 0,
        oplacone: w?.oplacone || 0,
        nowiPacjenci: nowiWgDnia[klucz] || 0
      });
    }

    res.json({
      okresDni: dni,
      lekarze: {
        online: online.size,
        // Offline = aktywni w konfiguracji minus faktycznie polaczeni.
        // Nie ujemnie: administrator moze byc polaczony bez profilu lekarza.
        offline: Math.max(lekarzeAktywni - online.size, 0),
        aktywni: lekarzeAktywni
      },
      konsultacje: {
        czekaja: s.czekaja,
        trwaja: s.trwaja,
        zakonczone: s.zakonczone,
        sredniCzasOdpowiedziMin: isSales ? 0 : (czas ? Math.round(czas.sredniaMs / 60000) : null),
        probkaCzasu: czas?.medianaProbka || 0
      },
      platnosci: {
        porzuconeJawnie,
        nieoplaconeWiszace: wiszace,
        porzuconeLacznie: porzuconeJawnie + wiszace,
        oplacone: wgStatusu.paid?.ile || 0,
        obrot: wgStatusu.paid?.kwota || 0
      },
      kodyRabatowe: {
        wydane: k.wydane,
        uzyte: k.uzyte,
        // Skutecznosc = odsetek wydanych kodow, ktore zostaly wykorzystane.
        skutecznoscProc: k.wydane ? Math.round((k.uzyte / k.wydane) * 100) : 0,
        lacznieUzyc: k.lacznieUzyc,
        udzielonyRabat: k.udzielonyRabat || 0,
        zamowieniaZKodem: obrotZKodow?.ile || 0,
        obrotZKodem: obrotZKodow?.obrot || 0
      },
      szereg: os
    });
  } catch (err) {
    console.error('[dashboard] getMetrics:', err);
    res.status(500).json({ message: 'Nie udało się pobrać wskaźników.' });
  }
};
