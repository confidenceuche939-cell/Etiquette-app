import React, { useState, useEffect, useMemo } from "react";
import {
  Agence,
  getAllAgences,
  createAgence,
  updateAgence,
  CATEGORIES_SERVICE,
  CategorieService,
  deleteAgence,
  deleteAgencePermanent,
} from "../services/agenceService";

interface AgenceManagerProps {
  onSelect?: (agence: Agence | null) => void;
  selectedId?: number;
}

const AgenceManager: React.FC<AgenceManagerProps> = ({ onSelect, selectedId }) => {
  const [agences, setAgences] = useState<Agence[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [agenceToDelete, setAgenceToDelete] = useState<Agence | null>(null);
  const [editingAgence, setEditingAgence] = useState<Agence | null>(null);
  const [formData, setFormData] = useState<{ nom: string; libelle: string; code: string; categorie: CategorieService }>({
    nom: "",
    libelle: "",
    code: "",
    categorie: "agence",
  });
  const [filterActive, setFilterActive] = useState<boolean | undefined>(undefined);
  // Un onglet par catégorie : on n'affiche jamais tous les services à la fois
  const [categorieActive, setCategorieActive] = useState<CategorieService>("agence");
  const [recherche, setRecherche] = useState("");
  const [page, setPage] = useState(1);
  const PAR_PAGE = 10;
  // Sélection multiple et changement de catégorie en lot
  const [selection, setSelection] = useState<Set<number>>(new Set());
  const [categorieCible, setCategorieCible] = useState<CategorieService | "">("");
  const [changementEnCours, setChangementEnCours] = useState(false);

  const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const categorieDe = (a: Agence) => (a.categorie || "agence") as CategorieService;
  const nbParCategorie = (cat: CategorieService) => agences.filter((a) => categorieDe(a) === cat).length;
  const visibles = useMemo(() => {
    const q = norm(recherche.trim());
    return agences
      .filter((a) => categorieDe(a) === categorieActive && (!q || norm(a.nom).includes(q) || norm(a.libelle || "").includes(q)))
      .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  }, [agences, categorieActive, recherche]);
  const nbPages = Math.max(1, Math.ceil(visibles.length / PAR_PAGE));
  const pageCourante = Math.min(page, nbPages);
  const pageItems = visibles.slice((pageCourante - 1) * PAR_PAGE, pageCourante * PAR_PAGE);
  const toutesLaPageCochees = pageItems.length > 0 && pageItems.every((a) => selection.has(a.id));
  const quelquesUnesCochees = pageItems.some((a) => selection.has(a.id));
  const toggleUn = (id: number) =>
    setSelection((prev) => {
      const suivant = new Set(prev);
      if (suivant.has(id)) suivant.delete(id); else suivant.add(id);
      return suivant;
    });
  const toggleLaPage = () =>
    setSelection((prev) => {
      const suivant = new Set(prev);
      if (toutesLaPageCochees) pageItems.forEach((a) => suivant.delete(a.id));
      else pageItems.forEach((a) => suivant.add(a.id));
      return suivant;
    });
  const selectionnerTousLesResultats = () => setSelection(new Set(visibles.map((a) => a.id)));
  const toutDeselectionner = () => { setSelection(new Set()); setCategorieCible(""); };

  const libelleCategorie = CATEGORIES_SERVICE.find((c) => c.value === categorieActive)?.label || "Service";

  // ─── Charger les agences ────────────────────────────────────
  useEffect(() => {
    loadAgences();
  }, [filterActive]);

  const handleChangerCategorie = async () => {
    if (!categorieCible || selection.size === 0) return;
    const ids = Array.from(selection);
    const libelleCible = CATEGORIES_SERVICE.find((c) => c.value === categorieCible)?.label.toLowerCase() || categorieCible;
    setChangementEnCours(true);
    setError("");
    setSuccess("");
    const resultats = await Promise.allSettled(ids.map((id) => updateAgence(id, { categorie: categorieCible })));
    const echecs = resultats.filter((r) => r.status === "rejected").length;
    const reussis = ids.length - echecs;
    if (reussis > 0) {
      setSuccess(`✅ ${reussis} service${reussis > 1 ? "s" : ""} déplacé${reussis > 1 ? "s" : ""} vers la catégorie « ${libelleCible} ».`);
    }
    if (echecs > 0) {
      setError(`${echecs} service${echecs > 1 ? "s n'ont" : " n'a"} pas pu être modifié${echecs > 1 ? "s" : ""}. Réessayez.`);
    }
    setSelection(new Set());
    setCategorieCible("");
    await loadAgences();
    setChangementEnCours(false);
  };

  const loadAgences = async () => {
    try {
      setLoading(true);
      setError("");
      const response = await getAllAgences(filterActive);
      if (response.success) {
        setAgences(response.data);
      }
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || "Erreur lors du chargement");
    } finally {
      setLoading(false);
    }
  };

  // ─── CRUD ────────────────────────────────────────────────────
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError("");
      setSuccess("");
      
      // ✅ Si code vide, utiliser le nom comme code
      const code = formData.code.trim() || formData.nom.toUpperCase();
      
      const agence = await createAgence(formData.nom, code, formData.categorie, formData.libelle.trim());
      setSuccess(`✅ Service producteur "${agence.nom}" créé avec succès !`);
      await loadAgences();
      closeModal();
    } catch (err: any) {
      setError(err.response?.data?.message || "Erreur lors de la création");
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAgence?.id) return;
    try {
      setError("");
      setSuccess("");
      
      // ✅ Si code vide, utiliser le nom comme code
      const code = formData.code.trim() || formData.nom.toUpperCase();
      
      const agence = await updateAgence(editingAgence.id, {
        nom: formData.nom,
        libelle: formData.libelle.trim(),
        code: code,
        categorie: formData.categorie,
      });
      setSuccess(`✅ Service producteur "${agence.nom}" mis à jour avec succès !`);
      await loadAgences();
      closeModal();
    } catch (err: any) {
      setError(err.response?.data?.message || "Erreur lors de la mise à jour");
    }
  };

  const handleDelete = async () => {
    if (!agenceToDelete?.id) return;
    try {
      setError("");
      setSuccess("");
      const success = await deleteAgence(agenceToDelete.id);
      if (success) {
        setSuccess(`✅ Agence "${agenceToDelete.nom}" désactivée avec succès !`);
        await loadAgences();
      }
      closeDeleteModal();
    } catch (err: any) {
      setError(err.response?.data?.message || "Erreur lors de la suppression");
    }
  };

  const handleDeletePermanent = async () => {
    if (!agenceToDelete?.id) return;
    if (!window.confirm(`⚠️ Voulez-vous vraiment supprimer DÉFINITIVEMENT l'agence "${agenceToDelete.nom}" ? Cette action est irréversible !`)) return;
    try {
      setError("");
      setSuccess("");
      const success = await deleteAgencePermanent(agenceToDelete.id);
      if (success) {
        setSuccess(`✅ Agence "${agenceToDelete.nom}" supprimée définitivement !`);
        await loadAgences();
      }
      closeDeleteModal();
    } catch (err: any) {
      setError(err.response?.data?.message || "Erreur lors de la suppression définitive");
    }
  };

  // ─── Modal ──────────────────────────────────────────────────
  const openModal = (agence?: Agence) => {
    if (agence) {
      setEditingAgence(agence);
      setFormData({
        nom: agence.nom,
        libelle: agence.libelle || "",
        code: agence.code || "",
        categorie: agence.categorie || "agence",
      });
    } else {
      setEditingAgence(null);
      setFormData({
        nom: "",
        libelle: "",
        code: "",
        categorie: "agence",
      });
    }
    setError("");
    setSuccess("");
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingAgence(null);
    setFormData({ nom: "", libelle: "", code: "", categorie: "agence" });
    setError("");
  };

  const openDeleteModal = (agence: Agence) => {
    setAgenceToDelete(agence);
    setIsDeleteModalOpen(true);
  };

  const closeDeleteModal = () => {
    setIsDeleteModalOpen(false);
    setAgenceToDelete(null);
  };

  // ─── Rendu ──────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-accent"></div>
      </div>
    );
  }

  return (
    <div className="ui-card ui-card-raised p-6">
      {/* En-tête */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <h2 className="text-xl font-bold text-primary">Services producteurs</h2>
        <div className="flex gap-3">
          <select
            value={filterActive === undefined ? "all" : filterActive ? "active" : "inactive"}
            onChange={(e) => {
              const val = e.target.value;
              if (val === "all") setFilterActive(undefined);
              else if (val === "active") setFilterActive(true);
              else setFilterActive(false);
            }}
            className="ui-field w-auto"
          >
            <option value="all">Toutes</option>
            <option value="active">Actives</option>
            <option value="inactive">Inactives</option>
          </select>
          <button
            onClick={() => openModal()}
            className="ui-button ui-button-primary"
          >
            <span className="text-lg font-bold">+</span> Nouveau service producteur
          </button>
        </div>
      </div>

      {/* Messages */}
      {error && (
        <div className="mb-4 bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded flex items-center gap-2">
          <span className="text-lg">❌</span> {error}
        </div>
      )}
      {success && (
        <div className="mb-4 bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded flex items-center gap-2">
          <span className="text-lg">✅</span> {success}
        </div>
      )}

      {/* Catégories */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Catégorie de service producteur" className="flex flex-wrap gap-2">
          {CATEGORIES_SERVICE.map((c) => {
            const actif = categorieActive === c.value;
            return (
              <button
                key={c.value}
                type="button"
                role="tab"
                aria-selected={actif}
                onClick={() => { setCategorieActive(c.value); setRecherche(""); setPage(1); toutDeselectionner(); }}
                className={`ui-button ui-button-sm ${actif ? "ui-button-primary" : "ui-button-secondary"}`}
              >
                {c.label}s ({nbParCategorie(c.value)})
              </button>
            );
          })}
        </div>
        <input
          type="search"
          value={recherche}
          onChange={(e) => { setRecherche(e.target.value); setPage(1); }}
          placeholder={`Rechercher parmi les ${libelleCategorie.toLowerCase()}s…`}
          aria-label="Rechercher un service producteur"
          className="ui-field w-full sm:w-72"
        />
      </div>

      {/* Actions groupées */}
      {selection.size > 0 && (
        <div role="region" aria-label="Actions sur la sélection" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3">
          <span className="font-medium text-primary">
            {selection.size} sélectionné{selection.size > 1 ? "s" : ""}
          </span>
          {selection.size < visibles.length && (
            <button type="button" onClick={selectionnerTousLesResultats} className="text-sm font-medium text-accent hover:underline">
              Sélectionner les {visibles.length} {libelleCategorie.toLowerCase()}s
            </button>
          )}
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <label htmlFor="categorie-cible" className="text-sm text-muted">Changer la catégorie en</label>
            <select
              id="categorie-cible"
              value={categorieCible}
              onChange={(e) => setCategorieCible(e.target.value as CategorieService | "")}
              disabled={changementEnCours}
              className="ui-field !min-h-10 !w-auto"
            >
              <option value="">Choisir…</option>
              {CATEGORIES_SERVICE.filter((c) => c.value !== categorieActive).map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleChangerCategorie}
              disabled={!categorieCible || changementEnCours}
              className="ui-button ui-button-primary ui-button-sm"
            >
              {changementEnCours ? "Application…" : "Appliquer"}
            </button>
            <button type="button" onClick={toutDeselectionner} disabled={changementEnCours} className="ui-button ui-button-secondary ui-button-sm">
              Tout désélectionner
            </button>
          </div>
        </div>
      )}

      {/* Tableau */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-surface border-b-2 border-border">
              {/* <th className="px-4 py-3 text-left text-sm font-semibold text-primary">ID</th> */}
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  aria-label="Sélectionner toute la page"
                  checked={toutesLaPageCochees}
                  ref={(el) => { if (el) el.indeterminate = !toutesLaPageCochees && quelquesUnesCochees; }}
                  onChange={toggleLaPage}
                  className="h-4 w-4 cursor-pointer accent-[rgb(230,57,70)]"
                />
              </th>
              <th className="px-4 py-3 text-left text-sm font-semibold text-primary">Nom</th>
              <th className="px-4 py-3 text-left text-sm font-semibold text-primary">Libellé</th>
              <th className="px-4 py-3 text-left text-sm font-semibold text-primary">Statut</th>
              <th className="px-4 py-3 text-left text-sm font-semibold text-primary">Créée le</th>
              <th className="px-4 py-3 text-left text-sm font-semibold text-primary">Actions</th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((agence) => (
              <tr 
                key={agence.id} 
                className={`border-b border-border hover:bg-surface/50 transition-colors ${
                  selectedId === agence.id || selection.has(agence.id) ? "bg-accent-light" : ""
                }`}
                onClick={() => onSelect?.(agence)}
              >
                <td className="w-10 px-4 py-3" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={`Sélectionner ${agence.nom}`}
                    checked={selection.has(agence.id)}
                    onChange={() => toggleUn(agence.id)}
                    className="h-4 w-4 cursor-pointer accent-[rgb(230,57,70)]"
                  />
                </td>
                <td className="px-4 py-3 font-medium">{agence.nom}</td>
                <td className="px-4 py-3 text-primary">{agence.libelle || <span className="text-muted">—</span>}</td>
                <td className="px-4 py-3">
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-mono font-medium ${
                      agence.active
                        ? "bg-green-100 text-green-700 border border-green-200"
                        : "bg-red-100 text-red-700 border border-red-200"
                    }`}
                  >
                    {agence.active ? "🟢 Actif" : "🔴 Inactif"}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-muted font-mono">
                  {agence.created_at ? new Date(agence.created_at).toLocaleDateString("fr-FR") : "—"}
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-2 flex-wrap">
                    <button
                      onClick={(e) => { e.stopPropagation(); openModal(agence); }}
                      className="text-blue-600 hover:text-blue-800 text-xs font-mono px-2 py-1 rounded hover:bg-blue-50 transition-colors"
                    >
                      ✏️ Modifier
                    </button>
                    {agence.active ? (
                      <button
                        onClick={(e) => { e.stopPropagation(); openDeleteModal(agence); }}
                        className="text-red-600 hover:text-red-800 text-xs font-mono px-2 py-1 rounded hover:bg-red-50 transition-colors"
                      >
                        🗑️ Désactiver
                      </button>
                    ) : (
                      <button
                        onClick={(e) => { e.stopPropagation(); openDeleteModal(agence); }}
                        className="text-red-600 hover:text-red-800 text-xs font-mono px-2 py-1 rounded hover:bg-red-50 transition-colors"
                      >
                        🗑️ Supprimer
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {pageItems.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-muted">
                  {recherche
                    ? `Aucun résultat pour « ${recherche} »`
                    : `Aucun élément dans la catégorie ${libelleCategorie.toLowerCase()}`}
                  <br />
                  <span className="text-sm">Cliquez sur « Nouveau service producteur » pour en créer un</span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Compteur et pagination */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <span>
          {visibles.length} {libelleCategorie.toLowerCase()}{visibles.length > 1 ? "s" : ""}
          {filterActive !== undefined && <span className="ml-2">({filterActive ? "actifs" : "inactifs"})</span>}
        </span>
        {nbPages > 1 && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setPage(Math.max(1, pageCourante - 1))} disabled={pageCourante === 1} className="ui-button ui-button-secondary ui-button-sm">Précédent</button>
            <span>Page {pageCourante} / {nbPages}</span>
            <button type="button" onClick={() => setPage(Math.min(nbPages, pageCourante + 1))} disabled={pageCourante === nbPages} className="ui-button ui-button-secondary ui-button-sm">Suivant</button>
          </div>
        )}
      </div>

      {/* ─── MODAL DE CRÉATION/ÉDITION ────────────────────────── */}
      {isModalOpen && (
        <div className="ui-modal-overlay" onClick={closeModal}>
          <div className="ui-modal-panel max-w-md max-h-screen overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="ui-modal-header">
              <h3 className="text-lg font-bold text-primary">
                {editingAgence ? "✏️ Modifier le service producteur" : "🏢 Nouveau service producteur"}
              </h3>
              <button type="button" onClick={closeModal} className="ui-icon-button text-xl" aria-label="Fermer">
                ✕
              </button>
            </div>

            <form onSubmit={editingAgence ? handleUpdate : handleCreate}>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-primary mb-1.5">
                    Catégorie *
                  </label>
                  <select
                    value={formData.categorie}
                    onChange={(e) => setFormData({ ...formData, categorie: e.target.value as CategorieService })}
                    className="ui-field"
                  >
                    {CATEGORIES_SERVICE.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-primary mb-1.5">
                    Nom * <span className="text-accent">(ex: Direction Générale)</span>
                  </label>
                  <input
                    type="text"
                    value={formData.nom}
                    onChange={(e) => setFormData({ ...formData, nom: e.target.value.toUpperCase() })}
                    className="ui-field"
                    placeholder="NOM DU SERVICE PRODUCTEUR"
                    required
                  />
                </div>

                <div>
                  <label htmlFor="agence-libelle" className="block text-sm font-medium text-primary mb-1.5">
                    Libellé{formData.categorie !== "service" ? " *" : ""}{" "}
                    <span className="font-normal text-muted">(nom complet affiché)</span>
                  </label>
                  <input
                    id="agence-libelle"
                    type="text"
                    value={formData.libelle}
                    onChange={(e) => setFormData({ ...formData, libelle: e.target.value })}
                    className="ui-field"
                    placeholder="Ex : Direction des Opérations"
                    maxLength={255}
                    required={formData.categorie !== "service"}
                  />
                </div>
              </div>

              {error && (
                <div className="mt-4 text-sm text-red-600 bg-red-50 px-3 py-2 rounded border border-red-200">
                  ❌ {error}
                </div>
              )}

              <div className="ui-modal-actions">
                <button
                  type="submit"
                  className="ui-button ui-button-primary flex-1"
                >
                  {editingAgence ? "💾 Mettre à jour" : "✨ Créer"}
                </button>
                <button
                  type="button"
                  onClick={closeModal}
                  className="ui-button ui-button-secondary flex-1"
                >
                  Annuler
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL DE SUPPRESSION ────────────────────────────── */}
      {isDeleteModalOpen && agenceToDelete && (
        <div className="ui-modal-overlay" onClick={closeDeleteModal}>
          <div className="ui-modal-panel max-w-md" onClick={(e) => e.stopPropagation()}>
            <div className="ui-modal-header">
              <h3 className="text-lg font-bold text-red-600">
                {agenceToDelete.active ? "🗑️ Désactiver l'agence" : "🗑️ Supprimer l'agence"}
              </h3>
              <button type="button" onClick={closeDeleteModal} className="ui-icon-button text-xl" aria-label="Fermer">
                ✕
              </button>
            </div>

            <p className="text-sm text-muted mb-2">
              {agenceToDelete.active 
                ? `Voulez-vous désactiver l'agence "${agenceToDelete.nom}" ?`
                : `Voulez-vous supprimer définitivement l'agence "${agenceToDelete.nom}" ? Cette action est irréversible !`
              }
            </p>

            <div className="mt-4 p-3 bg-surface rounded border border-border">
              <p className="text-xs font-mono">
                <strong>ID:</strong> {agenceToDelete.id}<br />
                
                <strong>Nom:</strong> {agenceToDelete.nom}
              </p>
            </div>

            <div className="ui-modal-actions">
              <button
                onClick={agenceToDelete.active ? handleDelete : handleDeletePermanent}
                className="ui-button ui-button-danger flex-1"
              >
                {agenceToDelete.active ? "🗑️ Désactiver" : "🗑️ Supprimer"}
              </button>
              <button
                onClick={closeDeleteModal}
                className="ui-button ui-button-secondary flex-1"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AgenceManager;
