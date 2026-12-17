import React, { useMemo } from "react";
import { LabelRecord } from "../types";
import { useSettings } from "../contexts/SettingsContext";
import { sourceRows } from "../utils/qrStatistics";
import { buildQrText, detectNatureField, NO_GROUPING } from "../utils/qrContent";
import { isClientNumberField } from "../utils/clientPairs";
import { resolveBoxNumber } from "../utils/boxField";

const Switch = ({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full transition-colors ${checked ? "bg-accent" : "bg-gray-300"}`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${checked ? "translate-x-5" : "translate-x-1"}`}
    />
  </button>
);

export default function QrStatisticsPanel({
  records,
  labels = [],
}: {
  records: LabelRecord[];
  labels?: Array<{ name: string; label: string }>;
}) {
  const { qrStatistics: settings, setQrStatistics } = useSettings();
  const sources = useMemo(() => records.map(sourceRows), [records]);
  const rows = useMemo(() => sources.flatMap((rows) => rows || []), [sources]);
  const labelOf = (field: string) =>
    labels.find((label) => label.name === field)?.label || field;

  // Colonnes disponibles = colonnes des lignes Excel conservées.
  const columns = useMemo(() => {
    const fromRows = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
    const base = fromRows.length
      ? fromRows
      : Array.from(
          new Set([
            ...records.flatMap((record) => Object.keys(record)),
            ...labels.map((label) => label.name),
          ]),
        );
    return base.filter((field) => !field.startsWith("_") && field !== "metaValues");
  }, [rows, records, labels]);

  const update = (patch: Partial<typeof settings>) =>
    setQrStatistics((current) => ({ ...current, ...patch }));

  const autoNature = useMemo(() => detectNatureField(rows, labels), [rows, labels]);
  const groupField =
    settings.contentGroupField === NO_GROUPING
      ? ""
      : settings.contentGroupField || autoNature;
  const detailFields = settings.contentDetailFields || [];

  const toggleDetailField = (field: string, checked: boolean) =>
    update({
      contentDetailFields: checked
        ? [...detailFields.filter((name) => name !== field), field]
        : detailFields.filter((name) => name !== field),
    });

  const moveDetailField = (index: number, delta: number) => {
    const next = [...detailFields];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    update({ contentDetailFields: next });
  };

  const enableDetail = (enabled: boolean) => {
    // Première activation : proposer la colonne « Numéro client » si elle existe.
    if (enabled && !detailFields.length) {
      const client = columns.find((field) => isClientNumberField(labelOf(field)) || isClientNumberField(field));
      update({ contentDetailEnabled: true, contentDetailFields: client ? [client] : [] });
      return;
    }
    update({ contentDetailEnabled: enabled });
  };

  // Aperçu sur la première boîte de la sélection.
  const preview = useMemo(() => {
    const index = sources.findIndex((rows) => rows && rows.length);
    if (index < 0) return null;
    const record = records[index];
    const box = resolveBoxNumber(record, String(record.numero_boite ?? ""));
    return buildQrText(sources[index]!, box || "…", settings, labels);
  }, [sources, records, settings, labels]);

  return (
    <section
      className="rounded-xl border border-border bg-white p-4 my-4 space-y-3"
      aria-label="Contenu du QR code"
    >
      <div className="rounded-lg border border-border p-3 space-y-3">
        <div>
          <h3 className="font-semibold text-sm">Contenu du QR code</h3>
          <p className="text-xs text-muted mt-1">
            Choisissez ce qui s’affiche quand on scanne la boîte. Ces réglages
            sont enregistrés avec le modèle d’étiquette.
          </p>
        </div>

        {sources.some((rows) => !rows) && (
          <p role="status" className="text-xs text-amber-700">
            Certaines boîtes n’ont pas leurs lignes de dossiers : réimportez
            leur fichier pour que le QR puisse être construit.
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs">N° de boîte et nombre total de dossiers</span>
          <Switch
            label="Afficher la boîte et le total dans le QR"
            checked={settings.contentShowHeader}
            onChange={(value) => update({ contentShowHeader: value })}
          />
        </div>

        <label className="block text-xs text-muted">
          Regrouper les dossiers par
          <select
            aria-label="Colonne de regroupement du QR"
            className="ui-field mt-1 w-full"
            value={settings.contentGroupField || ""}
            onChange={(event) =>
              update({
                contentGroupField: event.target.value,
                contentDetailFields: detailFields.filter(
                  (field) => field !== event.target.value,
                ),
              })
            }
          >
            <option value="">
              Nature (automatique{autoNature ? ` : ${labelOf(autoNature)}` : ""})
            </option>
            <option value={NO_GROUPING}>Aucun regroupement</option>
            {columns.map((field) => (
              <option key={field} value={field}>
                {labelOf(field)}
              </option>
            ))}
          </select>
        </label>

        {groupField && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs">
              Récapitulatif « Répartition par {labelOf(groupField).toLowerCase()} »
            </span>
            <Switch
              label="Afficher le récapitulatif de la répartition dans le QR"
              checked={settings.contentShowSummary}
              onChange={(value) => update({ contentShowSummary: value })}
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium">
            Lister chaque dossier{groupField ? " sous son groupe" : ""}
          </span>
          <Switch
            label="Lister le détail des dossiers dans le QR"
            checked={settings.contentDetailEnabled}
            onChange={enableDetail}
          />
        </div>

        {settings.contentDetailEnabled && (
          <div className="space-y-3 rounded-lg bg-surface p-3">
            <fieldset>
              <legend className="text-xs text-muted mb-2">
                Informations affichées pour chaque dossier
              </legend>
              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {columns
                  .filter((field) => field !== groupField)
                  .map((field) => (
                    <label key={field} className="flex items-start gap-2 text-xs">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        value={field}
                        checked={detailFields.includes(field)}
                        onChange={(event) => toggleDetailField(field, event.target.checked)}
                      />
                      {labelOf(field)}
                    </label>
                  ))}
              </div>
            </fieldset>

            {detailFields.length > 1 && (
              <div>
                <p className="text-xs text-muted mb-1">Ordre d’affichage</p>
                <ol className="space-y-1">
                  {detailFields.map((field, index) => (
                    <li
                      key={field}
                      className="flex items-center justify-between gap-2 rounded border border-border bg-white px-2 py-1 text-xs"
                    >
                      <span>
                        {index + 1}. {labelOf(field)}
                      </span>
                      <span className="flex gap-1">
                        <button
                          type="button"
                          aria-label={`Monter ${labelOf(field)}`}
                          disabled={index === 0}
                          onClick={() => moveDetailField(index, -1)}
                          className="px-1.5 disabled:opacity-30"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={`Descendre ${labelOf(field)}`}
                          disabled={index === detailFields.length - 1}
                          onClick={() => moveDetailField(index, 1)}
                          className="px-1.5 disabled:opacity-30"
                        >
                          ↓
                        </button>
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <label className="block text-xs text-muted">
              Séparateur entre les informations
              <select
                aria-label="Séparateur entre les informations d'un dossier"
                className="ui-field mt-1 w-full"
                value={settings.contentDetailSeparator}
                onChange={(event) => update({ contentDetailSeparator: event.target.value })}
              >
                <option value=" | ">Barre verticale ( | )</option>
                <option value="   ">Espaces</option>
                <option value=" ; ">Point-virgule ( ; )</option>
                <option value={"\n    "}>Une information par ligne</option>
              </select>
            </label>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs">
                Fusionner les dossiers identiques (ex. « (x2) »)
              </span>
              <Switch
                label="Fusionner les dossiers identiques dans le QR"
                checked={settings.contentMergeDuplicates}
                onChange={(value) => update({ contentMergeDuplicates: value })}
              />
            </div>

            {!detailFields.length && (
              <p className="text-xs text-amber-700">
                Cochez au moins une information (ex. Numéro client).
              </p>
            )}
          </div>
        )}

        {preview && (
          <div>
            <p className="text-xs text-muted mb-1">Aperçu (première boîte)</p>
            {preview.error ? (
              <p className="text-xs text-red-600">{preview.error}</p>
            ) : (
              <pre
                data-testid="qr-content-preview"
                className="max-h-60 overflow-auto whitespace-pre-wrap rounded bg-surface p-2 font-mono text-[11px] text-foreground"
              >
                {preview.text}
              </pre>
            )}
            <p className="mt-1 text-[11px] text-muted">
              Si le contenu est trop long pour un seul QR, il est réparti
              automatiquement sur plusieurs QR (jusqu’à 8) à scanner dans l’ordre.
            </p>
          </div>
        )}
      </div>

      <details className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer text-sm font-semibold">
          Colonnes masquées dans le QR
        </summary>
        <p className="text-xs text-muted mt-1 mb-2">
          Une colonne masquée n’apparaît jamais dans le QR, même si elle est
          cochée ci-dessus.
        </p>
        {!columns.length ? (
          <p className="text-xs text-muted">Aucune colonne disponible.</p>
        ) : (
          <div className="max-h-48 space-y-2 overflow-y-auto">
            {columns.map((field) => (
              <label key={field} className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={(settings.hiddenColumns || []).includes(field)}
                  onChange={(event) =>
                    setQrStatistics((current) => ({
                      ...current,
                      hiddenColumns: event.target.checked
                        ? Array.from(new Set([...(current.hiddenColumns || []), field]))
                        : (current.hiddenColumns || []).filter((name) => name !== field),
                    }))
                  }
                />
                {labelOf(field)}
              </label>
            ))}
          </div>
        )}
      </details>
    </section>
  );
}
