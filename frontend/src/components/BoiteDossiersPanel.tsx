import React, { useEffect, useMemo, useState } from 'react';
import { Dossier, searchDossiers } from '../services/dossierService';
import { MetaField, getMetaFieldsByType } from '../services/metaFieldService';

interface Props {
  agenceId: number;
  typeId: number;
  numeroBoite: string;
  refreshKey?: number;
  onAdd?: () => void;
  onEdit?: (dossier: Dossier) => void;
}

const FIXED: Array<{ key: string; label: string }> = [
  { key: 'reference_dossier', label: 'N° dossier' },
  { key: 'client', label: 'Client' },
];
const PAGE = 200;

const storageKey = (typeId: number) => `etiquette_colonnes_boite_${typeId}`;
const readSaved = (typeId: number): string[] | null => {
  try {
    const raw = localStorage.getItem(storageKey(typeId));
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.map(String) : null;
  } catch { return null; }
};

const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const valueOf = (dossier: Dossier, key: string): string => {
  if (key === 'statut_pret') return dossier.statut_pret === 'solde' ? 'Soldé' : dossier.statut_pret === 'en_cours' ? 'En cours' : '';
  if (key in dossier && FIXED.some(f => f.key === key)) return String((dossier as any)[key] ?? '');
  return String(dossier.data?.[key] ?? '');
};

// Contenu d'une boîte : un dossier par ligne, avec choix des colonnes à afficher.
export default function BoiteDossiersPanel({ agenceId, typeId, numeroBoite, refreshKey = 0, onAdd, onEdit }: Props) {
  const [items, setItems] = useState<Dossier[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[] | null>(() => readSaved(typeId));
  const [metaFields, setMetaFields] = useState<MetaField[]>([]);

  useEffect(() => {
    let annule = false;
    setLoading(true);
    setError('');
    searchDossiers({ agence_id: agenceId, type_document_id: typeId, numero_boite: numeroBoite, limit: PAGE })
      .then(page => { if (!annule) { setItems(page.items); setTotal(page.total); } })
      .catch(() => { if (!annule) setError('Impossible de charger les dossiers de cette boîte.'); })
      .finally(() => { if (!annule) setLoading(false); });
    return () => { annule = true; };
  }, [agenceId, typeId, numeroBoite, refreshKey]);

  // Champs définis pour ce type (écran « Types » > Champs) : ils donnent les colonnes par défaut.
  useEffect(() => {
    let annule = false;
    getMetaFieldsByType(typeId)
      .then(r => { if (!annule) setMetaFields(r.data || []); })
      .catch(() => { if (!annule) setMetaFields([]); });
    return () => { annule = true; };
  }, [typeId]);

  const available = useMemo(() => {
    const dataKeys = Array.from(new Set(items.flatMap(d => Object.keys(d.data || {}))))
      .filter(key => !key.startsWith('_'));
    return [...FIXED, ...dataKeys.map(key => ({ key, label: key }))];
  }, [items]);

  const defaultKeys = useMemo(() => {
    const keys: string[] = [];
    [...metaFields]
      .filter(f => f.visible)
      .sort((a, b) => a.position - b.position)
      .forEach(field => {
        const match = available.find(c => !FIXED.some(f => f.key === c.key) && (norm(c.key) === norm(field.name) || norm(c.key) === norm(field.label)));
        if (match && !keys.includes(match.key)) keys.push(match.key);
      });
    return keys.length ? ['reference_dossier', ...keys.filter(k => k !== 'reference_dossier')] : available.slice(0, 6).map(c => c.key);
  }, [metaFields, available]);

  const columns = useMemo(() => {
    const keys = selected ?? defaultKeys;
    return available.filter(c => keys.includes(c.key));
  }, [available, selected, defaultKeys]);

  const toggle = (key: string) => {
    const current = selected ?? defaultKeys;
    const next = current.includes(key) ? current.filter(k => k !== key) : [...current, key];
    setSelected(next);
    try { localStorage.setItem(storageKey(typeId), JSON.stringify(next)); } catch { /* stockage indisponible */ }
  };

  const reset = () => {
    setSelected(null);
    try { localStorage.removeItem(storageKey(typeId)); } catch { /* stockage indisponible */ }
  };

  if (loading) return <p className="p-3 text-sm font-mono text-muted animate-pulse">⏳ Chargement des dossiers…</p>;
  if (error) return <p className="p-3 text-sm font-mono text-red-600">{error}</p>;
  const addButton = onAdd && (
    <button type="button" onClick={onAdd} className="ui-button ui-button-sm ui-button-primary">➕ Ajouter un dossier dans cette boîte</button>
  );
  if (!items.length) {
    return (
      <div className="p-3 space-y-3 border-t border-border">
        <p className="text-sm font-mono text-amber-700">La boîte {numeroBoite} est vide. Ajoutez-y un dossier, ou importez son fichier Excel.</p>
        {addButton}
      </div>
    );
  }

  return (
    <div className="p-3 space-y-3 border-t border-border">
      <details className="text-sm font-mono">
        <summary className="cursor-pointer font-semibold text-primary">Colonnes à afficher ({columns.length}/{available.length})</summary>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {available.map(col => (
            <label key={col.key} className="flex items-center gap-1">
              <input type="checkbox" checked={columns.some(c => c.key === col.key)} onChange={() => toggle(col.key)} />
              {col.label}
            </label>
          ))}
        </div>
        {selected && (
          <button type="button" className="mt-2 underline text-primary" onClick={reset}>
            Rétablir les colonnes définies pour ce type
          </button>
        )}
      </details>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-mono text-muted">
          Boîte {numeroBoite} · {total} dossier{total > 1 ? 's' : ''}{total > items.length ? ` (les ${items.length} premiers affichés)` : ''}
        </p>
        {addButton}
      </div>
      <div className="max-w-full overflow-x-auto border rounded">
        <table className="min-w-full w-max text-sm font-mono border-collapse">
          <thead className="bg-gray-100">
            <tr>{onEdit && <th className="px-3 py-2 border-b border-r border-dotted"></th>}{columns.map(col => <th key={col.key} className="text-left px-3 py-2 border-b border-r border-dotted whitespace-nowrap">{col.label}</th>)}</tr>
          </thead>
          <tbody>
            {items.map(d => (
              <tr key={d.id} className="odd:bg-white even:bg-gray-50">
                {onEdit && <td className="align-top px-3 py-2 border-b border-r border-dotted"><button type="button" onClick={() => onEdit(d)} className="text-blue-600 text-xs hover:underline whitespace-nowrap">✏️ Modifier</button></td>}
                {columns.map(col => <td key={col.key} className="align-top px-3 py-2 border-b border-r border-dotted whitespace-pre">{valueOf(d, col.key) || '—'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
