const { pool } = require("../config/database");

// Modèle d'étiquette figé par type de document.
// La table se crée toute seule au premier usage.
let tableReady = null;
const ensureTable = () => {
  if (!tableReady) {
    tableReady = pool
      .query(
        `CREATE TABLE IF NOT EXISTS type_modeles_etiquette (
          type_document_id INT NOT NULL PRIMARY KEY,
          config LONGTEXT NOT NULL,
          updated_by VARCHAR(255) NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`,
      )
      .catch((error) => {
        tableReady = null;
        throw error;
      });
  }
  return tableReady;
};

const typeId = (req) => {
  const id = Number(req.params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
};

const getModele = async (req, res) => {
  try {
    const id = typeId(req);
    if (!id) return res.status(400).json({ success: false, message: "Identifiant invalide" });
    await ensureTable();
    const [rows] = await pool.execute(
      "SELECT config, updated_by, updated_at FROM type_modeles_etiquette WHERE type_document_id = ?",
      [id],
    );
    if (!rows.length) return res.json({ success: true, data: null });
    let config = null;
    try { config = JSON.parse(rows[0].config); } catch { config = null; }
    res.json({ success: true, data: config ? { config, updated_by: rows[0].updated_by, updated_at: rows[0].updated_at } : null });
  } catch (error) {
    console.error("getModele:", error);
    res.status(500).json({ success: false, message: "Impossible de lire le modèle d'étiquette" });
  }
};

const saveModele = async (req, res) => {
  try {
    const id = typeId(req);
    if (!id) return res.status(400).json({ success: false, message: "Identifiant invalide" });
    const config = req.body && req.body.config;
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      return res.status(400).json({ success: false, message: "Modèle invalide" });
    }
    const json = JSON.stringify(config);
    if (json.length > 200000) return res.status(413).json({ success: false, message: "Modèle trop volumineux" });
    await ensureTable();
    const actor = (req.auth && req.auth.email) || null;
    await pool.execute(
      `INSERT INTO type_modeles_etiquette (type_document_id, config, updated_by) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE config = VALUES(config), updated_by = VALUES(updated_by)`,
      [id, json, actor],
    );
    res.json({ success: true, message: "Modèle d'étiquette enregistré" });
  } catch (error) {
    console.error("saveModele:", error);
    res.status(500).json({ success: false, message: "Impossible d'enregistrer le modèle d'étiquette" });
  }
};

// ─── Paramètres d'étiquette par défaut (tous types confondus) ───
// Une seule ligne (id = 1). Ils s'appliquent à chaque nouvelle génération,
// avant le modèle propre au type de document s'il existe.
let defautReady = null;
const ensureDefautTable = () => {
  if (!defautReady) {
    defautReady = pool
      .query(
        `CREATE TABLE IF NOT EXISTS modele_etiquette_defaut (
          id TINYINT NOT NULL PRIMARY KEY,
          config LONGTEXT NOT NULL,
          updated_by VARCHAR(255) NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`,
      )
      .catch((error) => {
        defautReady = null;
        throw error;
      });
  }
  return defautReady;
};

const getDefaut = async (req, res) => {
  try {
    await ensureDefautTable();
    const [rows] = await pool.execute(
      "SELECT config, updated_by, updated_at FROM modele_etiquette_defaut WHERE id = 1",
    );
    if (!rows.length) return res.json({ success: true, data: null });
    let config = null;
    try { config = JSON.parse(rows[0].config); } catch { config = null; }
    res.json({ success: true, data: config ? { config, updated_by: rows[0].updated_by, updated_at: rows[0].updated_at } : null });
  } catch (error) {
    console.error("getDefaut:", error);
    res.status(500).json({ success: false, message: "Impossible de lire les paramètres par défaut" });
  }
};

const saveDefaut = async (req, res) => {
  try {
    const config = req.body && req.body.config;
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      return res.status(400).json({ success: false, message: "Paramètres invalides" });
    }
    const json = JSON.stringify(config);
    if (json.length > 200000) return res.status(413).json({ success: false, message: "Paramètres trop volumineux" });
    await ensureDefautTable();
    const actor = (req.auth && req.auth.email) || null;
    await pool.execute(
      `INSERT INTO modele_etiquette_defaut (id, config, updated_by) VALUES (1, ?, ?)
       ON DUPLICATE KEY UPDATE config = VALUES(config), updated_by = VALUES(updated_by)`,
      [json, actor],
    );
    res.json({ success: true, message: "Paramètres par défaut enregistrés" });
  } catch (error) {
    console.error("saveDefaut:", error);
    res.status(500).json({ success: false, message: "Impossible d'enregistrer les paramètres par défaut" });
  }
};

module.exports = { getModele, saveModele, getDefaut, saveDefaut };
