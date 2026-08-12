const User = require('../models/User');
const affiliateService = require('../services/affiliateService');

// Panel programu polecen zalogowanego uzytkownika: kod, link, saldo punktow,
// liczba polecen i historia.
exports.getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'Nie znaleziono użytkownika.' });

    const summary = await affiliateService.getAffiliateSummary(user);
    res.json({ success: true, data: summary });
  } catch (err) {
    console.error('Affiliate getMe error:', err);
    res.status(500).json({ success: false, message: 'Błąd pobierania danych programu poleceń.' });
  }
};

// Wymiana salda (kwota w groszach) na jednorazowy kod znizkowy.
exports.redeem = async (req, res) => {
  try {
    const { amountGrosze } = req.body;
    const result = await affiliateService.redeemPointsToDiscount(req.user.id, amountGrosze);
    res.json({
      success: true,
      message: `Wymieniono ${result.valuePln.toFixed(2)} zł na kod ${result.code}.`,
      data: result
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ success: false, message: err.message });
    console.error('Affiliate redeem error:', err);
    res.status(500).json({ success: false, message: 'Błąd wymiany środków.' });
  }
};
