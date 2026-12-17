const express = require('express');
const router = express.Router();
const { requireAdmin } = require('../middleware/authMiddleware');
const { getDefaut, saveDefaut } = require('../controllers/modeleEtiquetteController');

// Paramètres d'étiquette par défaut : lecture pour tous, modification par un administrateur.
router.get('/', getDefaut);
router.put('/', requireAdmin, saveDefaut);

module.exports = router;
