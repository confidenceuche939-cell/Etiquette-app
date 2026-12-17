import { api } from './api';
import type { StoredLabel } from './labelService';

export type StatutPret = 'en_cours' | 'solde';

export const STATUTS_PRET: Array<{ value: StatutPret; label: string }> = [
  { value: 'en_cours', label: 'En cours' },
  { value: 'solde', label: 'Soldé' },
];

export interface Dossier {
  id: number;
  label_id?: number;
  agence_id: number;
  type_document_id: number;
  numero_boite: string;
  position: number;
  reference_dossier: string | null;
  client: string | null;
  annee: string;
  statut_pret: StatutPret | null;
  date_cloture: string | null; // AAAA-MM-JJ
  data: Record<string, unknown>;
}

export interface DossierASortir {
  id: number;
  agence_id: number;
  service_producteur: string;
  type_document_id: number;
  type_document: string;
  numero_boite: string;
  reference_dossier: string | null;
  client: string | null;
  date_cloture: string;
  date_echeance: string;
  en_retard: boolean;
}

export interface DossierPage<T> {
  total: number;
  items: T[];
}

export interface ConservationPage extends DossierPage<DossierASortir> {
  annee: number;
  duree_conservation: number;
}

export interface ConservationUpdate {
  statut_pret?: StatutPret | null;
  date_cloture?: string | null;
}

export const searchDossiers = async (params: {
  agence_id: number;
  type_document_id?: number;
  numero_boite?: string;
  annee?: string; // AAAA ou « none » (boîtes sans année)
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<DossierPage<Dossier>> =>
  (await api.get('/labels/dossiers', { params })).data.data;

export const getDossiersASortir = async (params: {
  annee: number;
  agence_id?: number;
  type_document_id?: number;
  limit?: number;
  offset?: number;
}): Promise<ConservationPage> =>
  (await api.get('/labels/dossiers/conservation', { params })).data.data;

export const updateConservation = async (id: number, update: ConservationUpdate) =>
  (await api.patch(`/labels/dossiers/${id}`, update)).data.data as {
    id: number;
    numero_boite: string;
    reference_dossier: string | null;
    client: string | null;
    statut_pret: StatutPret | null;
    date_cloture: string | null;
  };

export interface ImportRow {
  ligne: number;
  reference: string;
  date_cloture?: string | number | null;
  statut?: string | number | null;
}

export type ImportResultat = 'invalide' | 'introuvable' | 'ambigu';

export interface ImportDetail {
  ligne: number;
  reference: string;
  resultat: ImportResultat;
  raison: string;
}

export interface ImportReport {
  dry_run: boolean;
  total: number;
  mis_a_jour: number;
  inchanges: number;
  introuvables: number;
  ambigus: number;
  invalides: number;
  valeurs_ecrasees: number;
  details: ImportDetail[];
}

export const importConservation = async (params: {
  rows: ImportRow[];
  agence_id?: number;
  type_document_id?: number;
  dry_run: boolean;
}): Promise<ImportReport> =>
  (await api.post('/labels/dossiers/conservation/import', params)).data.data;

export interface ControleAbsent {
  reference: string;
  numero_boite: string;
  client: string | null;
}

export interface ControleReport {
  fichier_total: number;
  base_total: number;
  base_sans_reference: number;
  presents: number;
  manquants_en_base: { total: number; items: string[] };
  absents_du_fichier: { total: number; items: ControleAbsent[] };
}

export const controleDossiers = async (params: {
  references: string[];
  agence_id: number;
  type_document_id?: number;
}): Promise<ControleReport> =>
  (await api.post('/labels/dossiers/controle', params)).data.data;

export type JournalAction = 'manuel' | 'import_fichier';

export interface JournalEntry {
  id: number;
  created_at: string; // AAAA-MM-JJ HH:MM:SS
  utilisateur: string;
  action: JournalAction;
  agence_id: number;
  service_producteur: string | null;
  numero_boite: string;
  reference_dossier: string | null;
  ancien_statut: StatutPret | null;
  ancienne_date: string | null;
  nouveau_statut: StatutPret | null;
  nouvelle_date: string | null;
}

export const getJournal = async (params: {
  agence_id?: number;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<DossierPage<JournalEntry>> =>
  (await api.get('/labels/dossiers/journal', { params })).data.data;

// ─── Années, nouvelles boîtes, ajout et modification de dossiers ───────────

export interface AnneeInfo {
  annee: string; // « » = boîtes sans année
  boites: number;
  dossiers: number;
}

// Années d'une boîte : celles de son champ « année », à défaut celles de son numéro (ex. 006/2024).
export const anneesDe = (annee: string | null | undefined, numero: string | null | undefined): string[] => {
  const re = /(?:19|20)\d{2}/g;
  const fromYear = Array.from(new Set(String(annee ?? '').match(re) || []));
  return fromYear.length ? fromYear : Array.from(new Set(String(numero ?? '').match(re) || []));
};

export const getAnnees = async (params: { agence_id: number; type_document_id?: number }): Promise<AnneeInfo[]> =>
  (await api.get('/labels/dossiers/annees', { params })).data.data;

export const getProchainNumero = async (params: { agence_id: number; type_document_id: number; annee: string }): Promise<string> =>
  (await api.get('/labels/prochain-numero', { params })).data.data.numero_boite;

export const createBoite = async (body: { agence_id: number; type_document_id: number; annee: string; numero_boite?: string }): Promise<StoredLabel> =>
  (await api.post('/labels/boites', body)).data.data;

export type DossierRow = Record<string, string | number | null>;

export const addDossier = async (labelId: number, row: DossierRow): Promise<Dossier> =>
  (await api.post(`/labels/${labelId}/dossiers`, { row })).data.data;

export const updateDossier = async (
  id: number,
  body: { data?: DossierRow; statut_pret?: StatutPret | null; date_cloture?: string | null },
): Promise<Dossier> => (await api.put(`/labels/dossiers/${id}`, body)).data.data;
