import React, { useEffect, useMemo, useState } from 'react';
import { StoredLabel } from '../services/labelService';
import { TypeDocument } from '../services/typeDocumentService';
import { MetaField, getMetaFieldsByType } from '../services/metaFieldService';
import {
  Dossier, DossierRow, STATUTS_PRET, StatutPret,
  addDossier, anneesDe, createBoite, getProchainNumero, updateDossier,
} from '../services/dossierService';

const apiError = (err: any, fallback: string) => err?.response?.data?.message || fallback;
const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const isBoxKey = (key: string) => /^(?:(?:n|no|num|numero)(?:de)?(?:la)?boite|boite|boxnumber|box|numbox|nobox|numerobox|(?:n|no|num|numero)?chrono)$/.test(norm(key));
const sortBoxes = (list: StoredLabel[]) =>
  [...list].sort((a, b) => String(a.numero_boite).localeCompare(String(b.numero_boite), 'fr', { numeric: true }));
// 2025-03-18 -> 18/03/2025 (format courant des fichiers Excel importés)
const isoToFr = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : iso);
const Overlay: React.FC<{ onClose: () => void; wide?: boolean; children: React.ReactNode }> = ({ onClose, wide, children }) => (
  <div className="ui-modal-overlay" onClick={onClose}>
    <div className={`ui-modal-panel ${wide ? 'max-w-2xl' : 'max-w-md'}`} onClick={(e) => e.stopPropagation()}>{children}</div>
  </div>
);
const Header: React.FC<{ title: string; onClose: () => void }> = ({ title, onClose }) => (
  <div className="ui-modal-header">
    <h2 className="ui-modal-title">{title}</h2>
    <button type="button" onClick={onClose} className="ui-icon-button text-xl" aria-label="Fermer">✕</button>
  </div>
);
const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <label className="block text-sm font-medium text-primary mb-1.5">{children}</label>
);

// ─── Nouvelle boîte : numéro attribué automatiquement dans l'année ─────────
export const NouvelleBoiteModal: React.FC<{
  agenceId: number;
  types: TypeDocument[];
  defaultTypeId?: string;
  defaultAnnee?: string;
  onClose: () => void;
  onCreated: (label: StoredLabel) => void;
}> = ({ agenceId, types, defaultTypeId, defaultAnnee, onClose, onCreated }) => {
  const [typeId, setTypeId] = useState(defaultTypeId || (types.length === 1 ? String(types[0].id) : ''));
  const [annee, setAnnee] = useState(/^\d{4}$/.test(defaultAnnee || '') ? (defaultAnnee as string) : String(new Date().getFullYear()));
  const [numero, setNumero] = useState('');
  const [suggestion, setSuggestion] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setSuggestion('');
    if (!typeId || !/^\d{4}$/.test(annee)) return;
    let annule = false;
    getProchainNumero({ agence_id: agenceId, type_document_id: Number(typeId), annee })
      .then((n) => { if (!annule) setSuggestion(n); })
      .catch(() => { if (!annule) setSuggestion(''); });
    return () => { annule = true; };
  }, [agenceId, typeId, annee]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!typeId) { setError('Choisissez le type de document.'); return; }
    setSaving(true); setError('');
    try {
      onCreated(await createBoite({ agence_id: agenceId, type_document_id: Number(typeId), annee, numero_boite: numero.trim() || undefined }));
    } catch (err: any) { setError(apiError(err, 'Impossible de créer la boîte.')); }
    finally { setSaving(false); }
  };

  return (
    <Overlay onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Header title="📦 Nouvelle boîte" onClose={onClose} />
        <div>
          <Label>Type de document *</Label>
          <select value={typeId} onChange={(e) => setTypeId(e.target.value)} className="ui-field" required>
            <option value="">Choisir…</option>
            {types.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}
          </select>
        </div>
        <div>
          <Label>Année *</Label>
          <input value={annee} onChange={(e) => setAnnee(e.target.value.trim())} inputMode="numeric" maxLength={4} className="ui-field" required />
        </div>
        <div>
          <Label>Numéro de boîte</Label>
          <input value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={50} className="ui-field" placeholder={suggestion ? `Automatique : ${suggestion}` : 'Automatique'} />
          <p className="mt-1 font-mono text-xs text-muted">
            {suggestion ? <>Prochain numéro de {annee} : <strong>{suggestion}</strong> (laissez vide pour l'utiliser).</> : 'Laissez vide : le numéro suivant de l\'année est attribué automatiquement.'}
          </p>
        </div>
        {error && <p className="text-red-600 text-xs font-mono">⚠ {error}</p>}
        <button disabled={saving} className="ui-button ui-button-primary ui-button-block ui-button-lg">{saving ? 'Création…' : 'Créer la boîte'}</button>
      </form>
    </Overlay>
  );
};

interface FieldDef { key: string; label: string; required: boolean; date: boolean }

// ─── Nouveau dossier (ou nouvelle journée de caisse) dans une boîte ───────
export const DossierFormModal: React.FC<{
  agenceId: number;
  types: TypeDocument[];
  boites: StoredLabel[];
  defaultTypeId?: string;
  defaultBoite?: StoredLabel | null;
  defaultAnnee?: string;
  onClose: () => void;
  onSaved: (info: { labelId: number; typeId: number; numero: string; annee: string }) => void;
}> = ({ agenceId, types, boites, defaultTypeId, defaultBoite, defaultAnnee, onClose, onSaved }) => {
  const locked = Boolean(defaultBoite);
  const [typeId, setTypeId] = useState(defaultBoite ? String(defaultBoite.type_document_id) : defaultTypeId || (types.length === 1 ? String(types[0].id) : ''));
  const [boiteKey, setBoiteKey] = useState(defaultBoite ? String(defaultBoite.id) : '');
  const [annee, setAnnee] = useState(/^\d{4}$/.test(defaultAnnee || '') ? (defaultAnnee as string) : String(new Date().getFullYear()));
  const [metaFields, setMetaFields] = useState<MetaField[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setMetaFields([]);
    if (!typeId) return;
    let annule = false;
    getMetaFieldsByType(Number(typeId)).then((r) => { if (!annule) setMetaFields(r.data || []); }).catch(() => { if (!annule) setMetaFields([]); });
    return () => { annule = true; };
  }, [typeId]);

  const boitesDuType = useMemo(() => sortBoxes(boites.filter((b) => String(b.type_document_id) === typeId)), [boites, typeId]);
  const selected = boitesDuType.find((b) => String(b.id) === boiteKey) || null;

  // Colonnes de référence : celles de la boîte choisie, à défaut d'une boîte du même type (mêmes noms que l'import Excel).
  const referenceRows = selected?.rows?.length ? selected.rows : boitesDuType.find((b) => b.rows?.length)?.rows || [];
  const existingKeys = useMemo(
    () => Array.from(new Set(referenceRows.flatMap((row) => Object.keys(row)))).filter((k) => !k.startsWith('_') && !isBoxKey(k)),
    [referenceRows],
  );

  const { main, extra } = useMemo(() => {
    const used = new Set<string>();
    const main: FieldDef[] = [];
    [...metaFields].filter((f) => f.visible).sort((a, b) => a.position - b.position).forEach((f) => {
      const key = existingKeys.find((k) => norm(k) === norm(f.name) || norm(k) === norm(f.label)) ?? f.name;
      if (isBoxKey(key) || used.has(key)) return;
      used.add(key);
      main.push({ key, label: f.label || f.name, required: f.required, date: String(f.field_type).toUpperCase() === 'DATE' });
    });
    if (!main.length && !existingKeys.length) {
      main.push({ key: 'reference_dossier', label: 'N° dossier', required: false, date: false }, { key: 'client', label: 'Client', required: false, date: false });
    }
    const extra: FieldDef[] = existingKeys.filter((k) => !used.has(k)).map((k) => ({ key: k, label: k, required: false, date: false }));
    return { main, extra };
  }, [metaFields, existingKeys]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!typeId) { setError('Choisissez le type de document.'); return; }
    if (!boiteKey) { setError('Choisissez la boîte, ou créez-en une nouvelle.'); return; }
    if (boiteKey === 'new' && !/^\d{4}$/.test(annee)) { setError('Année invalide (4 chiffres).'); return; }
    const missing = main.find((f) => f.required && !(values[f.key] ?? '').trim());
    if (missing) { setError(`Le champ « ${missing.label} » est obligatoire.`); return; }
    const row: DossierRow = {};
    [...main, ...extra].forEach((f) => {
      const raw = (values[f.key] ?? '').trim();
      if (raw) row[f.key] = f.date ? isoToFr(raw) : raw;
    });
    if (!Object.keys(row).length) { setError('Renseignez au moins un champ.'); return; }
    setSaving(true); setError('');
    try {
      let label = selected;
      if (boiteKey === 'new') label = await createBoite({ agence_id: agenceId, type_document_id: Number(typeId), annee });
      if (!label) throw new Error('Boîte introuvable.');
      await addDossier(label.id, row);
      onSaved({ labelId: label.id, typeId: Number(typeId), numero: String(label.numero_boite), annee: label.annee });
    } catch (err: any) { setError(apiError(err, 'Impossible d\'ajouter le dossier.')); }
    finally { setSaving(false); }
  };

  const input = (f: FieldDef) => (
    <div key={f.key}>
      <Label>{f.label}{f.required ? ' *' : ''}</Label>
      <input
        type={f.date ? 'date' : 'text'}
        value={values[f.key] ?? ''}
        onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
        className="ui-field"
      />
    </div>
  );

  return (
    <Overlay onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <Header title={defaultBoite ? `➕ Ajouter un dossier — boîte ${defaultBoite.numero_boite}` : '➕ Nouveau dossier'} onClose={onClose} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Label>Type de document *</Label>
            <select value={typeId} disabled={locked} onChange={(e) => { setTypeId(e.target.value); setBoiteKey(''); setValues({}); }} className="ui-field">
              <option value="">Choisir…</option>
              {types.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}
            </select>
          </div>
          <div>
            <Label>Boîte *</Label>
            <select value={boiteKey} disabled={locked || !typeId} onChange={(e) => setBoiteKey(e.target.value)} className="ui-field">
              <option value="">Choisir…</option>
              <option value="new">➕ Nouvelle boîte (numéro automatique)</option>
              {boitesDuType.map((b) => <option key={b.id} value={b.id}>{b.numero_boite} — {b.rows?.length ?? 0} dossier{(b.rows?.length ?? 0) > 1 ? 's' : ''}{anneesDe(b.annee, b.numero_boite)[0] ? ` · ${anneesDe(b.annee, b.numero_boite)[0]}` : ''}</option>)}
            </select>
          </div>
        </div>
        {boiteKey === 'new' && (
          <div>
            <Label>Année de la nouvelle boîte *</Label>
            <input value={annee} onChange={(e) => setAnnee(e.target.value.trim())} inputMode="numeric" maxLength={4} className="ui-field sm:w-40" />
            <p className="mt-1 font-mono text-xs text-muted">Le numéro suivant de cette année est attribué automatiquement.</p>
          </div>
        )}
        {typeId && boiteKey && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-80 overflow-y-auto pr-1">{main.map(input)}</div>
            {extra.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer font-mono text-primary">Autres colonnes ({extra.length})</summary>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-60 overflow-y-auto pr-1">{extra.map(input)}</div>
              </details>
            )}
          </>
        )}
        {error && <p className="text-red-600 text-xs font-mono">⚠ {error}</p>}
        <button disabled={saving} className="ui-button ui-button-primary ui-button-block ui-button-lg">{saving ? 'Enregistrement…' : 'Ajouter le dossier'}</button>
      </form>
    </Overlay>
  );
};

// ─── Fiche d'un dossier : modification du contenu, du statut et de la clôture ─
export const DossierEditModal: React.FC<{ dossier: Dossier; onClose: () => void; onSaved: (dossier: Dossier) => void }> = ({ dossier, onClose, onSaved }) => {
  const initial = useMemo(
    () => Object.fromEntries(Object.entries(dossier.data).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, String(v ?? '')])),
    [dossier],
  );
  const [data, setData] = useState<Record<string, string>>(initial);
  const [statut, setStatut] = useState<string>(dossier.statut_pret ?? '');
  const [cloture, setCloture] = useState(dossier.date_cloture ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const changes: DossierRow = {};
    Object.keys(data).forEach((k) => { if (!isBoxKey(k) && data[k] !== initial[k]) changes[k] = data[k]; });
    const body: Parameters<typeof updateDossier>[1] = {};
    if (Object.keys(changes).length) body.data = changes;
    if (statut !== (dossier.statut_pret ?? '')) body.statut_pret = (statut || null) as StatutPret | null;
    if (cloture !== (dossier.date_cloture ?? '')) body.date_cloture = cloture || null;
    if (!Object.keys(body).length) { onClose(); return; }
    setSaving(true); setError('');
    try { onSaved(await updateDossier(dossier.id, body)); }
    catch (err: any) { setError(apiError(err, 'Impossible d\'enregistrer.')); }
    finally { setSaving(false); }
  };

  return (
    <Overlay onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <Header title={`Dossier ${dossier.reference_dossier ?? `n° ${dossier.position}`} — boîte ${dossier.numero_boite}`} onClose={onClose} />
        <div className="max-h-72 overflow-y-auto border border-border rounded">
          <table className="w-full text-sm"><tbody>
            {Object.keys(data).map((key) => (
              <tr key={key} className="border-b border-border last:border-0">
                <th className="px-3 py-2 text-left font-mono text-xs text-muted align-middle w-2/5">{key}</th>
                <td className="px-3 py-1.5">
                  <input
                    value={data[key]}
                    disabled={isBoxKey(key)}
                    onChange={(e) => setData((d) => ({ ...d, [key]: e.target.value }))}
                    className="ui-field"
                  />
                </td>
              </tr>
            ))}
          </tbody></table>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Label>Statut du prêt</Label>
            <select value={statut} onChange={(e) => setStatut(e.target.value)} className="ui-field">
              <option value="">Non renseigné</option>
              {STATUTS_PRET.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </div>
          <div>
            <Label>Date de clôture du crédit</Label>
            <input type="date" value={cloture} onChange={(e) => setCloture(e.target.value)} className="ui-field" />
          </div>
        </div>
        <p className="font-mono text-xs text-muted">Renseigner une date de clôture marque le prêt comme soldé s'il n'a pas de statut. La durée de conservation court à partir de cette date.</p>
        {error && <p className="text-red-600 text-xs font-mono">⚠ {error}</p>}
        <button disabled={saving} className="ui-button ui-button-primary ui-button-block ui-button-lg">{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
      </form>
    </Overlay>
  );
};
