const { pool } = require('../config/database');
const { now, elapsed } = require('../utils/performance');
const dossiers = require('./dossierService');
const { ensureDossierSchema, replaceForLabel } = dossiers;

let schemaReady;
function ensureSchema() {
  if (!schemaReady) schemaReady = pool.query(`CREATE TABLE IF NOT EXISTS archive_labels (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    agence_id INT NOT NULL, type_document_id INT NOT NULL,
    numero_boite VARCHAR(50) NOT NULL, annee VARCHAR(100) NOT NULL DEFAULT '',
    box_field VARCHAR(150) NOT NULL, rows_json LONGTEXT NOT NULL,
    qr_enabled BOOLEAN NULL, qr_size INT NULL,
    revision INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL,
    UNIQUE KEY uniq_label (agence_id, type_document_id, numero_boite),
    FOREIGN KEY (agence_id) REFERENCES agences(id) ON DELETE CASCADE,
    FOREIGN KEY (type_document_id) REFERENCES type_documents(id) ON DELETE CASCADE
  )`).then(() => ensureDossierSchema(pool)).catch(error => { schemaReady = null; throw error; });
  return schemaReady;
}
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const isBox = key => /^(?:(?:n|no|num|numero)(?:de)?(?:la)?boite|boite|boxnumber|box|numbox|nobox|numerobox|(?:n|no|num|numero)?chrono)$/.test(normalize(key));
function summarize(rows) {
  const summary = {};
  for (const key of new Set(rows.flatMap(row => Object.keys(row)))) {
    if (key.startsWith('_')) continue;
    summary[key] = [...new Set(rows.map(row => String(row[key] ?? '')).filter(Boolean))].join(', ');
  }
  return summary;
}
function validateRows(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 10000) throw fail('Les lignes de dossiers sont obligatoires (maximum 10000).');
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw fail('Ligne de dossier invalide.');
    for (const [key, value] of Object.entries(row)) {
      if (key.length > 150 || ['__proto__', 'constructor', 'prototype'].includes(key)) throw fail('Nom de champ invalide.');
      if (typeof value !== 'string' && typeof value !== 'number' && value !== null) throw fail('Les cellules doivent contenir du texte ou des nombres.');
      if (String(value ?? '').length > 60000) throw fail('Une cellule dépasse la taille autorisée.');
    }
  }
}
function present(row) {
  const rows = JSON.parse(row.rows_json);
  return { id: row.id, agence_id: row.agence_id, type_document_id: row.type_document_id,
    numero_boite: row.numero_boite, annee: row.annee, boxField: row.box_field,
    rows, metaValues: summarize(rows), revision: row.revision,
    qrEnabled: row.qr_enabled === null ? null : Boolean(row.qr_enabled), qrSize: row.qr_size };
}
async function executeImportQuery(connection, sql, params, metrics, kind) {
  if (!metrics) return connection.execute(sql, params);
  const startedAt = now();
  try {
    return await connection.execute(sql, params);
  } finally {
    const durationMs = elapsed(startedAt);
    metrics[`${kind}Queries`]++;
    metrics[`${kind}Ms`] += durationMs;
  }
}
async function writeValues(connection, label, metrics) {
  const values = summarize(label.rows);
  const [fields] = await executeImportQuery(connection, 'SELECT id, name, label FROM meta_fields WHERE type_document_id = ? AND deleted_at IS NULL', [label.type_document_id], metrics, 'read');
  for (const field of fields) {
    const key = Object.keys(values).find(key => normalize(key) === normalize(field.name) || normalize(key) === normalize(field.label));
    const value = key ? values[key] : '';
    // TEXT est limité en octets, pas en nombre de caractères.
    if (Buffer.byteLength(value, 'utf8') > 65535) throw fail(`Le champ ${field.label} est trop volumineux pour être enregistré.`);
    await executeImportQuery(connection, `INSERT INTO meta_field_values
      (agence_id,type_document_id,meta_field_id,numero_boite,annee,value,created_at,updated_at)
      VALUES (?,?,?,?,?,?,NOW(),NOW()) ON DUPLICATE KEY UPDATE value=VALUES(value),annee=VALUES(annee),updated_at=NOW()`,
    [label.agence_id, label.type_document_id, field.id, label.numero_boite, label.annee, value], metrics, 'write');
  }
}
async function importLabels(agenceId, typeId, groups, boxField, perf) {
  await ensureSchema();
  const connection = await pool.getConnection();
  const transactionStartedAt = now();
  const metrics = perf ? { readQueries: 0, writeQueries: 0, readMs: 0, writeMs: 0 } : null;
  try {
    await connection.beginTransaction();
    const labels = [];
    for (const group of groups) {
      validateRows(group.rows);
      if (!group.numero_boite || group.numero_boite.length > 50) throw fail('Le numéro de boîte doit contenir entre 1 et 50 caractères.');
      const label = { ...group, agence_id: agenceId, type_document_id: typeId };
      await executeImportQuery(connection, `INSERT INTO archive_labels
        (agence_id,type_document_id,numero_boite,annee,box_field,rows_json,created_at,updated_at)
        VALUES (?,?,?,?,?,?,NOW(),NOW()) ON DUPLICATE KEY UPDATE
        annee=VALUES(annee),box_field=VALUES(box_field),rows_json=VALUES(rows_json),revision=revision+1,updated_at=NOW()`,
      [agenceId,typeId,group.numero_boite,group.annee,boxField,JSON.stringify(group.rows)], metrics, 'write');
      await writeValues(connection, label, metrics);
      const [stored] = await executeImportQuery(connection, 'SELECT * FROM archive_labels WHERE agence_id=? AND type_document_id=? AND numero_boite=?', [agenceId,typeId,group.numero_boite], metrics, 'read');
      await replaceForLabel(connection, stored[0]);
      labels.push(present(stored[0]));
    }
    await connection.commit();
    if (perf) {
      perf.log('database-import-query-summary', metrics.readMs + metrics.writeMs, {
        ...metrics,
        boxes: groups.length,
        labels: labels.length,
        fieldsPerBox: groups.length ? metrics.writeQueries / groups.length - 1 : 0,
      }, 'DATABASE');
      perf.log('database-import-transaction', elapsed(transactionStartedAt), {
        boxes: groups.length,
        labels: labels.length,
        readQueries: metrics.readQueries,
        writeQueries: metrics.writeQueries,
      }, 'DATABASE');
    }
    return labels;
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}
async function listLabels(agenceId) {
  await ensureSchema();
  const [rows] = await pool.execute('SELECT * FROM archive_labels WHERE agence_id=?', [agenceId]);
  return rows.map(present);
}
async function getLabel(id) {
  await ensureSchema();
  const [rows] = await pool.execute('SELECT * FROM archive_labels WHERE id=?', [id]);
  if (!rows.length) throw fail('Étiquette introuvable.', 404);
  return present(rows[0]);
}
// Les anciens imports n'ont conservé que les valeurs agrégées. On les reprend
// telles quelles, sans inventer d'associations entre dossiers.
async function resolveLabel(agenceId, typeId, number) {
  await ensureSchema();
  const [existing] = await pool.execute('SELECT * FROM archive_labels WHERE agence_id=? AND type_document_id=? AND numero_boite=?', [agenceId,typeId,number]);
  if (existing.length) return present(existing[0]);
  const [values] = await pool.execute(`SELECT v.value,v.annee,f.name FROM meta_field_values v
    JOIN meta_fields f ON f.id=v.meta_field_id WHERE v.agence_id=? AND v.type_document_id=? AND v.numero_boite=? AND f.deleted_at IS NULL`, [agenceId,typeId,number]);
  if (!values.length) throw fail('Étiquette introuvable.',404);
  const row = Object.fromEntries(values.map(value => [value.name, value.value ?? '']));
  row.numero_boite = number;
  row.annee = values[0].annee || '';
  validateRows([row]);
  await pool.execute(`INSERT INTO archive_labels (agence_id,type_document_id,numero_boite,annee,box_field,rows_json,created_at,updated_at)
    VALUES (?,?,?,?,?,?,NOW(),NOW()) ON DUPLICATE KEY UPDATE id=id`, [agenceId,typeId,number,row.annee,'numero_boite',JSON.stringify([row])]);
  const [saved] = await pool.execute('SELECT * FROM archive_labels WHERE agence_id=? AND type_document_id=? AND numero_boite=?',[agenceId,typeId,number]);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await replaceForLabel(connection, saved[0]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  return present(saved[0]);
}
async function updateLabel(id, data) {
  validateRows(data.rows);
  const number = String(data.numero_boite ?? '').trim();
  if (!number || number.length > 50) throw fail('Numéro de boîte requis (50 caractères maximum).');
  if (data.qrEnabled !== null && typeof data.qrEnabled !== 'boolean') throw fail('Réglage QR invalide.');
  if (data.qrSize !== null && (!Number.isInteger(data.qrSize) || data.qrSize < 96 || data.qrSize > 260)) throw fail('La taille QR doit être comprise entre 96 et 260 px.');
  if (!Number.isInteger(data.revision)) throw fail('Version de l’étiquette requise.');
  await ensureSchema();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [found] = await connection.execute('SELECT * FROM archive_labels WHERE id=? FOR UPDATE', [id]);
    if (!found.length) throw fail('Étiquette introuvable.',404);
    const old = found[0];
    if (old.revision !== data.revision) throw fail('Cette étiquette a changé. Fermez puis rouvrez le formulaire avant de modifier.',409);
    const previousRows = JSON.parse(old.rows_json);
    const allowed = new Set(previousRows.flatMap(row => Object.keys(row)));
    if (data.rows.length !== previousRows.length || data.rows.some(row => Object.keys(row).some(key => !allowed.has(key))) ||
      data.rows.some((row, i) => Object.keys(previousRows[i]).some(key => !Object.prototype.hasOwnProperty.call(row,key)))) throw fail('La structure des dossiers ne peut pas être modifiée dans ce formulaire.');
    const rows = data.rows.map(row => Object.fromEntries(Object.entries(row).map(([key,value]) =>
      [key, key === old.box_field || isBox(key) ? number : value])));
    const yearKeys = [...allowed].filter(key => /anne|year/.test(normalize(key)) && !/date|destruct/.test(normalize(key)));
    const yearKey = yearKeys.find(key => normalize(key).includes('production')) || yearKeys[0];
    const years = yearKey ? [...new Set(rows.map(row => String(row[yearKey] ?? '').trim()).filter(Boolean))] : [];
    const annee = yearKey ? (years.length === 1 ? years[0] : '') : String(data.annee ?? old.annee).trim();
    if (annee.length > 10) throw fail('Année invalide (10 caractères maximum).');
    if (number !== old.numero_boite) {
      const [duplicates] = await connection.execute('SELECT id FROM meta_field_values WHERE agence_id=? AND type_document_id=? AND numero_boite=? LIMIT 1', [old.agence_id, old.type_document_id, number]);
      if (duplicates.length) throw fail('Ce numéro de boîte existe déjà pour ce type et cette agence.',409);
      await connection.execute('UPDATE meta_field_values SET numero_boite=?, updated_at=NOW() WHERE agence_id=? AND type_document_id=? AND numero_boite=?', [number, old.agence_id, old.type_document_id, old.numero_boite]);
    }
    await connection.execute(`UPDATE archive_labels SET numero_boite=?,annee=?,rows_json=?,qr_enabled=?,qr_size=?,revision=revision+1,updated_at=NOW() WHERE id=?`,
      [number,annee,JSON.stringify(rows),data.qrEnabled,data.qrSize,id]);
    await writeValues(connection, { ...old, numero_boite: number, annee, rows });
    const [saved] = await connection.execute('SELECT * FROM archive_labels WHERE id=?', [id]);
    await replaceForLabel(connection, saved[0]);
    await connection.commit();
    return { ...present(saved[0]), previousNumeroBoite: old.numero_boite };
  } catch (error) { await connection.rollback(); if (error.code === 'ER_DUP_ENTRY') throw fail('Ce numéro de boîte existe déjà.',409); throw error; }
  finally { connection.release(); }
}
async function deleteValues(where, params) {
  await ensureSchema();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [labels] = await connection.execute(`DELETE FROM archive_labels WHERE ${where}`, params);
    const [values] = await connection.execute(`DELETE FROM meta_field_values WHERE ${where}`, params);
    await connection.commit();
    return labels.affectedRows + values.affectedRows > 0;
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

// ─── Années, nouvelles boîtes et saisie de dossiers ─────────────────────────
const YEAR_RE = /(?:19|20)\d{2}/g;
// Années d'une boîte : celles de son champ « année », à défaut celles de son numéro (ex. 006/2024).
const yearsOf = (annee, numero) => {
  const fromYear = [...new Set(String(annee ?? '').match(YEAR_RE) || [])];
  return fromYear.length ? fromYear : [...new Set(String(numero ?? '').match(YEAR_RE) || [])];
};

async function listAnnees(agenceId, typeId) {
  await ensureSchema();
  const where = ['l.agence_id = ?'], params = [agenceId];
  if (typeId) { where.push('l.type_document_id = ?'); params.push(typeId); }
  const [rows] = await pool.query(`SELECT l.annee, l.numero_boite, COUNT(d.id) AS n FROM archive_labels l
    LEFT JOIN dossiers d ON d.label_id = l.id WHERE ${where.join(' AND ')} GROUP BY l.id, l.annee, l.numero_boite`, params);
  const map = new Map();
  for (const row of rows) {
    const years = yearsOf(row.annee, row.numero_boite);
    for (const year of years.length ? years : ['']) {
      const entry = map.get(year) || { annee: year, boites: 0, dossiers: 0 };
      entry.boites++; entry.dossiers += Number(row.n);
      map.set(year, entry);
    }
  }
  return [...map.values()].sort((a, b) => (a.annee === '' ? 1 : b.annee === '' ? -1 : a.annee.localeCompare(b.annee)));
}

// Numéro suivant dans l'année, au même format que les boîtes existantes (006/2024, 006 2024 ou 6).
async function nextNumber(db, agenceId, typeId, year) {
  if (!/^(?:19|20)\d{2}$/.test(String(year))) throw fail('Année invalide (4 chiffres, ex. 2025).');
  const [rows] = await db.execute('SELECT annee, numero_boite FROM archive_labels WHERE agence_id=? AND type_document_id=?', [agenceId, typeId]);
  let maxSuffixed = 0, sep = null, anySep = null, width = 3, maxPlain = 0, hasSuffixed = false, hasPlain = false;
  for (const row of rows) {
    const number = String(row.numero_boite).trim();
    const suffixed = number.match(/^(\d+)(\D*?)((?:19|20)\d{2})$/);
    if (suffixed) {
      if (anySep === null) anySep = suffixed[2];
      if (suffixed[3] === year) { hasSuffixed = true; sep = suffixed[2]; maxSuffixed = Math.max(maxSuffixed, Number(suffixed[1])); width = Math.max(width, suffixed[1].length); }
    } else if (/^\d+$/.test(number) && yearsOf(row.annee, number).includes(year)) {
      hasPlain = true; maxPlain = Math.max(maxPlain, Number(number)); width = Math.max(width, number.length);
    }
  }
  const pad = value => String(value).padStart(width, '0');
  if (hasSuffixed || !hasPlain) {
    const separator = hasSuffixed ? sep : (anySep ?? '/');
    return `${pad(maxSuffixed + 1)}${separator}${year}`;
  }
  return pad(maxPlain + 1);
}

async function suggestNumber(agenceId, typeId, year) {
  await ensureSchema();
  return { numero_boite: await nextNumber(pool, agenceId, typeId, String(year ?? '')) };
}

// Crée une boîte vide pour une année ; sans numéro fourni, le numéro suivant de l'année est attribué.
async function createBoite({ agenceId, typeId, annee, numero }) {
  await ensureSchema();
  const year = String(annee ?? '').trim();
  if (!/^(?:19|20)\d{2}$/.test(year)) throw fail('Année invalide (4 chiffres, ex. 2025).');
  const given = String(numero ?? '').trim();
  if (given.length > 50) throw fail('Le numéro de boîte doit contenir 50 caractères au maximum.');
  for (let attempt = 0; attempt < 4; attempt++) {
    const number = given || await nextNumber(pool, agenceId, typeId, year);
    try {
      const [result] = await pool.execute(`INSERT INTO archive_labels (agence_id,type_document_id,numero_boite,annee,box_field,rows_json,created_at,updated_at)
        VALUES (?,?,?,?,?,?,NOW(),NOW())`, [agenceId, typeId, number, year, 'numero_boite', '[]']);
      const [saved] = await pool.execute('SELECT * FROM archive_labels WHERE id=?', [result.insertId]);
      return present(saved[0]);
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') { if (given) throw fail('Ce numéro de boîte existe déjà pour ce service et ce type.', 409); continue; }
      if (error.code === 'ER_NO_REFERENCED_ROW_2') throw fail('Service producteur ou type de document introuvable.');
      throw error;
    }
  }
  throw fail('Impossible d\u2019attribuer un numéro de boîte, réessayez.', 409);
}

const cleanCell = value => (typeof value === 'string' ? value.trim() : value === undefined ? '' : value);
const boxKeyOf = (label, keys) => keys.find(key => key === label.box_field) || keys.find(isBox) || label.box_field || 'numero_boite';

// Ajoute un dossier (ou une journée de caisse…) dans une boîte existante.
async function addDossier(labelId, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Dossier invalide.');
  const row = {};
  for (const [key, value] of Object.entries(input)) if (!key.startsWith('_')) row[key] = cleanCell(value);
  if (!Object.values(row).some(value => String(value ?? '').trim() !== '')) throw fail('Renseignez au moins un champ du dossier.');
  validateRows([row]);
  await ensureSchema();
  const connection = await pool.getConnection();
  let label;
  try {
    await connection.beginTransaction();
    const [found] = await connection.execute('SELECT * FROM archive_labels WHERE id=? FOR UPDATE', [labelId]);
    if (!found.length) throw fail('Boîte introuvable.', 404);
    const old = found[0];
    const rows = JSON.parse(old.rows_json);
    if (rows.length >= 10000) throw fail('Cette boîte contient déjà le maximum de dossiers (10000).');
    const keys = [...new Set(rows.flatMap(item => Object.keys(item)))];
    const boxKey = boxKeyOf(old, keys);
    const next = Object.fromEntries(keys.map(key => [key, '']));
    for (const [key, value] of Object.entries(row)) if (key !== boxKey && !isBox(key)) next[key] = value;
    next[boxKey] = old.numero_boite;
    rows.push(next);
    await connection.execute('UPDATE archive_labels SET rows_json=?, revision=revision+1, updated_at=NOW() WHERE id=?', [JSON.stringify(rows), labelId]);
    await writeValues(connection, { ...old, rows });
    const [saved] = await connection.execute('SELECT * FROM archive_labels WHERE id=?', [labelId]);
    label = saved[0];
    await replaceForLabel(connection, label);
    await connection.commit();
    return dossiers.getDossierByPosition(label.id, rows.length);
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

// Modifie le contenu d'un dossier et/ou son statut / sa date de clôture.
async function updateDossier(id, body, actor) {
  const { data, statut_pret, date_cloture } = body || {};
  if (data !== undefined && (!data || typeof data !== 'object' || Array.isArray(data))) throw fail('Données du dossier invalides.');
  if (statut_pret !== undefined && statut_pret !== null && !['en_cours', 'solde'].includes(statut_pret)) throw fail('Statut invalide (attendu : en_cours ou solde).');
  if (date_cloture && !dossiers.parseDate(date_cloture)) throw fail('Date de clôture invalide (format AAAA-MM-JJ ou JJ/MM/AAAA).');
  await ensureSchema();
  let dossierId = id;
  if (data !== undefined) {
    const changes = {};
    for (const [key, value] of Object.entries(data)) if (!key.startsWith('_')) changes[key] = cleanCell(value);
    validateRows([changes]);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [targets] = await connection.execute('SELECT label_id, position FROM dossiers WHERE id=?', [id]);
      const target = targets[0];
      if (!target) throw fail('Dossier introuvable.', 404);
      const [found] = await connection.execute('SELECT * FROM archive_labels WHERE id=? FOR UPDATE', [target.label_id]);
      if (!found.length) throw fail('Boîte introuvable.', 404);
      const old = found[0];
      const rows = JSON.parse(old.rows_json);
      const index = target.position - 1;
      if (!rows[index]) throw fail('Dossier introuvable.', 404);
      const allowed = new Set(rows.flatMap(item => Object.keys(item)));
      if (Object.keys(changes).some(key => !allowed.has(key))) throw fail('La structure des dossiers ne peut pas être modifiée dans ce formulaire.');
      const next = { ...rows[index] };
      for (const [key, value] of Object.entries(changes)) if (key !== old.box_field && !isBox(key)) next[key] = value;
      rows[index] = next;
      await connection.execute('UPDATE archive_labels SET rows_json=?, revision=revision+1, updated_at=NOW() WHERE id=?', [JSON.stringify(rows), old.id]);
      await writeValues(connection, { ...old, rows });
      const [saved] = await connection.execute('SELECT * FROM archive_labels WHERE id=?', [old.id]);
      await replaceForLabel(connection, saved[0]);
      await connection.commit();
      // replaceForLabel recrée les lignes de la boîte : le dossier a changé d'identifiant.
      dossierId = (await dossiers.getDossierByPosition(old.id, target.position)).id;
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
  if (statut_pret !== undefined || date_cloture !== undefined) {
    const update = {};
    if (statut_pret !== undefined) update.statut_pret = statut_pret;
    if (date_cloture !== undefined) update.date_cloture = date_cloture;
    await dossiers.updateConservation(dossierId, update, actor);
  }
  return dossiers.getDossier(dossierId);
}
module.exports = { listAnnees, suggestNumber, createBoite, addDossier, updateDossier, ensureSchema, summarize, importLabels, listLabels, getLabel, resolveLabel, updateLabel, deleteValues };
