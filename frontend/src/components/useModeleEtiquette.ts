import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useSettings } from '../contexts/SettingsContext';
import { getModeleEtiquette, saveModeleEtiquette } from '../services/typeDocumentService';

// Charge le modèle d'étiquette du type et l'applique. Les utilisateurs
// non administrateurs ne peuvent pas le modifier (panneau verrouillé).
export function useModeleEtiquette(typeId: number | null, active: boolean) {
  const { user } = useAuth();
  const { getModele, applyModele, loadDefaults, applyDefaults } = useSettings();
  const isAdmin = user?.role === 'admin';
  const [existe, setExiste] = useState(false);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  // À chaque nouvelle génération (type choisi, fenêtre ouverte, nouvel import) :
  // 1. réglages d'usine + paramètres par défaut, 2. modèle du type s'il existe.
  // L'utilisateur peut ensuite modifier les réglages pour cette génération.
  const [generation, setGeneration] = useState(0);
  const nouvelleGeneration = useCallback(() => setGeneration((value) => value + 1), []);

  useEffect(() => {
    setExiste(false);
    setMessage('');
    if (!active) return;
    let annule = false;
    (async () => {
      const [defaults, modele] = await Promise.all([
        loadDefaults(),
        typeId ? getModeleEtiquette(typeId).catch(() => null) : Promise.resolve(null),
      ]);
      if (annule) return;
      applyDefaults(defaults);
      if (modele) {
        applyModele(modele.config);
        setExiste(true);
      }
    })();
    return () => { annule = true; };
  }, [typeId, active, generation]);

  const enregistrer = useCallback(async () => {
    if (!typeId) return;
    setSaving(true);
    setMessage('');
    try {
      await saveModeleEtiquette(typeId, getModele());
      setExiste(true);
      setMessage('Modèle enregistré pour ce type.');
    } catch {
      setMessage('Enregistrement impossible (droits administrateur requis).');
    } finally {
      setSaving(false);
    }
  }, [typeId, getModele]);

  return { locked: !isAdmin, isAdmin, existe, message, saving, enregistrer, nouvelleGeneration };
}
