const express = require("express");
const router = express.Router();
const Contact = require("../models/Contact");

router.post("/", async (req, res) => {
  try {
    const { name, email, message } = req.body;

    if (!name || !email || !message) {
      return res.status(400).json({
        success: false,
        message: "Wszystkie pola (name, email, message) są wymagane.",
      });
    }

    const contact = await Contact.create({ name, email, message });

    res.status(201).json({
      success: true,
      data: { id: contact._id },
      message: "Wiadomość została zapisana.",
    });
  } catch (error) {
    console.error("Contact save error:", error);
    res.status(500).json({
      success: false,
      message: "Błąd serwera. Spróbuj ponownie później.",
    });
  }
});

module.exports = router;