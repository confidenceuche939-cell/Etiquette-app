const router = require('express').Router();
const labels = require('../services/labelService');
const dossiers = require('../services/dossierService');
const { requireAdmin } = require('../middleware/authMiddleware');
const actorOf = req => ({ userId:req.auth?.userId ?? null, email:req.auth?.email ?? '' });
const run = action => async (req,res) => {
  try { res.json({ success: true, data: await action(req) }); }
  catch(error) { console.error('Étiquettes:', error.message); res.status(error.status || 500).json({ success:false, message:error.status ? error.message : 'Enregistrement impossible. Vérifiez la connexion à la base de données.' }); }
};
const id = value => { const number = Number(value); if (!Number.isSafeInteger(number) || number <= 0) throw Object.assign(new Error('Identifiant invalide.'),{status:400}); return number; };
router.get('/',run(req => labels.listLabels(id(req.query.agence_id))));
router.post('/resolve',run(req => labels.resolveLabel(id(req.body.agence_id),id(req.body.type_document_id),String(req.body.numero_boite ?? ''))));
router.get('/dossiers/conservation',run(async req => { await labels.ensureSchema(); return dossiers.dossiersASortir({ annee:req.query.annee, agenceId:req.query.agence_id ? id(req.query.agence_id) : null, typeId:req.query.type_document_id ? id(req.query.type_document_id) : null, limit:req.query.limit, offset:req.query.offset }); }));
router.post('/dossiers/conservation/import',requireAdmin,run(async req => { await labels.ensureSchema(); const body = req.body || {}; return dossiers.importConservation({ rows:body.rows, agenceId:body.agence_id ? id(body.agence_id) : null, typeId:body.type_document_id ? id(body.type_document_id) : null, dryRun:body.dry_run !== false, actor:actorOf(req) }); }));
router.post('/dossiers/controle',run(async req => { await labels.ensureSchema(); const body = req.body || {}; return dossiers.controleDossiers({ references:body.references, agenceId:id(body.agence_id), typeId:body.type_document_id ? id(body.type_document_id) : null }); }));
router.patch('/dossiers/:id',run(async req => { await labels.ensureSchema(); return dossiers.updateConservation(id(req.params.id), req.body || {}, actorOf(req)); }));
router.get('/dossiers/journal',run(async req => { await labels.ensureSchema(); return dossiers.listJournal({ agenceId:req.query.agence_id ? id(req.query.agence_id) : null, q:req.query.q, limit:req.query.limit, offset:req.query.offset }); }));
router.get('/dossiers/annees',run(req => labels.listAnnees(id(req.query.agence_id), req.query.type_document_id ? id(req.query.type_document_id) : null)));
router.put('/dossiers/:id',run(req => labels.updateDossier(id(req.params.id), req.body || {}, actorOf(req))));
router.get('/prochain-numero',run(req => labels.suggestNumber(id(req.query.agence_id), id(req.query.type_document_id), req.query.annee)));
router.post('/boites',run(req => labels.createBoite({ agenceId:id(req.body?.agence_id), typeId:id(req.body?.type_document_id), annee:req.body?.annee, numero:req.body?.numero_boite })));
router.post('/:id/dossiers',run(req => labels.addDossier(id(req.params.id), req.body?.row)));
router.get('/dossiers',run(async req => { await labels.ensureSchema(); return dossiers.searchDossiers({ agenceId:id(req.query.agence_id), typeId:req.query.type_document_id ? id(req.query.type_document_id) : null, numeroBoite:req.query.numero_boite, annee:req.query.annee, q:req.query.q, limit:req.query.limit, offset:req.query.offset }); }));
router.get('/:id',run(req => labels.getLabel(id(req.params.id))));
router.put('/:id',run(req => labels.updateLabel(id(req.params.id), req.body)));
module.exports = router;
