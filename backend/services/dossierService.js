// Dossiers : une ligne par dossier de crédit, rangée dans une vraie table
// (au lieu du seul champ JSON de archive_labels) pour pouvoir rechercher,
// filtrer et contrôler. Le JSON de archive_labels reste la source des étiquettes.
const { pool } = require('../config/database');

const CHUNK = 500;
const toDay = value => value instanceof Date ? value.toISOString().slice(0, 10) : value;
const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const REFERENCE_KEY = /^(?:(?:n|no|num|numero)?(?:de)?(?:du)?dossier|(?:n|no|num|numero)?(?:de)?(?:du)?compte|reference|ref|numerodossier)$/;
const CLIENT_KEY = /^(?:(?:nom)?(?:du|des)?clients?|intitule|beneficiaire|emprunteur|raisonsociale)$/;
const CLOTURE_KEY = /^(?:date(?:de)?(?:la)?(?:cloture|solde|soldedupret|remboursementfinal|derniereecheance)|(?:cloture|solde)(?:du)?(?:pret|credit)?date|dateclotureducredit|datecloture)$/;
const STATUT_KEY = /^(?:statut|etat|situation)(?:du)?(?:pret|credit|dossier)?$/;
const STATUTS = ['en_cours', 'solde'];
// Durée légale de conservation après le solde du crédit (années).
const DUREE_CONSERVATION = Math.max(Number(process.env.CONSERVATION_ANNEES) || 20, 1);

let schemaReady;
function ensureDossierSchema(db = pool) {
  if (!schemaReady) schemaReady = db.query(`CREATE TABLE IF NOT EXISTS dossiers (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    label_id INT NOT NULL,
    agence_id INT NOT NULL,
    type_document_id INT NOT NULL,
    numero_boite VARCHAR(50) NOT NULL,
    position INT NOT NULL,
    reference_dossier VARCHAR(255) NULL,
    client VARCHAR(255) NULL,
    annee VARCHAR(100) NOT NULL DEFAULT '',
    statut_pret VARCHAR(20) NULL,
    date_cloture DATE NULL,
    cloture_source VARCHAR(20) NULL,
    data LONGTEXT NOT NULL,
    created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL,
    KEY idx_dossiers_label (label_id, position),
    KEY idx_dossiers_contexte (agence_id, type_document_id, numero_boite),
    KEY idx_dossiers_reference (reference_dossier),
    KEY idx_dossiers_client (client),
    KEY idx_dossiers_cloture (date_cloture),
    FOREIGN KEY (label_id) REFERENCES archive_labels(id) ON DELETE CASCADE,
    FOREIGN KEY (agence_id) REFERENCES agences(id) ON DELETE CASCADE,
    FOREIGN KEY (type_document_id) REFERENCES type_documents(id) ON DELETE CASCADE
  )`).then(() => addConservationColumns(db)).then(() => db.query(`CREATE TABLE IF NOT EXISTS dossier_journal (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    created_at DATETIME NOT NULL,
    user_id INT NULL,
    utilisateur VARCHAR(255) NOT NULL DEFAULT '',
    action VARCHAR(20) NOT NULL,
    agence_id INT NOT NULL,
    type_document_id INT NOT NULL,
    numero_boite VARCHAR(50) NOT NULL,
    reference_dossier VARCHAR(255) NULL,
    ancien_statut VARCHAR(20) NULL,
    ancienne_date DATE NULL,
    nouveau_statut VARCHAR(20) NULL,
    nouvelle_date DATE NULL,
    KEY idx_journal_date (created_at),
    KEY idx_journal_agence (agence_id, created_at),
    KEY idx_journal_reference (reference_dossier)
  )`)).catch(error => { schemaReady = null; throw error; });
  return schemaReady;
}

// Tables créées avant la conservation : ajoute les colonnes manquantes (sans danger si déjà là).
async function addConservationColumns(db) {
  const [cols] = await db.query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dossiers'");
  const have = new Set(cols.map(col => col.COLUMN_NAME));
  if (!have.has('statut_pret')) await db.query('ALTER TABLE dossiers ADD COLUMN statut_pret VARCHAR(20) NULL AFTER annee');
  if (!have.has('date_cloture')) await db.query('ALTER TABLE dossiers ADD COLUMN date_cloture DATE NULL AFTER statut_pret');
  if (!have.has('cloture_source')) await db.query('ALTER TABLE dossiers ADD COLUMN cloture_source VARCHAR(20) NULL AFTER date_cloture');
  const [idx] = await db.query("SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dossiers' AND INDEX_NAME = 'idx_dossiers_cloture' LIMIT 1");
  if (!idx.length) await db.query('ALTER TABLE dossiers ADD KEY idx_dossiers_cloture (date_cloture)');
}

function pick(row, pattern) {
  for (const [key, value] of Object.entries(row)) {
    if (key.startsWith('_') || !pattern.test(normalize(key))) continue;
    const text = String(value ?? '').trim();
    if (text) return text.slice(0, 255);
  }
  return null;
}

// Date lue dans Excel : "31/12/2015", "2015-12-31", "31-12-15" ou numéro de série Excel -> "YYYY-MM-DD".
function parseDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const valid = (y, m, d) => {
    const date = new Date(Date.UTC(y, m - 1, d));
    return y >= 1900 && y <= 2200 && date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
      ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  };
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  if (typeof value === 'number' || /^\d{5}(\.\d+)?$/.test(String(value).trim())) {
    const serial = Number(value);
    if (serial < 20000 || serial > 80000) return null;
    return new Date(Math.round((serial - 25569) * 86400000)).toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (match) return valid(+match[1], +match[2], +match[3]);
  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (match) return valid(match[3].length === 2 ? 2000 + +match[3] : +match[3], +match[2], +match[1]);
  return null;
}

// "Soldé", "remboursé", "clos" -> solde ; "En cours", "actif" -> en_cours ; sinon null.
function parseStatut(value) {
  const text = normalize(value ?? '');
  if (/^(?:sold|rembourse|clos|cloture)/.test(text)) return 'solde';
  if (/^(?:encours|actif|vivant|ouvert)/.test(text)) return 'en_cours';
  return null;
}

function pickStatut(row) {
  for (const [key, value] of Object.entries(row)) {
    if (key.startsWith('_') || !STATUT_KEY.test(normalize(key))) continue;
    const statut = parseStatut(value);
    if (statut) return statut;
  }
  return null;
}

function pickDate(row, pattern) {
  for (const [key, value] of Object.entries(row)) {
    if (key.startsWith('_') || !pattern.test(normalize(key))) continue;
    const date = parseDate(value);
    if (date) return date;
  }
  return null;
}

// Statut du prêt et date de clôture lus dans les colonnes d'une ligne (null si absents).
function extractConservation(row) {
  const cloture = pickDate(row, CLOTURE_KEY);
  return { cloture, statut: pickStatut(row) || (cloture ? 'solde' : null) };
}

// Remplace les dossiers d'une boîte par ses lignes actuelles (même transaction que l'étiquette).
async function replaceForLabel(connection, label) {
  const rows = Array.isArray(label.rows) ? label.rows : JSON.parse(label.rows_json);
  // Conserve ce qui a été saisi à la main (statut, date de clôture) : retrouvé par référence, sinon par position.
  const [previous] = await connection.execute(
    "SELECT position, reference_dossier, statut_pret, DATE_FORMAT(date_cloture, '%Y-%m-%d') AS date_cloture, cloture_source FROM dossiers WHERE label_id = ? AND cloture_source IN ('manuel', 'fichier')", [label.id]);
  const byReference = new Map(previous.filter(item => item.reference_dossier).map(item => [item.reference_dossier, item]));
  const byPosition = new Map(previous.map(item => [item.position, item]));
  await connection.execute('DELETE FROM dossiers WHERE label_id = ?', [label.id]);
  for (let start = 0; start < rows.length; start += CHUNK) {
    const slice = rows.slice(start, start + CHUNK);
    const params = [];
    for (let i = 0; i < slice.length; i++) {
      const row = slice[i];
      const reference = pick(row, REFERENCE_KEY);
      const kept = (reference && byReference.get(reference)) || byPosition.get(start + i + 1);
      let statut, cloture, source;
      if (kept) { statut = kept.statut_pret; cloture = kept.date_cloture; source = kept.cloture_source; }
      else {
        ({ cloture, statut } = extractConservation(row));
        source = cloture || statut ? 'import' : null;
      }
      params.push(label.id, label.agence_id, label.type_document_id, label.numero_boite, start + i + 1,
        reference, pick(row, CLIENT_KEY), label.annee || '', statut, cloture, source, JSON.stringify(row));
    }
    const placeholders = slice.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?,NOW(),NOW())').join(',');
    await connection.query(`INSERT INTO dossiers
      (label_id,agence_id,type_document_id,numero_boite,position,reference_dossier,client,annee,statut_pret,date_cloture,cloture_source,data,created_at,updated_at)
      VALUES ${placeholders}`, params);
  }
  return rows.length;
}

const escapeLike = text => text.replace(/[\\%_]/g, match => '\\' + match);
async function searchDossiers({ agenceId, typeId, numeroBoite, annee, q, limit = 50, offset = 0 }) {
  await ensureDossierSchema();
  const where = ['d.agence_id = ?'];
  const params = [agenceId];
  if (typeId) { where.push('d.type_document_id = ?'); params.push(typeId); }
  if (numeroBoite) { where.push('d.numero_boite = ?'); params.push(String(numeroBoite)); }
  // Classement par année : l'année de la boîte, ou à défaut celle de son numéro (ex. 006/2024).
  const year = String(annee ?? '').trim();
  if (/^\d{4}$/.test(year)) {
    where.push("(d.annee LIKE ? OR (d.annee NOT REGEXP '(19|20)[0-9]{2}' AND d.numero_boite LIKE ?))");
    params.push(`%${year}%`, `%${year}%`);
  } else if (year === 'none') {
    where.push("(d.annee NOT REGEXP '(19|20)[0-9]{2}' AND d.numero_boite NOT REGEXP '(19|20)[0-9]{2}')");
  }
  const text = String(q ?? '').trim();
  if (text) {
    const like = `%${escapeLike(text)}%`;
    const parts = ['d.reference_dossier LIKE ?', 'd.client LIKE ?', 'd.numero_boite LIKE ?'];
    params.push(like, like, like);
    if (text.length >= 3) { parts.push('d.data LIKE ?'); params.push(like); }
    where.push(`(${parts.join(' OR ')})`);
  }
  const size = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const skip = Math.max(Number(offset) || 0, 0);
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM dossiers d WHERE ${where.join(' AND ')}`, params);
  const [items] = await pool.query(`SELECT d.id, d.agence_id, d.type_document_id, d.numero_boite, d.position,
      d.reference_dossier, d.client, d.annee, d.statut_pret, DATE_FORMAT(d.date_cloture, '%Y-%m-%d') AS date_cloture, d.data
    FROM dossiers d WHERE ${where.join(' AND ')} ORDER BY d.numero_boite, d.position LIMIT ? OFFSET ?`, [...params, size, skip]);
  return { total, items: items.map(({ data, ...item }) => ({ ...item, date_cloture: toDay(item.date_cloture), data: JSON.parse(data) })) };
}

const DOSSIER_COLUMNS = `d.id, d.label_id, d.agence_id, d.type_document_id, d.numero_boite, d.position,
  d.reference_dossier, d.client, d.annee, d.statut_pret, DATE_FORMAT(d.date_cloture, '%Y-%m-%d') AS date_cloture, d.data`;
const presentDossier = ({ data, ...item }) => ({ ...item, date_cloture: toDay(item.date_cloture), data: JSON.parse(data) });

async function getDossier(id) {
  await ensureDossierSchema();
  const [rows] = await pool.query(`SELECT ${DOSSIER_COLUMNS} FROM dossiers d WHERE d.id = ?`, [id]);
  if (!rows.length) throw Object.assign(new Error('Dossier introuvable.'), { status: 404 });
  return presentDossier(rows[0]);
}

async function getDossierByPosition(labelId, position) {
  await ensureDossierSchema();
  const [rows] = await pool.query(`SELECT ${DOSSIER_COLUMNS} FROM dossiers d WHERE d.label_id = ? AND d.position = ?`, [labelId, position]);
  if (!rows.length) throw Object.assign(new Error('Dossier introuvable.'), { status: 404 });
  return presentDossier(rows[0]);
}

// Écrit une ligne de journal par changement de statut / de date de clôture (historique conservé même si le dossier est recréé).
async function writeJournal(connection, actor, action, changes) {
  for (let start = 0; start < changes.length; start += CHUNK) {
    const slice = changes.slice(start, start + CHUNK);
    const params = [];
    for (const change of slice) {
      params.push(actor?.userId ?? null, String(actor?.email ?? '').slice(0, 255), action, change.agence_id, change.type_document_id, change.numero_boite,
        change.reference_dossier, change.ancien_statut, change.ancienne_date, change.nouveau_statut, change.nouvelle_date);
    }
    const placeholders = slice.map(() => '(NOW(),?,?,?,?,?,?,?,?,?,?,?)').join(',');
    await connection.query(`INSERT INTO dossier_journal
      (created_at,user_id,utilisateur,action,agence_id,type_document_id,numero_boite,reference_dossier,ancien_statut,ancienne_date,nouveau_statut,nouvelle_date)
      VALUES ${placeholders}`, params);
  }
}

const CURRENT_DOSSIER = "SELECT id, agence_id, type_document_id, numero_boite, reference_dossier, client, statut_pret, DATE_FORMAT(date_cloture, '%Y-%m-%d') AS date_cloture FROM dossiers WHERE id = ?";

// Saisie manuelle du statut du prêt et/ou de la date de clôture d'un dossier (tracée dans le journal).
async function updateConservation(id, { statut_pret, date_cloture }, actor) {
  await ensureDossierSchema();
  const fields = [], params = [];
  if (statut_pret !== undefined) {
    if (statut_pret !== null && !STATUTS.includes(statut_pret)) throw badRequest(`Statut invalide (attendu : ${STATUTS.join(', ')}).`);
    fields.push('statut_pret = ?'); params.push(statut_pret);
  }
  if (date_cloture !== undefined) {
    const date = date_cloture === null || date_cloture === '' ? null : parseDate(date_cloture);
    if (date_cloture && !date) throw badRequest('Date de clôture invalide (format AAAA-MM-JJ ou JJ/MM/AAAA).');
    fields.push('date_cloture = ?'); params.push(date);
    if (date && statut_pret === undefined) fields.push("statut_pret = 'solde'");
  }
  if (!fields.length) throw badRequest('Rien à modifier.');

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[before]] = await connection.query(CURRENT_DOSSIER, [id]);
    if (!before) throw Object.assign(new Error('Dossier introuvable.'), { status: 404 });
    await connection.query(`UPDATE dossiers SET ${fields.join(', ')}, cloture_source = 'manuel', updated_at = NOW() WHERE id = ?`, [...params, id]);
    const [[after]] = await connection.query(CURRENT_DOSSIER, [id]);
    if (before.statut_pret !== after.statut_pret || before.date_cloture !== after.date_cloture) {
      await writeJournal(connection, actor, 'manuel', [{
        agence_id: after.agence_id, type_document_id: after.type_document_id, numero_boite: after.numero_boite, reference_dossier: after.reference_dossier,
        ancien_statut: before.statut_pret, ancienne_date: before.date_cloture, nouveau_statut: after.statut_pret, nouvelle_date: after.date_cloture,
      }]);
    }
    await connection.commit();
    return { id: after.id, numero_boite: after.numero_boite, reference_dossier: after.reference_dossier, client: after.client, statut_pret: after.statut_pret, date_cloture: after.date_cloture };
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

// Historique des changements, du plus récent au plus ancien.
async function listJournal({ agenceId, q, limit = 50, offset = 0 }) {
  await ensureDossierSchema();
  const where = ['1 = 1'], params = [];
  if (agenceId) { where.push('j.agence_id = ?'); params.push(agenceId); }
  const text = String(q ?? '').trim();
  if (text) {
    const like = `%${escapeLike(text)}%`;
    where.push('(j.reference_dossier LIKE ? OR j.numero_boite LIKE ? OR j.utilisateur LIKE ?)');
    params.push(like, like, like);
  }
  const size = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const skip = Math.max(Number(offset) || 0, 0);
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM dossier_journal j WHERE ${where.join(' AND ')}`, params);
  const [items] = await pool.query(`SELECT j.id, DATE_FORMAT(j.created_at, '%Y-%m-%d %H:%i:%s') AS created_at, j.utilisateur, j.action,
      j.agence_id, a.nom AS service_producteur, j.numero_boite, j.reference_dossier,
      j.ancien_statut, DATE_FORMAT(j.ancienne_date, '%Y-%m-%d') AS ancienne_date,
      j.nouveau_statut, DATE_FORMAT(j.nouvelle_date, '%Y-%m-%d') AS nouvelle_date
    FROM dossier_journal j LEFT JOIN agences a ON a.id = j.agence_id
    WHERE ${where.join(' AND ')} ORDER BY j.id DESC LIMIT ? OFFSET ?`, [...params, size, skip]);
  return { total, items };
}

// Dossiers à sortir : échéance (date de clôture + durée de conservation) au plus tard le 31/12 de l'année demandée.
async function dossiersASortir({ annee, agenceId, typeId, limit = 100, offset = 0 }) {
  await ensureDossierSchema();
  const year = Number(annee) || new Date().getFullYear();
  const where = ["d.statut_pret = 'solde'", 'd.date_cloture IS NOT NULL', 'YEAR(d.date_cloture) + ? <= ?'];
  const params = [DUREE_CONSERVATION, year];
  if (agenceId) { where.push('d.agence_id = ?'); params.push(agenceId); }
  if (typeId) { where.push('d.type_document_id = ?'); params.push(typeId); }
  const size = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const skip = Math.max(Number(offset) || 0, 0);
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM dossiers d WHERE ${where.join(' AND ')}`, params);
  const [items] = await pool.query(`SELECT d.id, d.agence_id, a.nom AS service_producteur, d.type_document_id, t.nom AS type_document,
      d.numero_boite, d.reference_dossier, d.client, DATE_FORMAT(d.date_cloture, '%Y-%m-%d') AS date_cloture,
      DATE_FORMAT(DATE_ADD(d.date_cloture, INTERVAL ? YEAR), '%Y-%m-%d') AS date_echeance,
      YEAR(d.date_cloture) + ? < ? AS en_retard
    FROM dossiers d JOIN agences a ON a.id = d.agence_id JOIN type_documents t ON t.id = d.type_document_id
    WHERE ${where.join(' AND ')} ORDER BY d.date_cloture, a.nom, d.numero_boite, d.position LIMIT ? OFFSET ?`,
    [DUREE_CONSERVATION, DUREE_CONSERVATION, year, ...params, size, skip]);
  return {
    annee: year, duree_conservation: DUREE_CONSERVATION, total,
    items: items.map(item => ({ ...item, date_cloture: toDay(item.date_cloture), date_echeance: toDay(item.date_echeance), en_retard: Boolean(item.en_retard) }))
  };
}

const MAX_IMPORT_ROWS = 5000;
const badRequest = message => Object.assign(new Error(message), { status: 400 });

// Import de dates de clôture / statuts depuis un fichier (Excel, extraction du système bancaire…).
// rows : [{ ligne, reference, date_cloture, statut }]. Avec dryRun, rien n'est modifié : on ne fait que simuler.
async function importConservation({ rows, agenceId, typeId, dryRun = true, actor }) {
  await ensureDossierSchema();
  if (!Array.isArray(rows) || !rows.length) throw badRequest('Aucune ligne à importer.');
  if (rows.length > MAX_IMPORT_ROWS) throw badRequest(`Trop de lignes (${MAX_IMPORT_ROWS} maximum par envoi).`);
  const summary = { dry_run: Boolean(dryRun), total: rows.length, mis_a_jour: 0, inchanges: 0, introuvables: 0, ambigus: 0, invalides: 0, valeurs_ecrasees: 0, details: [] };
  const report = (ligne, reference, resultat, raison) => { if (summary.details.length < 200) summary.details.push({ ligne, reference, resultat, raison }); };
  const invalid = (ligne, reference, raison) => { summary.invalides++; report(ligne, reference, 'invalide', raison); };

  const prepared = [], seen = new Set();
  rows.forEach((raw, index) => {
    const ligne = Number(raw?.ligne) || index + 1;
    const reference = String(raw?.reference ?? '').trim();
    const hasDate = raw?.date_cloture !== undefined && raw?.date_cloture !== null && String(raw.date_cloture).trim() !== '';
    const hasStatut = raw?.statut !== undefined && raw?.statut !== null && String(raw.statut).trim() !== '';
    const date = hasDate ? parseDate(raw.date_cloture) : null;
    const statut = hasStatut ? parseStatut(raw.statut) : null;
    if (!reference) return invalid(ligne, reference, 'Référence manquante.');
    if (hasDate && !date) return invalid(ligne, reference, 'Date de clôture illisible.');
    if (hasStatut && !statut) return invalid(ligne, reference, 'Statut non reconnu (attendu : soldé ou en cours).');
    if (!date && !statut) return invalid(ligne, reference, 'Ni date de clôture ni statut.');
    if (date && statut === 'en_cours') return invalid(ligne, reference, 'Une date de clôture est incompatible avec le statut « en cours ».');
    const key = reference.toLowerCase();
    if (seen.has(key)) return invalid(ligne, reference, 'Référence en double dans le fichier (seule la première ligne est prise en compte).');
    seen.add(key);
    prepared.push({ ligne, reference, key, date, statut: statut || 'solde' });
  });

  const found = new Map();
  for (let start = 0; start < prepared.length; start += 1000) {
    const where = ['reference_dossier IN (?)'];
    const params = [prepared.slice(start, start + 1000).map(item => item.reference)];
    if (agenceId) { where.push('agence_id = ?'); params.push(agenceId); }
    if (typeId) { where.push('type_document_id = ?'); params.push(typeId); }
    const [matches] = await pool.query(`SELECT id, agence_id, type_document_id, numero_boite, reference_dossier, statut_pret, DATE_FORMAT(date_cloture, '%Y-%m-%d') AS date_cloture
      FROM dossiers WHERE ${where.join(' AND ')}`, params);
    for (const match of matches) {
      const key = match.reference_dossier.toLowerCase();
      found.set(key, [...(found.get(key) || []), match]);
    }
  }

  const updates = [];
  for (const item of prepared) {
    const matches = found.get(item.key) || [];
    if (!matches.length) { summary.introuvables++; report(item.ligne, item.reference, 'introuvable', 'Aucun dossier avec cette référence.'); continue; }
    if (matches.length > 1) { summary.ambigus++; report(item.ligne, item.reference, 'ambigu', `Référence présente dans ${matches.length} dossiers : précisez le service producteur et le type.`); continue; }
    const [current] = matches;
    if (current.statut_pret === item.statut && current.date_cloture === item.date) { summary.inchanges++; continue; }
    if (current.date_cloture && item.date && current.date_cloture !== item.date) summary.valeurs_ecrasees++;
    updates.push({ id: current.id, statut: item.statut, date: item.date, before: current });
    summary.mis_a_jour++;
  }

  if (!dryRun && updates.length) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      for (const update of updates) {
        await connection.execute("UPDATE dossiers SET statut_pret = ?, date_cloture = ?, cloture_source = 'fichier', updated_at = NOW() WHERE id = ?", [update.statut, update.date, update.id]);
      }
      await writeJournal(connection, actor, 'import_fichier', updates.map(update => ({
        agence_id: update.before.agence_id, type_document_id: update.before.type_document_id, numero_boite: update.before.numero_boite, reference_dossier: update.before.reference_dossier,
        ancien_statut: update.before.statut_pret, ancienne_date: update.before.date_cloture, nouveau_statut: update.statut, nouvelle_date: update.date,
      })));
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
  return summary;
}

const MAX_CONTROL_REFERENCES = 100000;
const MAX_CONTROL_ITEMS = 1000;

// Contrôle : compare une liste de références (extraction bancaire, dossiers attendus…) aux dossiers chargés
// d'un service producteur. Ne modifie rien.
async function controleDossiers({ references, agenceId, typeId }) {
  await ensureDossierSchema();
  if (!Array.isArray(references) || !references.length) throw badRequest('Aucune référence à contrôler.');
  if (references.length > MAX_CONTROL_REFERENCES) throw badRequest(`Trop de références (${MAX_CONTROL_REFERENCES} maximum).`);

  const fileRefs = new Map(); // clé en minuscules -> référence telle qu'écrite dans le fichier
  for (const value of references) {
    const reference = String(value ?? '').trim();
    if (reference && !fileRefs.has(reference.toLowerCase())) fileRefs.set(reference.toLowerCase(), reference);
  }
  if (!fileRefs.size) throw badRequest('Aucune référence exploitable dans le fichier.');

  const where = ['agence_id = ?'];
  const params = [agenceId];
  if (typeId) { where.push('type_document_id = ?'); params.push(typeId); }
  const [rows] = await pool.query(`SELECT reference_dossier, numero_boite, client FROM dossiers WHERE ${where.join(' AND ')}`, params);

  const baseKeys = new Set();
  const absentsDuFichier = [];
  let sansReference = 0;
  for (const row of rows) {
    if (!row.reference_dossier) { sansReference++; continue; }
    const key = row.reference_dossier.toLowerCase();
    baseKeys.add(key);
    if (!fileRefs.has(key)) absentsDuFichier.push({ reference: row.reference_dossier, numero_boite: row.numero_boite, client: row.client });
  }
  const manquantsEnBase = [...fileRefs].filter(([key]) => !baseKeys.has(key)).map(([, reference]) => reference);
  const presents = [...fileRefs.keys()].filter(key => baseKeys.has(key)).length;

  return {
    fichier_total: fileRefs.size,
    base_total: rows.length,
    base_sans_reference: sansReference,
    presents,
    manquants_en_base: { total: manquantsEnBase.length, items: manquantsEnBase.slice(0, MAX_CONTROL_ITEMS) },
    absents_du_fichier: { total: absentsDuFichier.length, items: absentsDuFichier.slice(0, MAX_CONTROL_ITEMS) },
  };
}

module.exports = { ensureDossierSchema, replaceForLabel, searchDossiers, getDossier, getDossierByPosition, updateConservation, dossiersASortir, parseDate, extractConservation, importConservation, controleDossiers, listJournal };
