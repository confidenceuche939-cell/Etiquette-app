import React, { useCallback, useEffect, useRef, useState } from "react";
import { Agence, CATEGORIES_SERVICE, getAllAgences } from "../services/agenceService";
import BoiteDossiersPanel from "../components/BoiteDossiersPanel";
import ServiceSelect from "../components/ServiceSelect";
import { StoredLabel, listLabels } from "../services/labelService";
import { DossierEditModal, DossierFormModal, NouvelleBoiteModal } from "../components/DossierForms";
import ConservationImport from "../components/ConservationImport";
import ControleDossiers from "../components/ControleDossiers";
import JournalDossiers from "../components/JournalDossiers";
import { useAuth } from "../contexts/AuthContext";
import { TypeDocument, getTypesByAgence } from "../services/typeDocumentService";
import {
  AnneeInfo, ConservationPage, Dossier, DossierASortir, STATUTS_PRET, StatutPret,
  anneesDe, getAnnees, getDossiersASortir, searchDossiers,
} from "../services/dossierService";

const PAGE_SIZE = 50;
const EXPORT_PAGE_SIZE = 500;
type Tab = "recherche" | "a-sortir" | "import" | "controle" | "historique";

const formatDate = (value: string | null | undefined) =>
  value ? new Date(`${value}T00:00:00`).toLocaleDateString("fr-FR") : "—";
const statutLabel = (value: StatutPret | null) => STATUTS_PRET.find((item) => item.value === value)?.label ?? "Non renseigné";
const apiError = (err: any, fallback: string) => err?.response?.data?.message || fallback;
const csvCell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;

const StatutBadge: React.FC<{ value: StatutPret | null }> = ({ value }) => (
  <span className={`px-2 py-1 rounded text-xs font-mono ${value === "solde" ? "bg-green-100 text-green-700" : value === "en_cours" ? "bg-blue-50 text-blue-700" : "bg-surface text-muted"}`}>
    {statutLabel(value)}
  </span>
);

const Pager: React.FC<{ total: number; offset: number; onChange: (offset: number) => void }> = ({ total, offset, onChange }) => {
  if (total <= PAGE_SIZE) return null;
  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const pages = Math.ceil(total / PAGE_SIZE);
  return (
    <div className="flex items-center justify-between gap-4 mt-4">
      <p className="font-mono text-xs text-muted">Page {page} / {pages}</p>
      <div className="flex gap-2">
        <button type="button" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - PAGE_SIZE))} className="ui-button ui-button-secondary ui-button-sm">← Précédent</button>
        <button type="button" disabled={offset + PAGE_SIZE >= total} onClick={() => onChange(offset + PAGE_SIZE)} className="ui-button ui-button-secondary ui-button-sm">Suivant →</button>
      </div>
    </div>
  );
};

const DossiersPage: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [tab, setTab] = useState<Tab>("recherche");
  const [agences, setAgences] = useState<Agence[]>([]);
  const [types, setTypes] = useState<TypeDocument[]>([]);
  const [categorie, setCategorie] = useState("");
  const [vue, setVue] = useState<"dossiers" | "boites">("dossiers");
  const [boites, setBoites] = useState<StoredLabel[]>([]);
  const [boiteOuverte, setBoiteOuverte] = useState<string | null>(null);
  const [boitesVisibles, setBoitesVisibles] = useState(100);
  const [agenceId, setAgenceId] = useState("");
  const [typeId, setTypeId] = useState("");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<{ total: number; items: Dossier[] }>({ total: 0, items: [] });
  const [selected, setSelected] = useState<Dossier | null>(null);
  const [annees, setAnnees] = useState<AnneeInfo[]>([]);
  const [anneeVue, setAnneeVue] = useState(""); // "" = toutes, "2025", ou "none" (sans année)
  const [refreshKey, setRefreshKey] = useState(0);
  const [formDossier, setFormDossier] = useState<{ boite: StoredLabel | null } | null>(null);
  const [nouvelleBoite, setNouvelleBoite] = useState(false);

  const [annee, setAnnee] = useState(new Date().getFullYear());
  const [sortir, setSortir] = useState<ConservationPage | null>(null);
  const [sortirOffset, setSortirOffset] = useState(0);

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const requestId = useRef(0);

  useEffect(() => {
    getAllAgences(true).then((response) => setAgences(response.data)).catch((err) => setError(apiError(err, "Impossible de charger les services producteurs.")));
  }, []);

  // Vue « par boîte » (et formulaire d'ajout) : les boîtes du service choisi.
  const besoinBoites = vue === "boites" || formDossier !== null;
  useEffect(() => { setBoiteOuverte(null); setBoitesVisibles(100); }, [agenceId]);
  useEffect(() => {
    if (!besoinBoites || !agenceId) { setBoites([]); return; }
    let annule = false;
    listLabels(Number(agenceId)).then((labels) => { if (!annule) setBoites(labels); }).catch(() => { if (!annule) setBoites([]); });
    return () => { annule = true; };
  }, [besoinBoites, agenceId, refreshKey]);

  // Années disponibles (avec le nombre de boîtes et de dossiers) pour le service / type choisi.
  useEffect(() => { setAnneeVue(""); }, [agenceId]);
  useEffect(() => {
    if (!agenceId) { setAnnees([]); return; }
    let annule = false;
    getAnnees({ agence_id: Number(agenceId), type_document_id: typeId ? Number(typeId) : undefined })
      .then((list) => { if (!annule) setAnnees(list); })
      .catch(() => { if (!annule) setAnnees([]); });
    return () => { annule = true; };
  }, [agenceId, typeId, refreshKey]);

  useEffect(() => {
    setTypeId(""); setTypes([]);
    if (!agenceId) return;
    getTypesByAgence(Number(agenceId)).then((response) => setTypes(response.data)).catch(() => setTypes([]));
  }, [agenceId]);

  useEffect(() => { const timer = setTimeout(() => setDebounced(query.trim()), 350); return () => clearTimeout(timer); }, [query]);
  useEffect(() => { setOffset(0); }, [agenceId, typeId, debounced, anneeVue]);
  useEffect(() => { setSortirOffset(0); }, [agenceId, typeId, annee]);

  const load = useCallback(async () => {
    const current = ++requestId.current;
    setError("");
    if (tab === "import" || tab === "controle" || tab === "historique") return;
    try {
      if (tab === "recherche") {
        if (!agenceId) { setResult({ total: 0, items: [] }); return; }
        setLoading(true);
        const data = await searchDossiers({ agence_id: Number(agenceId), type_document_id: typeId ? Number(typeId) : undefined, annee: anneeVue || undefined, q: debounced || undefined, limit: PAGE_SIZE, offset });
        if (current === requestId.current) setResult(data);
      } else {
        setLoading(true);
        const data = await getDossiersASortir({ annee, agence_id: agenceId ? Number(agenceId) : undefined, type_document_id: typeId ? Number(typeId) : undefined, limit: PAGE_SIZE, offset: sortirOffset });
        if (current === requestId.current) setSortir(data);
      }
    } catch (err: any) {
      if (current === requestId.current) setError(apiError(err, "Impossible de charger les dossiers."));
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [tab, agenceId, typeId, debounced, offset, annee, sortirOffset, anneeVue, refreshKey]);
  useEffect(() => { load(); }, [load]);

  const exportCsv = async () => {
    setExporting(true); setError(""); setMessage("");
    try {
      const rows: DossierASortir[] = [];
      let total = 0, skip = 0, duree = 20;
      do {
        const page = await getDossiersASortir({ annee, agence_id: agenceId ? Number(agenceId) : undefined, type_document_id: typeId ? Number(typeId) : undefined, limit: EXPORT_PAGE_SIZE, offset: skip });
        rows.push(...page.items); total = page.total; duree = page.duree_conservation; skip += EXPORT_PAGE_SIZE;
        if (!page.items.length) break;
      } while (rows.length < total);
      const header = ["Service producteur", "Type de document", "Boîte", "Dossier", "Client", "Date de clôture", "Échéance", "En retard"];
      const lines = rows.map((row) => [row.service_producteur, row.type_document, row.numero_boite, row.reference_dossier, row.client, formatDate(row.date_cloture), formatDate(row.date_echeance), row.en_retard ? "Oui" : "Non"].map(csvCell).join(";"));
      const blob = new Blob(["\uFEFF" + [header.map(csvCell).join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob); link.download = `dossiers-a-sortir-${annee}.csv`; link.click();
      URL.revokeObjectURL(link.href);
      setMessage(`✅ ${rows.length} dossier${rows.length > 1 ? "s" : ""} exporté${rows.length > 1 ? "s" : ""} (conservation : ${duree} ans après la clôture).`);
    } catch (err: any) { setError(apiError(err, "Export impossible.")); }
    finally { setExporting(false); }
  };

  const refresh = () => setRefreshKey((n) => n + 1);
  const onSaved = (_dossier: Dossier) => {
    setSelected(null); refresh(); setMessage("✅ Dossier mis à jour.");
  };
  const onBoiteCreee = (label: StoredLabel) => {
    setNouvelleBoite(false);
    setTypeId(String(label.type_document_id));
    setAnneeVue(anneesDe(label.annee, label.numero_boite)[0] || "");
    setVue("boites");
    setBoiteOuverte(`${label.type_document_id}-${label.numero_boite}`);
    refresh(); setMessage(`✅ Boîte ${label.numero_boite} créée. Ajoutez-y maintenant ses dossiers.`);
  };
  const onDossierAjoute = (info: { labelId: number; typeId: number; numero: string; annee: string }) => {
    setFormDossier(null);
    setTypeId(String(info.typeId));
    setVue("boites");
    setBoiteOuverte(`${info.typeId}-${info.numero}`);
    refresh(); setMessage(`✅ Dossier ajouté à la boîte ${info.numero}.`);
  };

  const years = Array.from({ length: 12 }, (_, index) => new Date().getFullYear() - 2 + index);
  const th = "px-4 py-3 text-left text-sm font-semibold text-primary";

  return (
    <div className="w-full">
      <div className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight text-primary">Dossiers</h1>
        <p className="text-base text-muted mt-1">Retrouvez un dossier de crédit sans recharger de fichier et suivez les dossiers à sortir selon la durée de conservation.</p>
      </div>

      <div className="ui-card ui-card-raised p-6">
        <div className="flex gap-2 mb-6" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "recherche"} onClick={() => setTab("recherche")} className={`ui-button ui-button-sm ${tab === "recherche" ? "ui-button-primary" : "ui-button-secondary"}`}>Recherche</button>
          <button type="button" role="tab" aria-selected={tab === "a-sortir"} onClick={() => setTab("a-sortir")} className={`ui-button ui-button-sm ${tab === "a-sortir" ? "ui-button-primary" : "ui-button-secondary"}`}>À sortir (conservation)</button>
          {isAdmin && <button type="button" role="tab" aria-selected={tab === "import"} onClick={() => setTab("import")} className={`ui-button ui-button-sm ${tab === "import" ? "ui-button-primary" : "ui-button-secondary"}`}>Importer des clôtures</button>}
          <button type="button" role="tab" aria-selected={tab === "controle"} onClick={() => setTab("controle")} className={`ui-button ui-button-sm ${tab === "controle" ? "ui-button-primary" : "ui-button-secondary"}`}>Contrôle</button>
          <button type="button" role="tab" aria-selected={tab === "historique"} onClick={() => setTab("historique")} className={`ui-button ui-button-sm ${tab === "historique" ? "ui-button-primary" : "ui-button-secondary"}`}>Historique</button>
        </div>

        {tab === "import" && isAdmin ? <ConservationImport agences={agences} /> : tab === "controle" ? <ControleDossiers agences={agences} /> : tab === "historique" ? <JournalDossiers agences={agences} /> : <>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-6">
          <div>
            <label className="block text-sm font-medium text-primary mb-1.5">Catégorie</label>
            <select value={categorie} onChange={(e) => { setCategorie(e.target.value); setAgenceId(""); }} className="ui-field">
              <option value="">{tab === "a-sortir" ? "Toutes les catégories" : "Choisir…"}</option>
              {CATEGORIES_SERVICE.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-primary mb-1.5">Service producteur{tab === "a-sortir" ? " (optionnel)" : ""}</label>
            <ServiceSelect
              agences={agences.filter((a) => !categorie || (a.categorie || "agence") === categorie)}
              value={agenceId ? Number(agenceId) : null}
              onChange={(id) => setAgenceId(id ? String(id) : "")}
              disabled={tab === "recherche" && !categorie}
              allLabel={tab === "a-sortir" ? "Tous les services" : undefined}
              placeholder="Choisir…"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-primary mb-1.5">Type de document</label>
            <select value={typeId} onChange={(e) => setTypeId(e.target.value)} disabled={!agenceId} className="ui-field">
              <option value="">Tous les types</option>
              {types.map((type) => <option key={type.id} value={type.id}>{type.nom}</option>)}
            </select>
          </div>
          {tab === "recherche" ? (
            <div>
              <label className="block text-sm font-medium text-primary mb-1.5">Recherche (dossier, client, boîte…)</label>
              <input value={query} onChange={(e) => setQuery(e.target.value)} disabled={!agenceId} placeholder="Ex. DOS-2015-001, nom du client, n° de boîte" className="ui-field" />
            </div>
          ) : (
            <>
              <div>
                <label className="block text-sm font-medium text-primary mb-1.5">À sortir au plus tard en</label>
                <select value={annee} onChange={(e) => setAnnee(Number(e.target.value))} className="ui-field">
                  {years.map((year) => <option key={year} value={year}>{year}</option>)}
                </select>
              </div>
              <div className="flex items-end">
                <button type="button" onClick={exportCsv} disabled={exporting || !sortir?.total} className="ui-button ui-button-secondary ui-button-sm w-full">{exporting ? "Export…" : "⬇ Exporter en CSV"}</button>
              </div>
            </>
          )}
        </div>

        {error && <div className="mb-4 bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded font-mono text-sm">⚠ {error}</div>}
        {message && <div className="mb-4 bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded font-mono text-sm">{message}</div>}

        {tab === "recherche" ? (
          !agenceId ? <div className="py-12 text-center font-mono text-muted">Choisissez une catégorie puis un service producteur pour afficher ses dossiers.</div>
          : <>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <span className="font-mono text-xs text-muted mr-1">Année :</span>
            <button type="button" onClick={() => setAnneeVue("")} className={`ui-button ui-button-sm ${anneeVue === "" ? "ui-button-primary" : "ui-button-secondary"}`}>Toutes</button>
            {(() => {
              // Les années récentes restent en boutons ; les plus anciennes passent dans une liste déroulante.
              const RECENTES = 4;
              const datees = annees.filter((item) => item.annee);
              const sansAnnee = annees.find((item) => !item.annee);
              const recentes = datees.slice(-RECENTES);
              const anciennes = datees.slice(0, Math.max(datees.length - RECENTES, 0));
              const ancienneChoisie = anciennes.some((item) => item.annee === anneeVue);
              const resume = (item: AnneeInfo) => `${item.boites} boîte${item.boites > 1 ? "s" : ""} · ${item.dossiers} dossier${item.dossiers > 1 ? "s" : ""}`;
              const bouton = (item: AnneeInfo) => {
                const valeur = item.annee || "none";
                return (
                  <button key={valeur} type="button" onClick={() => setAnneeVue(valeur)} title={resume(item)} className={`ui-button ui-button-sm ${anneeVue === valeur ? "ui-button-primary" : "ui-button-secondary"}`}>
                    {item.annee || "Sans année"} <span className="opacity-70 font-normal">({item.boites})</span>
                  </button>
                );
              };
              return (
                <>
                  {anciennes.length > 0 && (
                    <select
                      value={ancienneChoisie ? anneeVue : ""}
                      onChange={(e) => e.target.value && setAnneeVue(e.target.value)}
                      style={{ width: "auto" }}
                      className={`ui-field ${ancienneChoisie ? "font-bold" : ""}`}
                      aria-label="Années précédentes"
                    >
                      <option value="">Années précédentes ({anciennes.length})…</option>
                      {[...anciennes].reverse().map((item) => <option key={item.annee} value={item.annee}>{item.annee} — {resume(item)}</option>)}
                    </select>
                  )}
                  {recentes.map(bouton)}
                  {sansAnnee && bouton(sansAnnee)}
                </>
              );
            })()}
            {!annees.length && <span className="font-mono text-xs text-muted">Aucune année pour ce service.</span>}
          </div>
          <div className="flex flex-wrap gap-2 mb-4">
            <button type="button" onClick={() => setVue("dossiers")} className={`ui-button ui-button-sm ${vue === "dossiers" ? "ui-button-primary" : "ui-button-secondary"}`}>Voir les dossiers</button>
            <button type="button" onClick={() => setVue("boites")} className={`ui-button ui-button-sm ${vue === "boites" ? "ui-button-primary" : "ui-button-secondary"}`}>Voir les boîtes</button>
            <span className="ml-auto flex gap-2">
              <button type="button" onClick={() => setNouvelleBoite(true)} className="ui-button ui-button-sm ui-button-secondary">➕ Nouvelle boîte</button>
              <button type="button" onClick={() => setFormDossier({ boite: null })} className="ui-button ui-button-sm ui-button-primary">➕ Nouveau dossier</button>
            </span>
          </div>
          {vue === "boites" ? (() => {
            const filtrees = boites
              .filter((b) => !typeId || String(b.type_document_id) === typeId)
              .filter((b) => {
                if (!anneeVue) return true;
                const years = anneesDe(b.annee, b.numero_boite);
                return anneeVue === "none" ? years.length === 0 : years.includes(anneeVue);
              })
              .filter((b) => !debounced || String(b.numero_boite).toLowerCase().includes(debounced.toLowerCase()))
              .sort((a, b) => String(a.numero_boite).localeCompare(String(b.numero_boite), "fr", { numeric: true }));
            return !filtrees.length ? <div className="py-12 text-center font-mono text-muted">Aucune boîte trouvée.</div> : (
              <div className="space-y-3">
                <p className="font-mono text-sm text-muted">{filtrees.length} boîte{filtrees.length > 1 ? "s" : ""}</p>
                {filtrees.slice(0, boitesVisibles).map((b) => {
                  const cle = `${b.type_document_id}-${b.numero_boite}`;
                  const ouverte = boiteOuverte === cle;
                  return (
                    <div key={cle} className="border border-border rounded bg-white">
                      <div className="flex items-center justify-between px-4 py-3">
                        <span className="font-mono font-bold text-primary">📦 {b.numero_boite}<span className="ml-3 text-muted font-normal">{b.rows?.length ?? 0} dossier{(b.rows?.length ?? 0) > 1 ? "s" : ""}</span>{anneesDe(b.annee, b.numero_boite)[0] && <span className="ml-3 text-muted font-normal">{anneesDe(b.annee, b.numero_boite)[0]}</span>}</span>
                        <button type="button" onClick={() => setBoiteOuverte(ouverte ? null : cle)} className="ui-button ui-button-sm ui-button-secondary">{ouverte ? "Fermer la boîte" : "📂 Ouvrir la boîte"}</button>
                      </div>
                      {ouverte && <BoiteDossiersPanel agenceId={Number(agenceId)} typeId={b.type_document_id} numeroBoite={String(b.numero_boite)} refreshKey={refreshKey} onAdd={() => setFormDossier({ boite: b })} onEdit={setSelected} />}
                    </div>
                  );
                })}
                {filtrees.length > boitesVisibles && <button type="button" onClick={() => setBoitesVisibles(boitesVisibles + 100)} className="ui-button ui-button-secondary ui-button-sm">Afficher 100 boîtes de plus</button>}
              </div>
            );
          })()
          : loading && !result.items.length ? <div className="py-12 text-center font-mono text-muted">Chargement…</div>
          : !result.items.length ? <div className="py-12 text-center font-mono text-muted">Aucun dossier trouvé.</div>
          : <>
            <p className="font-mono text-xs text-muted mb-3">{result.total} dossier{result.total > 1 ? "s" : ""}</p>
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="bg-surface border-b border-border"><th className={th}>Boîte</th><th className={th}>Dossier</th><th className={th}>Client</th><th className={th}>Actions</th></tr></thead>
              <tbody>{result.items.map((dossier) => (
                <tr key={dossier.id} className="border-b border-border hover:bg-surface/50">
                  <td className="px-4 py-3 font-mono text-xs">{dossier.numero_boite}</td>
                  <td className="px-4 py-3">{dossier.reference_dossier ?? <span className="text-muted">—</span>}</td>
                  <td className="px-4 py-3">{dossier.client ?? <span className="text-muted">—</span>}</td>
                  <td className="px-4 py-3"><button type="button" onClick={() => setSelected(dossier)} className="text-blue-600 text-xs font-mono hover:underline">Voir / modifier</button></td>
                </tr>
              ))}</tbody>
            </table></div>
            <Pager total={result.total} offset={offset} onChange={setOffset} />
          </>}</>
        ) : (
          loading && !sortir ? <div className="py-12 text-center font-mono text-muted">Chargement…</div>
          : !sortir?.total ? <div className="py-12 text-center font-mono text-muted">Aucun dossier à sortir pour {annee}.</div>
          : <>
            <p className="font-mono text-xs text-muted mb-3">{sortir.total} dossier{sortir.total > 1 ? "s" : ""} à sortir au plus tard en {sortir.annee} — conservation de {sortir.duree_conservation} ans après la clôture du crédit.</p>
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="bg-surface border-b border-border"><th className={th}>Service producteur</th><th className={th}>Type</th><th className={th}>Boîte</th><th className={th}>Dossier</th><th className={th}>Client</th><th className={th}>Clôture</th><th className={th}>Échéance</th></tr></thead>
              <tbody>{sortir.items.map((item) => (
                <tr key={item.id} className="border-b border-border hover:bg-surface/50">
                  <td className="px-4 py-3">{item.service_producteur}</td>
                  <td className="px-4 py-3">{item.type_document}</td>
                  <td className="px-4 py-3 font-mono text-xs">{item.numero_boite}</td>
                  <td className="px-4 py-3">{item.reference_dossier ?? <span className="text-muted">—</span>}</td>
                  <td className="px-4 py-3">{item.client ?? <span className="text-muted">—</span>}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted">{formatDate(item.date_cloture)}</td>
                  <td className="px-4 py-3"><span className="font-mono text-xs">{formatDate(item.date_echeance)}</span>{item.en_retard && <span className="ml-2 px-2 py-1 rounded text-xs font-mono bg-red-100 text-red-700">En retard</span>}</td>
                </tr>
              ))}</tbody>
            </table></div>
            <Pager total={sortir.total} offset={sortirOffset} onChange={setSortirOffset} />
          </>
        )}
        </>}
      </div>

      {selected && <DossierEditModal dossier={selected} onClose={() => setSelected(null)} onSaved={onSaved} />}
      {nouvelleBoite && agenceId && <NouvelleBoiteModal agenceId={Number(agenceId)} types={types} defaultTypeId={typeId} defaultAnnee={anneeVue} onClose={() => setNouvelleBoite(false)} onCreated={onBoiteCreee} />}
      {formDossier && agenceId && <DossierFormModal agenceId={Number(agenceId)} types={types} boites={boites} defaultTypeId={typeId} defaultBoite={formDossier.boite} defaultAnnee={anneeVue} onClose={() => setFormDossier(null)} onSaved={onDossierAjoute} />}
    </div>
  );
};

export default DossiersPage;