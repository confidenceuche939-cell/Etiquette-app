import DefaultSettingsBox from './DefaultSettingsBox';
import QrStatisticsPanel from './QrStatisticsPanel';
import { LabelRecord } from '../types';
import React, { useState } from "react";
import { useSettings } from "../contexts/SettingsContext";
import { ColumnCount, LabelSize } from "../types";

const DATE_FIELD_RE = /\b(date|jour|production|expiration|echeance)\b/i;

function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isDateField(field: string) {
  return DATE_FIELD_RE.test(normalizeText(field));
}

function hasActiveFilters(filters: any) {
  return Object.values(filters).some((filter: any) =>
    Boolean(filter.value?.trim() || filter.from || filter.to),
  );
}

interface Props {
  locked?: boolean;
  statisticsRecords?: LabelRecord[];
  fields: string[];
  filename: string;
  total: number;
  sourceTotal: number;
  availableYears: string[];
  selectedYears: string[];
  onToggleYear: (year: string) => void;
  onPrint: () => void;
  onReset: () => void;
  metaFields?: Array<{
    id: number;
    name: string;
    label: string;
    field_type: string;
  }>;
}

const SettingsPanel: React.FC<Props> = ({
  locked = false,
  fields,
  statisticsRecords = [],
  filename,
  total,
  sourceTotal,
  availableYears,
  selectedYears,
  onToggleYear,
  onPrint,
  onReset,
  metaFields = [],
}) => {
  const {
    showQr, setShowQr,
    valueSpacing, setValueSpacing,
    qrSpacing, setQrSpacing,
    boxPrefix, setBoxPrefix,
    clientListLayout, setClientListLayout,
    fieldRange, setFieldRange,
    cols,
    size,
    fontSize,
    fontStyle,
    fontFamily,
    visibleFields,
    filters,
    labelsPerPage,
    labelLayout,
    setLabelLayout,
    orientation,
    setOrientation,
    setCols,
    setSize,
    setFontSize,
    setFontStyle,
    setFontFamily,
    setLabelsPerPage,
    updateFilter,
    clearFilters,
    toggleField,
    reorderFields,
  } = useSettings();

  const activeFilters = hasActiveFilters(filters);
  const [showFields, setShowFields] = useState(true);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(index));
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragIndex !== null && dragIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDragLeave = () => {
    setDragOverIndex(null);
  };

  const handleDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (dragIndex !== null && dragIndex !== index) {
      reorderFields(dragIndex, index);
    }
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleFieldClick = (key: string) => {
    if (dragIndex !== null) return;
    toggleField(key);
  };

  const getFieldLabel = (fieldName: string): string => {
    const metaField = metaFields.find((mf) => mf.name === fieldName);
    return metaField?.label || fieldName;
  };

  const getFieldType = (fieldName: string): string => {
    const metaField = metaFields.find((mf) => mf.name === fieldName);
    return metaField?.field_type || "text";
  };

  const isDateFieldType = (fieldName: string): boolean => {
    const fieldType = getFieldType(fieldName);
    return fieldType === "date" || isDateField(fieldName);
  };

  // ✅ CORRIGÉ
  const toggleAllYears = () => {
    if (selectedYears.length === availableYears.length) {
      // Désélectionner toutes
      const yearsToRemove = [...selectedYears];
      yearsToRemove.forEach((year) => {
        onToggleYear(year);
      });
    } else {
      // Sélectionner toutes
      const yearsToAdd = availableYears.filter(
        (year) => !selectedYears.includes(year),
      );
      yearsToAdd.forEach((year) => {
        onToggleYear(year);
      });
    }
  };

  return (
    <aside className="no-print w-80 min-w-[320px] bg-white border-r border-border flex flex-col gap-4 p-6 overflow-y-auto h-screen sticky top-0">
      <div>
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted mb-3">
          01 - Fichier
        </p>
        <div className="flex items-center gap-2 bg-accent-light border border-accent px-3 py-2 mb-2">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="rgb(var(--color-accent))"
            strokeWidth="2.5"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <span className="font-mono text-accent text-xs truncate">
            {filename}
          </span>
        </div>
        <p className="font-mono text-xs text-muted mb-3">
          {total} / {sourceTotal} boîte{sourceTotal > 1 ? "s" : ""}
        </p>
        <button
          onClick={onReset}
          className="ui-button ui-button-secondary ui-button-sm w-full"
        >
          Changer de fichier
        </button>
      </div>

      {availableYears.length > 0 && (
        <div>
          <div className="flex items-center justify-between gap-2 mb-3">
            <p className="font-mono text-[10px] uppercase tracking-widest text-muted">
              02 - Années à imprimer
            </p>
            <button
              onClick={toggleAllYears}
              className="font-mono text-[10px] text-accent hover:underline"
            >
              {selectedYears.length === availableYears.length
                ? "Désélectionner tout"
                : "Tout sélectionner"}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {availableYears.map((year) => {
              const selected = selectedYears.includes(year);
              return (
                <button
                  key={year}
                  onClick={() => onToggleYear(year)}
                  className={`border px-3 py-2 font-mono text-xs transition-colors ${
                    selected
                      ? "border-accent bg-accent text-white"
                      : "border-border bg-white text-muted"
                  }`}
                >
                  {year}
                </button>
              );
            })}
          </div>
          <p className="mt-2 font-mono text-[10px] text-muted">
            {selectedYears.length === 0
              ? "Aucune année sélectionnée"
              : selectedYears.length === availableYears.length
                ? `Toutes les ${selectedYears.length} années sont sélectionnées`
                : `${selectedYears.length} année${selectedYears.length > 1 ? "s" : ""} sélectionnée${selectedYears.length > 1 ? "s" : ""}`}
          </p>
        </div>
      )}

      {/* ... reste du code inchangé ... */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-3">
          <p className="font-mono text-[10px] uppercase tracking-widest text-muted">
            03 - Filtres
          </p>
          {activeFilters && (
            <button
              onClick={clearFilters}
              className="font-mono text-[10px] text-accent hover:underline"
            >
              Effacer
            </button>
          )}
        </div>
        <div className="flex flex-col gap-3 max-h-48 overflow-y-auto">
          {fields.map((field) => {
            const filter = filters[field] ?? {};
            const fieldLabel = getFieldLabel(field);
            const isDate = isDateFieldType(field);

            return (
              <div key={field} className="border border-border bg-surface p-3">
                <label className="block font-mono text-[11px] font-medium text-primary mb-2">
                  {fieldLabel}
                </label>
                {isDate ? (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={filter.from ?? ""}
                      onChange={(event) =>
                        updateFilter(field, "from", event.target.value)
                      }
                      className="ui-field ui-field-sm min-w-0"
                      title={`Date de debut pour ${fieldLabel}`}
                    />
                    <input
                      type="date"
                      value={filter.to ?? ""}
                      onChange={(event) =>
                        updateFilter(field, "to", event.target.value)
                      }
                      className="ui-field ui-field-sm min-w-0"
                      title={`Date de fin pour ${fieldLabel}`}
                    />
                  </div>
                ) : (
                  <input
                    type="text"
                    value={filter.value ?? ""}
                    onChange={(event) =>
                      updateFilter(field, "value", event.target.value)
                    }
                    placeholder="Contient..."
                    className="ui-field ui-field-sm"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {!locked && <DefaultSettingsBox />}

      <fieldset disabled={locked} style={{ display: 'contents' }} onDragStartCapture={locked ? (e) => e.preventDefault() : undefined}>
      <div>
        <div
          className="flex items-center justify-between gap-2 mb-3 cursor-pointer"
          onClick={() => setShowFields(!showFields)}
        >
          <p className="font-mono text-[10px] uppercase tracking-widest text-muted">
            04 - Champs affichés
          </p>
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className={`transform transition-transform ${showFields ? "rotate-180" : ""}`}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>

        {showFields && (
          <div className="border border-border p-3 bg-surface max-h-48 overflow-y-auto">
            <p className="font-mono text-[9px] text-muted mb-2">
              Glissez-déposez pour réorganiser
            </p>
            <div className="flex flex-col gap-1">
              {visibleFields.map((key, index) => {
                const isDragging = dragIndex === index;
                const isDragOver = dragOverIndex === index;
                const fieldLabel = getFieldLabel(key);

                return (
                  <div
                    key={`visible-${key}`}
                    draggable
                    onDragStart={(e) => handleDragStart(e, index)}
                    onDragOver={(e) => handleDragOver(e, index)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, index)}
                    onDragEnd={handleDragEnd}
                    onClick={() => handleFieldClick(key)}
                    className={`flex items-center justify-between px-3 py-2 border cursor-grab select-none transition-colors
                      ${isDragging ? "opacity-40 border-accent bg-accent-light" : ""}
                      ${isDragOver ? "border-accent border-dashed bg-accent-light" : ""}
                      ${!isDragging && !isDragOver ? "bg-accent-light border-accent" : ""}
                    `}
                  >
                    <div className="flex items-center gap-2">
                      <svg
                        width="10"
                        height="10"
                        viewBox="0 0 12 12"
                        fill="rgb(var(--color-text-subtle))"
                        className="flex-shrink-0 opacity-40"
                      >
                        <circle cx="3" cy="2" r="1" />
                        <circle cx="7" cy="2" r="1" />
                        <circle cx="3" cy="5" r="1" />
                        <circle cx="7" cy="5" r="1" />
                        <circle cx="3" cy="8" r="1" />
                        <circle cx="7" cy="8" r="1" />
                      </svg>
                      <span className="font-mono text-xs font-medium">
                        {fieldLabel}
                      </span>
                    </div>
                    <div className="w-4 h-4 border border-accent bg-accent flex items-center justify-center flex-shrink-0">
                      <svg
                        width="9"
                        height="9"
                        viewBox="0 0 12 12"
                        fill="none"
                        stroke="white"
                        strokeWidth="2.5"
                      >
                        <polyline points="2 6 5 9 10 3" />
                      </svg>
                    </div>
                  </div>
                );
              })}

              {fields
                .filter((f) => !visibleFields.includes(f))
                .map((key) => {
                  const fieldLabel = getFieldLabel(key);
                  return (
                    <div
                      key={`hidden-${key}`}
                      onClick={() => toggleField(key)}
                      className="flex items-center justify-between px-3 py-2 border cursor-pointer select-none transition-colors bg-white border-border hover:bg-surface-muted"
                    >
                      <span className="font-mono text-xs font-medium text-muted">
                        {fieldLabel}
                      </span>
                      <div className="w-4 h-4 border border-border flex items-center justify-center flex-shrink-0">
                        <span className="text-muted text-[10px]">+</span>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </div>

      <div>
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted mb-3">
          05 - Étiquettes par page
        </p>
        <div className="grid grid-cols-5 gap-2">
          {([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const).map((n) => (
            <button
              key={n}
              onClick={() => setLabelsPerPage(n)}
              className={`flex-1 py-2 border font-mono text-sm font-medium transition-colors
                ${labelsPerPage === n ? "bg-accent border-accent text-white" : "bg-white border-border hover:border-muted"}`}
            >
              {n}
            </button>
          ))}
        </div>
        <label className="block mt-3 text-xs" htmlFor="label-orientation">Orientation de la feuille</label>
        <select id="label-orientation" value={orientation} onChange={e => setOrientation(e.target.value as 'landscape' | 'portrait')} className="ui-field mt-1">
          <option value="landscape">Paysage (couché)</option>
          <option value="portrait">Portrait (debout)</option>
        </select>
        <label className="block mt-3 text-xs" htmlFor="label-layout">Disposition</label>
        <select id="label-layout" value={labelLayout} onChange={e => setLabelLayout(e.target.value as 'auto' | 'row')} className="ui-field mt-1">
          <option value="auto">Automatique (2 rangées à partir de 4)</option>
          <option value="row">Toutes côte à côte</option>
        </select>
        <p className="mt-2 font-mono text-[10px] text-muted text-center">
          {labelLayout === 'row' || labelsPerPage <= 3
            ? (orientation === 'portrait' ? `1 colonne × ${labelsPerPage} rangées` : `${labelsPerPage} colonnes × 1 rangée`)
            : (orientation === 'portrait' ? `2 colonnes × ${Math.ceil(labelsPerPage / 2)} rangées` : `${Math.ceil(labelsPerPage / 2)} colonnes × 2 rangées`)}
        </p>
      </div>

      <div>
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted mb-3">
          06 - Contenu et espacement
        </p>
        <QrStatisticsPanel records={statisticsRecords} labels={metaFields} />

        <div className="flex items-center justify-between mb-3">
          <span id="show-qr-label" className="text-sm">Afficher les QR codes</span>
          <button type="button" role="switch" aria-checked={showQr} aria-labelledby="show-qr-label"
            onClick={() => setShowQr(!showQr)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${showQr ? 'bg-accent' : 'bg-gray-300'}`}>
            <span className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${showQr ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </div>
        <label htmlFor="value-spacing" className="block text-xs mb-1">Espacement entre les valeurs : {valueSpacing} px</label>
        <input id="value-spacing" type="range" min="0" max="40" step="1" value={valueSpacing}
          onChange={e => setValueSpacing(Number(e.target.value))} className="w-full accent-accent mb-3" />
        <label htmlFor="qr-spacing" className="block text-xs mb-1">
          Espacement entre les QR codes : {qrSpacing} px
        </label>
        <input
          id="qr-spacing"
          aria-label="Espacement entre les QR codes"
          type="range"
          min="1"
          max="60"
          step="1"
          value={qrSpacing}
          onChange={e => setQrSpacing(Number(e.target.value))}
          className="w-full accent-accent mb-3"
        />
        <label htmlFor="box-prefix" className="block text-xs mb-1">Libellé avant le numéro</label>
        <input id="box-prefix" type="text" list="box-prefix-options" value={boxPrefix}
          onChange={e => setBoxPrefix(e.target.value)} placeholder="Boîte N°"
          className="ui-field" />
        <datalist id="box-prefix-options"><option value="Boîte N°" /><option value="N° Chrono" /><option value="Box" /></datalist>
        <div className="mt-4 border-t border-border pt-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={fieldRange.enabled} onChange={e => setFieldRange({ ...fieldRange, enabled: e.target.checked })} />
            Relier deux champs avec « à »
          </label>
          {fieldRange.enabled && <div className="mt-2 space-y-2">
            <label className="block text-xs" htmlFor="range-from">Champ de début</label>
            <select id="range-from" value={fields.includes(fieldRange.from) ? fieldRange.from : ''} onChange={e => setFieldRange({ ...fieldRange, from: e.target.value })} className="ui-field">
              <option value="">Choisir un champ</option>
              {fields.map(field => <option key={field} value={field} disabled={field === fieldRange.to}>{metaFields.find(mf => mf.name === field)?.label || field}</option>)}
            </select>
            <label className="block text-xs" htmlFor="range-to">Champ de fin</label>
            <select id="range-to" value={fields.includes(fieldRange.to) ? fieldRange.to : ''} onChange={e => setFieldRange({ ...fieldRange, to: e.target.value })} className="ui-field">
              <option value="">Choisir un champ</option>
              {fields.map(field => <option key={field} value={field} disabled={field === fieldRange.from}>{metaFields.find(mf => mf.name === field)?.label || field}</option>)}
            </select>
            <p className="text-xs text-muted">Exemple : 285887 à 286182. Les deux champs doivent être affichés et renseignés.</p>
          </div>}
        </div>
        <p className="text-xs text-muted mt-2">Ces réglages s’appliquent aux étiquettes de l’aperçu et à leur impression.</p>
      </div>

      <div>
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted mb-3">
          Tailles des polices (px)
        </p>

        <div className="mb-3">
          <div className="flex justify-between font-mono text-xs text-muted">
            <label htmlFor="label-size">Libellés (Type de document, Nom Client…)</label>
            <span>{fontSize.labelSize}px</span>
          </div>
          <input
            type="range"
            id="label-size"
            aria-label="Taille des libellés"
            min="8"
            max="32"
            value={fontSize.labelSize}
            onChange={(e) =>
              setFontSize({ ...fontSize, labelSize: parseInt(e.target.value) })
            }
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-accent"
          />
        </div>

        <div className="mb-3">
          <div className="flex justify-between font-mono text-xs text-muted">
            <label>Valeur</label>
            <span>{fontSize.valueSize}px</span>
          </div>
          <input
            type="range"
            min="10"
            max="36"
            value={fontSize.valueSize}
            onChange={(e) =>
              setFontSize({ ...fontSize, valueSize: parseInt(e.target.value) })
            }
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-accent"
          />
        </div>

        <div className="mb-3">
          <label htmlFor="client-list-layout" className="block font-mono text-xs text-muted">
            Affichage des noms clients
          </label>
          <select
            id="client-list-layout"
            value={clientListLayout}
            onChange={(e) => setClientListLayout(e.target.value as 'inline' | 'lines')}
            className="ui-field mt-1 w-full"
          >
            <option value="inline">À la suite, chaque nom encadré</option>
            <option value="lines">Un nom par ligne</option>
          </select>
          <p className="text-xs text-muted mt-1">
            La taille des noms suit le curseur « Valeur » et se réduit
            automatiquement si la liste est trop longue.
          </p>
        </div>

        <div className="mb-3">
          <div className="flex justify-between font-mono text-xs text-muted">
            <label htmlFor="qr-size">QR Code</label>
            <span>{fontSize.qrSize}px</span>
          </div>
          <input
            type="range"
            id="qr-size"
            min="96"
            max="260"
            value={fontSize.qrSize}
            onChange={(e) =>
              setFontSize({ ...fontSize, qrSize: parseInt(e.target.value) })
            }
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-accent"
          />
          <p className="text-xs text-muted mt-1">
            Pour un QR chargé, privilégiez 220 à 260 px. Deux QR passent l’un
            sous l’autre si nécessaire.
          </p>
        </div>

        <div className="mb-3">
          <div className="flex justify-between font-mono text-xs text-muted">
            <label>Service Producteur</label>
            <span>{fontSize.agenceSize}px</span>
          </div>
          <input
            type="range"
            min="20"
            max="96"
            value={fontSize.agenceSize}
            onChange={(e) =>
              setFontSize({ ...fontSize, agenceSize: parseInt(e.target.value) })
            }
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-accent"
          />
        </div>
      </div>

      <div>
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted mb-3">
          07 - Style des polices
        </p>

        <div className="mb-3 p-3 border border-border rounded bg-surface/50">
          <div className="flex justify-between font-mono text-xs text-muted mb-2">
            <label>Famille</label>
          </div>
          <div className="flex flex-col">
            <select
              value={fontFamily}
              onChange={(e) => setFontFamily(e.target.value)}
              className="ui-field"
            >
              {[
                "Arial",
                "Calibri",
                "Helvetica",
                "Times New Roman",
                "Courier New",
                "Georgia",
              ].map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <div className="mt-2 text-sm">
              <span
                className="px-2 py-1 rounded bg-white border border-border"
                style={{ fontFamily: fontFamily }}
              >
                Aa — aperçu
              </span>
            </div>
          </div>
          <div className="flex justify-between font-mono text-xs text-muted mb-2">
            <label>Label</label>
          </div>
          <div className="flex gap-2 items-center flex-wrap">
            <button
              onClick={() =>
                setFontStyle({
                  ...fontStyle,
                  labelWeight:
                    fontStyle.labelWeight === "bold" ? "semibold" : "bold",
                })
              }
              className={`px-3 py-1 border font-mono text-sm transition-colors rounded ${fontStyle.labelWeight === "bold" ? "bg-accent border-accent text-white" : "bg-white border-border hover:border-muted"}`}
            >
              <span className="font-bold">Gras</span>
            </button>
            <button
              onClick={() =>
                setFontStyle({
                  ...fontStyle,
                  labelWeight:
                    fontStyle.labelWeight === "semibold"
                      ? "normal"
                      : "semibold",
                })
              }
              className={`px-3 py-1 border font-mono text-sm transition-colors rounded ${fontStyle.labelWeight === "semibold" ? "bg-accent border-accent text-white" : "bg-white border-border hover:border-muted"}`}
            >
              <span className="font-semibold">Semi-gras</span>
            </button>
            <button
              onClick={() =>
                setFontStyle({
                  ...fontStyle,
                  labelItalic: !fontStyle.labelItalic,
                })
              }
              className={`px-3 py-1 border font-mono text-sm transition-colors rounded ${fontStyle.labelItalic ? "bg-accent border-accent text-white" : "bg-white border-border hover:border-muted"}`}
            >
              <span className="italic">Italique</span>
            </button>
            <span
              className={`ml-auto text-sm px-2 py-1 rounded bg-white border border-border ${fontStyle.labelWeight === "bold" ? "font-bold" : ""} ${fontStyle.labelWeight === "semibold" ? "font-semibold" : ""} ${fontStyle.labelItalic ? "italic" : ""}`}
            >
              Aa
            </span>
          </div>
        </div>

        <div className="mb-3 p-3 border border-border rounded bg-surface/50">
          <div className="flex justify-between font-mono text-xs text-muted mb-2">
            <label>Valeur</label>
          </div>
          <div className="flex gap-2 items-center flex-wrap">
            <button
              onClick={() =>
                setFontStyle({
                  ...fontStyle,
                  valueWeight:
                    fontStyle.valueWeight === "bold" ? "semibold" : "bold",
                })
              }
              className={`px-3 py-1 border font-mono text-sm transition-colors rounded ${fontStyle.valueWeight === "bold" ? "bg-accent border-accent text-white" : "bg-white border-border hover:border-muted"}`}
            >
              <span className="font-bold">Gras</span>
            </button>
            <button
              onClick={() =>
                setFontStyle({
                  ...fontStyle,
                  valueWeight:
                    fontStyle.valueWeight === "semibold"
                      ? "normal"
                      : "semibold",
                })
              }
              className={`px-3 py-1 border font-mono text-sm transition-colors rounded ${fontStyle.valueWeight === "semibold" ? "bg-accent border-accent text-white" : "bg-white border-border hover:border-muted"}`}
            >
              <span className="font-semibold">Semi-gras</span>
            </button>
            <button
              onClick={() =>
                setFontStyle({
                  ...fontStyle,
                  valueItalic: !fontStyle.valueItalic,
                })
              }
              className={`px-3 py-1 border font-mono text-sm transition-colors rounded ${fontStyle.valueItalic ? "bg-accent border-accent text-white" : "bg-white border-border hover:border-muted"}`}
            >
              <span className="italic">Italique</span>
            </button>
            <span
              className={`ml-auto text-sm px-2 py-1 rounded bg-white border border-border ${fontStyle.valueWeight === "bold" ? "font-bold" : ""} ${fontStyle.valueWeight === "semibold" ? "font-semibold" : ""} ${fontStyle.valueItalic ? "italic" : ""}`}
            >
              Aa
            </span>
          </div>
        </div>
      </div>

      </fieldset>
      <div className="mt-auto">
        <button
          onClick={onPrint}
          disabled={total === 0}
          className="ui-button ui-button-primary ui-button-block ui-button-lg"
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <polyline points="6 9 6 2 18 2 18 9" />
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
            <rect x="6" y="14" width="12" height="8" />
          </svg>
          Imprimer les étiquettes
        </button>
      </div>
    </aside>
  );
};

export default SettingsPanel;
