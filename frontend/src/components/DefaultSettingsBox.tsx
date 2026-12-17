import React, { useState } from "react";
import { useSettings } from "../contexts/SettingsContext";
import { useAuth } from "../contexts/AuthContext";

// Paramètres par défaut : appliqués automatiquement à chaque nouvelle
// génération d'étiquettes. On peut toujours modifier les réglages ensuite
// pour une génération particulière, sans toucher aux paramètres par défaut.
export default function DefaultSettingsBox() {
  const { defaultModele, saveAsDefault, applyDefaults } = useSettings();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const enregistrer = async () => {
    if (!window.confirm("Utiliser les réglages actuels comme paramètres par défaut pour toutes les prochaines générations ?")) return;
    setSaving(true);
    setMessage(null);
    try {
      await saveAsDefault();
      setMessage({ ok: true, text: "Paramètres par défaut enregistrés." });
    } catch {
      setMessage({ ok: false, text: "Enregistrement impossible (droits administrateur requis)." });
    } finally {
      setSaving(false);
    }
  };

  const retablir = () => {
    applyDefaults();
    setMessage({
      ok: true,
      text: defaultModele ? "Paramètres par défaut rétablis." : "Réglages d’origine rétablis (aucun paramètre par défaut enregistré).",
    });
  };

  return (
    <div className="rounded-lg border border-border bg-surface/50 p-3 space-y-2" aria-label="Paramètres par défaut">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted">Paramètres par défaut</p>
      <p className="text-xs text-muted">
        {defaultModele
          ? "Les paramètres par défaut sont appliqués à chaque nouvelle génération. Vos modifications ici ne valent que pour la génération en cours."
          : "Aucun paramètre par défaut enregistré : les réglages d’origine sont utilisés."}
      </p>
      <div className="flex flex-wrap gap-2">
        {isAdmin && (
          <button
            type="button"
            onClick={enregistrer}
            disabled={saving}
            className="px-3 py-1.5 text-xs rounded bg-accent text-white disabled:opacity-50"
          >
            {saving ? "Enregistrement…" : "Définir comme paramètres par défaut"}
          </button>
        )}
        <button
          type="button"
          onClick={retablir}
          className="px-3 py-1.5 text-xs rounded border border-border bg-white"
        >
          Rétablir les paramètres par défaut
        </button>
      </div>
      {message && (
        <p role="status" className={`text-xs ${message.ok ? "text-emerald-700" : "text-red-700"}`}>
          {message.text}
        </p>
      )}
      <p className="text-[11px] text-muted">
        Si un modèle est enregistré pour un type de document, il s’applique par-dessus ces paramètres.
      </p>
    </div>
  );
}
