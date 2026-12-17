// Migration : ajoute le libellé aux services producteurs.
// Utilisation : node scripts/addLibelleServiceProducteur.js
// Sans danger si relancé. (Le serveur ajoute aussi la colonne automatiquement au premier appel.)
const { pool } = require("../config/database");
const { ensureLibelleColumn } = require("../models/AgenceModel");

ensureLibelleColumn()
  .then(() => { console.log("✅ Colonne 'libelle' prête sur la table agences."); process.exitCode = 0; })
  .catch((error) => { console.error("❌ Migration impossible :", error.message); process.exitCode = 1; })
  .finally(() => pool.end());
