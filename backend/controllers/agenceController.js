const { 
  AgenceModel, 
  TypeDocumentModel, 
  MetaFieldModel, 
  MetaFieldValueModel 
} = require("../models");

// ─── GET /api/agences ─────────────────────────────────────────
// Récupère toutes les agences (avec filtre actif/inactif)
const getAllAgences = async (req, res) => {
  try {
    const { active } = req.query;
    const agences = await AgenceModel.findAll(
      active !== undefined ? active === "true" : undefined
    );
    res.status(200).json({
      success: true,
      count: agences.length,
      data: agences,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message || "Erreur lors de la récupération des agences",
    });
  }
};

// ─── GET /api/agences/:id ─────────────────────────────────────
// Récupère une agence par ID
const getAgenceById = async (req, res) => {
  console.log('🔍 ===== getAgenceById appelé ====');
  console.log('🔍 req.params:', req.params);
  console.log('🔍 ID reçu:', req.params.id);
  
  try {
    const id = parseInt(req.params.id);
    console.log('🔍 ID parsé:', id);
    
    if (isNaN(id)) {
      console.log('❌ ID invalide');
      return res.status(400).json({
        success: false,
        message: "ID invalide",
      });
    }

    console.log('🔍 Appel de AgenceModel.findById avec ID:', id);
    const agence = await AgenceModel.findById(id);
    console.log('🔍 Résultat:', agence);
    
    if (!agence) {
      console.log('❌ Agence non trouvée');
      return res.status(404).json({
        success: false,
        message: "Agence non trouvée",
      });
    }

    console.log('✅ Agence trouvée');
    res.status(200).json({
      success: true,
      data: agence,
    });
  } catch (error) {
    console.error('❌ ERREUR:', error);
    res.status(500).json({
      success: false,
      message: error.message || "Erreur lors de la récupération de l'agence",
    });
  }
};

// ─── POST /api/agences ────────────────────────────────────────
// Crée une nouvelle agence
const createAgence = async (req, res) => {
  try {
    const { nom, code } = req.body;
    const libelle = String(req.body.libelle ?? "").trim();
    const categorie = AgenceModel.normalizeCategorie(req.body.categorie);
    
    if (!nom) {
      return res.status(400).json({
        success: false,
        message: "Le nom du service producteur est obligatoire",
      });
    }

    if (!categorie) {
      return res.status(400).json({
        success: false,
        message: `Catégorie invalide (${AgenceModel.CATEGORIES.join(", ")})`,
      });
    }

    if (!libelle && AgenceModel.LIBELLE_OBLIGATOIRE.includes(categorie)) {
      return res.status(400).json({
        success: false,
        message: "Le libellé est obligatoire pour une agence ou une direction",
      });
    }

    const existing = await AgenceModel.findByNom(nom);
    if (existing) {
      return res.status(400).json({
        success: false,
        message: "Une agence avec ce nom existe déjà",
      });
    }

    const agence = await AgenceModel.findOrCreate(nom, code || nom, categorie, libelle);
    
    res.status(201).json({
      success: true,
      message: "Service producteur créé avec succès",
      data: agence,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message || "Erreur lors de la création",
    });
  }
};

// ─── PUT /api/agences/:id ─────────────────────────────────────
// Met à jour une agence
const updateAgence = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        message: "ID invalide",
      });
    }

    const { nom, code, active, categorie, libelle } = req.body;

    if (categorie !== undefined && !AgenceModel.normalizeCategorie(categorie)) {
      return res.status(400).json({
        success: false,
        message: `Catégorie invalide (${AgenceModel.CATEGORIES.join(", ")})`,
      });
    }

    const agence = await AgenceModel.findById(id);
    if (!agence) {
      return res.status(404).json({
        success: false,
        message: "Agence non trouvée",
      });
    }

    // Un libellé envoyé vide est refusé pour une agence ou une direction.
    const categorieFinale = AgenceModel.normalizeCategorie(categorie !== undefined ? categorie : agence.categorie);
    if (
      libelle !== undefined &&
      !String(libelle ?? "").trim() &&
      AgenceModel.LIBELLE_OBLIGATOIRE.includes(categorieFinale)
    ) {
      return res.status(400).json({
        success: false,
        message: "Le libellé est obligatoire pour une agence ou une direction",
      });
    }

    if (nom && nom !== agence.nom) {
      const existing = await AgenceModel.findByNom(nom);
      if (existing && existing.id !== id) {
        return res.status(400).json({
          success: false,
          message: "Une autre agence utilise déjà ce nom",
        });
      }
    }

    const updateData = {};
    if (nom !== undefined) updateData.nom = nom;
    if (libelle !== undefined) updateData.libelle = libelle;
    if (code !== undefined) updateData.code = code || nom || agence.nom;
    if (categorie !== undefined) updateData.categorie = categorie;
    if (active !== undefined) updateData.active = active;

    const updated = await AgenceModel.update(id, updateData);
    if (!updated) {
      return res.status(400).json({
        success: false,
        message: "Erreur lors de la mise à jour",
      });
    }

    const updatedAgence = await AgenceModel.findById(id);

    res.status(200).json({
      success: true,
      message: "Service producteur mis à jour avec succès",
      data: updatedAgence,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message || "Erreur lors de la mise à jour",
    });
  }
};

// ─── DELETE /api/agences/:id ──────────────────────────────────
// Désactive une agence (soft delete)
const deleteAgence = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        message: "ID invalide",
      });
    }

    const agence = await AgenceModel.findById(id);
    if (!agence) {
      return res.status(404).json({
        success: false,
        message: "Agence non trouvée",
      });
    }

    if (!agence.active) {
      return res.status(400).json({
        success: false,
        message: "Cette agence est déjà désactivée",
      });
    }

    const deleted = await AgenceModel.softDelete(id);
    if (!deleted) {
      return res.status(400).json({
        success: false,
        message: "Erreur lors de la désactivation",
      });
    }

    res.status(200).json({
      success: true,
      message: "Agence désactivée avec succès",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message || "Erreur lors de la désactivation",
    });
  }
};

// ─── DELETE /api/agences/:id/permanent ────────────────────────
// Supprime définitivement une agence
const deleteAgencePermanent = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        message: "ID invalide",
      });
    }

    const agence = await AgenceModel.findById(id);
    if (!agence) {
      return res.status(404).json({
        success: false,
        message: "Agence non trouvée",
      });
    }

    const deleted = await AgenceModel.deletePermanent(id);
    if (!deleted) {
      return res.status(400).json({
        success: false,
        message: "Erreur lors de la suppression définitive",
      });
    }

    res.status(200).json({
      success: true,
      message: "Agence supprimée définitivement",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message || "Erreur lors de la suppression définitive",
    });
  }
};

// ─── GET /api/agences/stats ───────────────────────────────────
// Statistiques des agences
const getStats = async (req, res) => {
  try {
    const total = await AgenceModel.count();
    const active = await AgenceModel.count(true);
    const inactive = await AgenceModel.count(false);

    res.status(200).json({
      success: true,
      data: {
        total,
        active,
        inactive,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message || "Erreur lors de la récupération des statistiques",
    });
  }
};

// ─── GET /api/agences/:id/hierarchy ──────────────────────────
// Récupère la hiérarchie complète : Agence → Types → Années → Boîtes
const getHierarchy = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        message: "ID invalide",
      });
    }

    const hierarchy = await AgenceModel.getHierarchy(id);
    
    if (!hierarchy) {
      return res.status(404).json({
        success: false,
        message: "Agence non trouvée",
      });
    }

    res.status(200).json({
      success: true,
      data: hierarchy,
    });
  } catch (error) {
    console.error('❌ getHierarchy error:', error);
    res.status(500).json({
      success: false,
      message: error.message || "Erreur lors de la récupération de la hiérarchie",
    });
  }
};

// ─── POST /api/agences/boites ─────────────────────────────────
// Ajout manuel d'une boîte
const createBoite = async (req, res) => {
  try {
    const { agence_id, type_document_id, numero_boite, annee, meta_values } = req.body;

    // Vérifier que l'agence existe
    const agence = await AgenceModel.findById(agence_id);
    if (!agence) {
      return res.status(404).json({ success: false, message: 'Agence non trouvée' });
    }

    // Vérifier que le type existe
    const type = await TypeDocumentModel.findById(type_document_id);
    if (!type) {
      return res.status(404).json({ success: false, message: 'Type de document non trouvé' });
    }

    // Vérifier que la boîte n'existe pas déjà
    const existing = await MetaFieldValueModel.findByBoite(agence_id, type_document_id, numero_boite);
    if (existing && existing.length > 0) {
      return res.status(409).json({ success: false, message: 'Cette boîte existe déjà' });
    }

    // Récupérer les métafields du type
    const metaFields = await MetaFieldModel.findByType(type_document_id);
    if (metaFields.length === 0) {
      return res.status(400).json({ 
        success: false, 
        message: 'Aucun champ défini pour ce type de document' 
      });
    }

    // Créer les valeurs
    let savedCount = 0;
    for (const mf of metaFields) {
      const value = meta_values[mf.name];
      if (value !== undefined && value !== null && value !== '') {
        await MetaFieldValueModel.upsert({
          agence_id,
          type_document_id,
          meta_field_id: mf.id,
          numero_boite,
          annee,
          value: String(value)
        });
        savedCount++;
      }
    }

    if (savedCount === 0) {
      return res.status(400).json({
        success: false,
        message: 'Aucune valeur valide fournie'
      });
    }

    res.status(201).json({
      success: true,
      message: `Boîte ${numero_boite} créée avec ${savedCount} champ(s)`,
      data: { numero_boite, annee, saved_count: savedCount }
    });
  } catch (error) {
    console.error('❌ createBoite error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Erreur lors de la création'
    });
  }
};

// ─── GET /api/agences/:id/boites ──────────────────────────────
// Récupère toutes les boîtes d'une agence
const getBoitesByAgence = async (req, res) => {
  try {
    const agenceId = parseInt(req.params.id);
    if (isNaN(agenceId)) {
      return res.status(400).json({ success: false, message: 'ID invalide' });
    }

    const boites = await MetaFieldValueModel.findByAgence(agenceId);

    res.status(200).json({
      success: true,
      data: boites,
      count: boites.length
    });
  } catch (error) {
    console.error('❌ getBoitesByAgence error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Erreur lors de la récupération'
    });
  }
};

// ─── GET /api/agences/:id/types/:typeId/boites ────────────────
// Récupère les boîtes d'un type pour une agence
const getBoitesByType = async (req, res) => {
  try {
    const agenceId = parseInt(req.params.id);
    const typeId = parseInt(req.params.typeId);
    if (isNaN(agenceId) || isNaN(typeId)) {
      return res.status(400).json({ success: false, message: 'ID invalide' });
    }

    const boites = await MetaFieldValueModel.findByBoite(agenceId, typeId);

    res.status(200).json({
      success: true,
      data: boites,
      count: boites.length
    });
  } catch (error) {
    console.error('❌ getBoitesByType error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Erreur lors de la récupération'
    });
  }
};

// ─── DELETE /api/agences/:id/types/:typeId/boites/:numero ────
// Supprime une boîte
const deleteBoite = async (req, res) => {
  try {
    const agenceId = parseInt(req.params.id);
    const typeId = parseInt(req.params.typeId);
    const numeroBoite = req.params.numero;

    if (isNaN(agenceId) || isNaN(typeId)) {
      return res.status(400).json({ success: false, message: 'ID invalide' });
    }

    const deleted = await MetaFieldValueModel.deleteByBoite(agenceId, typeId, numeroBoite);

    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Boîte non trouvée' });
    }

    res.status(200).json({
      success: true,
      message: `Boîte ${numeroBoite} supprimée avec succès`
    });
  } catch (error) {
    console.error('❌ deleteBoite error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Erreur lors de la suppression'
    });
  }
};

// ─── GET /api/agences/:id/stats ───────────────────────────────
// Statistiques d'une agence
const getAgenceStats = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, message: 'ID invalide' });
    }

    const totalBoites = await MetaFieldValueModel.count({ agenceId: id });
    const boites = await MetaFieldValueModel.findByAgence(id);
    const totalDocuments = boites.length;

    res.status(200).json({
      success: true,
      data: {
        total_boites: totalBoites || 0,
        total_documents: totalDocuments || 0
      }
    });
  } catch (error) {
    console.error('❌ getAgenceStats error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Erreur lors de la récupération des statistiques'
    });
  }
};

// ─── EXPORTS ──────────────────────────────────────────────────
module.exports = {
  getAllAgences,
  getAgenceById,
  createAgence,
  updateAgence,
  deleteAgence,
  deleteAgencePermanent,
  getStats,
  getHierarchy,
  createBoite,        // ✅ NOUVEAU
  getBoitesByAgence,  // ✅ NOUVEAU
  getBoitesByType,    // ✅ NOUVEAU
  deleteBoite,        // ✅ NOUVEAU
  getAgenceStats,     // ✅ NOUVEAU
};