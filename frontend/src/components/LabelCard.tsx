import { sourceRows } from '../utils/qrStatistics';
import LabelEditorModal from './LabelEditorModal';
import { labelToRecord, StoredLabel } from '../services/labelService';
import React, { useMemo, useState, useEffect, useLayoutEffect, useRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import { isBoxField, resolveBoxNumber } from "../utils/boxField";
import { createPortal } from "react-dom";
import BoxDetailsTable from "./BoxDetailsTable";
import { LabelRecord, LabelSize, LabelValue } from "../types";
import { useSettings } from "../contexts/SettingsContext";
import formatProductionDates from "../utils/formatProductionDates";
import { splitQrContent } from "../utils/qrParts";
import { buildQrText } from "../utils/qrContent";
import { mergeClientFields, isClientNameField, isClientNumberField, DisplayLine } from "../utils/clientPairs";
import { joinLabelFieldRange } from "../utils/labelFieldRange";

interface Props {
  onLabelSaved?: (label: StoredLabel) => void;
  record: LabelRecord;
  allFields: string[];
  visibleFields: string[];
  size: LabelSize;
  width?: number;
  boxNumber: string;
  boxField?: string;
  isCaissier?: boolean;
  metaFields?: Array<{ name: string; label: string; field_type: string }>;
}

const LabelCard: React.FC<Props> = ({
  record: sourceRecord,
  onLabelSaved,
  allFields,
  visibleFields,
  size,
  width,
  boxNumber: suppliedBoxNumber,
  boxField,
  isCaissier = false,
  metaFields = [],
}) => {
  const [record, setRecord] = useState(sourceRecord);
  const [editing, setEditing] = useState(false);
  useEffect(() => setRecord(current => current === sourceRecord ? current : sourceRecord), [sourceRecord]);
  const editable = Boolean(record.__labelId || (record.__agenceId && record.__typeId));
  const boxNumber = resolveBoxNumber(record, suppliedBoxNumber);
  const isNumberField = (name: string) => {
    const field = metaFields.find(
      (field) => field.name === name || field.label === name,
    );
    return (
      isBoxField(name) ||
      Boolean(field && (isBoxField(field.name) || isBoxField(field.label))) ||
      (name === boxField && !Object.keys(record).some(isBoxField))
    );
  };
  const {
    fontSize,
    fontStyle,
    fontFamily: settingsFontFamily,
    showQr: globalShowQr,
    valueSpacing,
    qrSpacing,
    boxPrefix,
    fieldRange,
    qrStatistics,
    clientListLayout = 'inline',
  } = useSettings();
  // Police par défaut plus lisible (DM Sans, déjà chargée dans index.css) ;
  // une autre police choisie dans les réglages reste respectée.
  const DEFAULT_LABEL_FONT = '"DM Sans", "Segoe UI", "Helvetica Neue", Arial, sans-serif';
  const fontFamily =
    !settingsFontFamily || /^\s*["']?arial/i.test(settingsFontFamily)
      ? DEFAULT_LABEL_FONT
      : settingsFontFamily;
  const showQr = record.__qrEnabled === 'true' ? true : record.__qrEnabled === 'false' ? false : globalShowQr;
  const displayBoxPrefix = boxPrefix.trim() || "Boîte N°";

  // ─── Helper pour récupérer la valeur  ──────────────────────
  const getFieldValue = (key: string): string => {
    // 1. Direct dans record
    if (
      record[key] !== undefined &&
      record[key] !== null &&
      record[key] !== ""
    ) {
      return formatValue(record[key]);
    }

    // 2. Dans metaValues
    const meta = record.metaValues as Record<string, any> | undefined;
    if (
      meta?.[key] !== undefined &&
      meta?.[key] !== null &&
      meta?.[key] !== ""
    ) {
      return formatValue(meta[key]);
    }

    // 3. Fallback avec normalize pour upload direct
    const val = getValue(record, key);
    return val !== undefined && val !== null && val !== ""
      ? formatValue(val)
      : "";
  };
  // Récupérer le libellé correspondant au champ
const getDisplayLabel = (key: string): string => {
  const field = metaFields.find(
    (field) => field.name === key || field.label === key
  );

  return field?.label || key;
};

  // ─── Récupération du nom de l'agence ──────────────────────
  const agenceValue = useMemo(() => {
    const agenceKeys = [
      "Nom de l' Agence",
      "Nom de l'Agence",
      "Nom Agence",
      "agence",
      "Agence",
      "agence_nom",
      "nom_agence",
      "nom",
      "DGEI",
      "dgei",
      "agence_nom_agence",
      "Non Agence",
      "libelle_agence",
    ];

    for (const key of agenceKeys) {
      const value = getFieldValue(key);
      if (value) return value;
    }

    for (const field of visibleFields) {
      if (isClientNameField(field) || isClientNumberField(field)) continue;
      const lowerField = field.toLowerCase();
      if (
        lowerField.includes("agence") ||
        lowerField.includes("dgei") ||
        lowerField.includes("nom")
      ) {
        const value = getFieldValue(field);
        if (value) return value;
      }
    }

    if (metaFields.length > 0) {
      for (const mf of metaFields) {
        if (
          isClientNameField(mf.name) || isClientNameField(mf.label) ||
          isClientNumberField(mf.name) || isClientNumberField(mf.label)
        ) continue;
        const lowerLabel = mf.label.toLowerCase();
        const lowerName = mf.name.toLowerCase();
        if (
          lowerLabel.includes("agence") ||
          lowerName.includes("agence") ||
          lowerLabel.includes("dgei") ||
          lowerName.includes("dgei") ||
          lowerLabel.includes("nom") ||
          lowerName.includes("nom")
        ) {
          const value = getFieldValue(mf.name) || getFieldValue(mf.label);
          if (value) return value;
        }
      }
    }

    for (const key of Object.keys(record)) {
      if (isClientNameField(key) || isClientNumberField(key)) continue;
      const lowerKey = key.toLowerCase();
      if (
        lowerKey.includes("agence") ||
        lowerKey.includes("dgei") ||
        lowerKey.includes("nom")
      ) {
        const value = getFieldValue(key);
        if (value) return value;
      }
    }

    return "";
  }, [record, visibleFields, metaFields]);

  // ─── Récupération des valeurs (EXCLURE l'agence) ─────────
  const displayValues = useMemo(() => {
    const result: Array<{ name: string; value: string; multiline?: boolean; groups?: DisplayLine[][] }> = [];
    const finish = () => {
      const boxFields = result.filter((field) => isNumberField(field.name));
      const preferred =
        boxFields.find(
          (field) =>
            field.name !== "numero_boite" && field.name !== "boxNumber",
        ) || boxFields[0];
      const unique = result
        .filter((field) => !isNumberField(field.name) || field === preferred)
        .map((field) =>
          isNumberField(field.name) ? { ...field, value: boxNumber } : field,
        );
      return mergeClientFields(joinLabelFieldRange(unique, fieldRange), sourceRows(record));
    };

    if (metaFields.length > 0) {
      // Respecter exactement l'ordre et les champs cochés du panneau,
      // y compris le numéro de boîte qui n'est pas toujours un MetaField.
      for (const fieldName of visibleFields) {
        const mf = metaFields.find(
          (field) => field.name === fieldName || field.label === fieldName,
        );
        const name = mf?.name || fieldName;
        const label = mf?.label || fieldName;
        const value = getFieldValue(name) || getFieldValue(label);

        const isAgence =
          value === agenceValue &&
          agenceValue !== "" &&
          (name.toLowerCase().includes("agence") ||
            label.toLowerCase().includes("agence") ||
            name.toLowerCase().includes("dgei") ||
            label.toLowerCase().includes("dgei") ||
            name.toLowerCase().includes("nom") ||
            label.toLowerCase().includes("nom"));

        if (value && !isAgence) {
          result.push({ name: label, value });
        }
      }
      return finish();
    }

    for (const field of visibleFields) {
      const value = getFieldValue(field);
      const isAgence =
        value === agenceValue &&
        agenceValue !== "" &&
        (field.toLowerCase().includes("agence") ||
          field.toLowerCase().includes("dgei") ||
          field.toLowerCase().includes("nom"));

      if (value && !isAgence) {
        result.push({ name: field, value });
      }
    }

    return finish();
  }, [
    record,
    visibleFields,
    metaFields,
    agenceValue,
    fieldRange,
    boxNumber,
    boxField,
  ]);

  // ─── Données QR ────────────────────────────────────────────

  // ─── Répartition des dossiers et génération des QR ────────

const qrContent = useMemo(() => {
  const rows = sourceRows(record);

  if (!rows || !rows.length) {
    return {
      batches: [],
      parts: [],
      error:
        "Impossible de calculer les statistiques : les lignes sources des dossiers ne sont pas disponibles. Réimportez le fichier Excel.",
    };
  }

  // Contenu paramétrable (réglages « Contenu du QR code »).
  const built = buildQrText(rows, boxNumber, qrStatistics, metaFields, allFields);
  if (built.error) return { batches: [], parts: [], error: built.error };

  // Si le détail est long, il est réparti sur plusieurs QR (lus dans l'ordre).
  const split = splitQrContent(built.text, boxNumber);

  if (split.error || !split.parts.length) {
    return {
      batches: [],
      parts: [],
      error:
        split.error ||
        "Le contenu dépasse la capacité des QR codes. Réduisez le nombre de colonnes affichées pour chaque dossier.",
    };
  }

  return {
    batches: split.parts.map((value) => ({
      record,
      dossierCount: rows.length,
      value,
    })),
    parts: split.parts,
    error: undefined,
  };
}, [record, allFields, boxNumber, metaFields, qrStatistics]);




  const hasData = displayValues.length > 0;
  const [showQrModal, setShowQrModal] = useState(false);
  const [selectedQrIndex, setSelectedQrIndex] = useState(0);

  const fieldCount = displayValues.length;
  

  // ─── Tailles ──────────────────────────────────────────────
  const getValueSize = () => {
    if (fieldCount <= 2) return `${fontSize.valueSize + 14}px`;
    if (fieldCount <= 4) return `${fontSize.valueSize + 8}px`;
    return `${fontSize.valueSize}px`;
  };

  const qrSize = Number(record.__qrSize) || fontSize.qrSize;
  const renderedQrSize = qrContent.parts.length > 2
    ? Math.max(120, Math.min(qrSize, 150))
    : qrSize;

  const valueSize = getValueSize();

  const valueWeightClass =
    fontStyle.valueWeight === "bold"
      ? "font-bold"
      : fontStyle.valueWeight === "semibold"
        ? "font-semibold"
        : "font-normal";

  const valueItalicClass = fontStyle.valueItalic ? "italic" : "";

  // ─── Libellés (« Type de document », « Nom Client »…) : réglables ───
  const labelStyle: React.CSSProperties = {
    fontFamily,
    fontSize: `${fontSize.labelSize || 14}px`,
    fontWeight: fontStyle.labelWeight === "semibold" ? 600 : fontStyle.labelWeight === "normal" ? 400 : 700,
    fontStyle: fontStyle.labelItalic ? "italic" : "normal",
    lineHeight: 1.25,
  };

  // ─── Couleurs ─────────────────────────────────────────────
  const labelColors = [
    { bg: "bg-blue-50", border: "border-blue-200" },
    { bg: "bg-green-50", border: "border-green-200" },
    { bg: "bg-purple-50", border: "border-purple-200" },
    { bg: "bg-amber-50", border: "border-amber-200" },
  ];

  const colorIndex = Math.min(fieldCount - 1, labelColors.length - 1);
  const color = labelColors[Math.max(0, colorIndex)];

  // ─── Taille des paires "numéro : nom" : suit le curseur « Valeur » ───
  // Réglable dans « Contenu et espacement » > Valeur (la moitié de la valeur choisie).
  const PAIR_SIZE_RATIO = 0.5;
  const pairSizePx = Math.max(6, Math.round(fontSize.valueSize * PAIR_SIZE_RATIO));

  // ─── Ajustement automatique : la liste rétrécit pour ne jamais déborder ───
  // Le bloc central occupe la place libre au-dessus du QR. S'il est trop grand
  // (beaucoup d'enregistrements), on réduit --fit jusqu'à ce que tout tienne.
  const contentRef = useRef<HTMLDivElement>(null);
  const fitSignature = [
    displayValues.map((field) => field.value).join("|"),
    pairSizePx,
    valueSize,
    renderedQrSize,
    showQr,
    fontFamily,
    clientListLayout,
    fontSize.labelSize,
  ].join("#");

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const MIN_FIT = 0.4;
    const overflows = () =>
      el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
    const fit = () => {
      let scale = 1;
      el.style.setProperty("--fit", "1");
      while (scale > MIN_FIT && overflows()) {
        scale = Math.max(MIN_FIT, scale * 0.94);
        el.style.setProperty("--fit", scale.toFixed(3));
      }
    };
    fit();

    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    observer?.observe(el);
    const printQuery = window.matchMedia?.("print");
    window.addEventListener("beforeprint", fit);
    window.addEventListener("resize", fit);
    printQuery?.addEventListener?.("change", fit);
    document.fonts?.ready.then(fit);
    return () => {
      observer?.disconnect();
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("resize", fit);
      printQuery?.removeEventListener?.("change", fit);
    };
  }, [fitSignature]);

  return (
    <div
      data-perf-label-card="true"
      data-perf-qr-count={showQr && !qrContent.error ? qrContent.parts.length : 0}
      className={`label-card ${isCaissier ? "border-emerald-500 border-2 shadow-lg" : ""} ${color.bg} ${color.border}`}
      style={{ position: 'relative', ...(width ? { width } : {}) }}
      onClick={editable ? () => setEditing(true) : undefined}
    >
      {editable && <button type="button" className="no-print absolute right-2 top-2 bg-white border rounded px-2 py-1 text-xs z-10"
        aria-label={`Modifier la boîte ${boxNumber}`} onClick={event => { event.stopPropagation(); setEditing(true); }}>Modifier</button>}
      {editing && <LabelEditorModal record={record} onClose={() => setEditing(false)} onSaved={label => {
        setRecord({ ...record, ...labelToRecord(label), metaValues: label.metaValues } as unknown as LabelRecord);
        onLabelSaved?.(label);
      }} />}
      {/* NOM DE L'AGENCE en haut - Utilise agenceSize */}
      {agenceValue && (
        <div className="label-agency text-center mb-2 pb-4 border-b-2 border-border/60">
          <span
            className="font-mono font-extrabold text-primary tracking-wider"
            style={{
              fontSize: `${fontSize.agenceSize}px`,
              letterSpacing: "0.15em",
              lineHeight: "1.4",
              display: "block",
              fontFamily: fontFamily,
            }}
          >
            {agenceValue}
          </span>
        </div>
      )}

      {!hasData ? (
        <p className="font-mono text-sm text-muted italic text-center py-6">
          Aucune donnée disponible
        </p>
      ) : (
        <>
          {/* Valeurs centrales avec espaces - Utilise valueSize */}
          <div
            ref={contentRef}
            className="print-label-content flex-1 text-center "
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "1.5mm",
            }}
          >

{displayValues.map(({ name, value, multiline, groups }, index) => {
  const isBoxNumber = isNumberField(name);

  const datePattern = /\d{2}\/\d{2}\/\d{4}/g;
  const found = String(value).match(datePattern);

  const displayLabel = isBoxNumber
    ? displayBoxPrefix
    : name;

  // Numéro de boîte : "Boîte N° 24" sur une seule ligne, libellé et numéro à la même taille
  if (isBoxNumber && !multiline) {
    return (
      <div
        key={index}
        className="p-1.5 rounded bg-white/50 hover:bg-white/80 transition-colors"
      >
        <span
          className={`text-primary ${valueWeightClass} ${valueItalicClass}`}
          style={{
            fontSize: valueSize,
            fontFamily,
            lineHeight: "1.2",
            fontWeight: 800,
            wordBreak: "break-word",
          }}
        >
          <span style={{ fontSize: "0.8em" }}>{displayLabel}</span> {value}
        </span>
      </div>
    );
  }

  // Affichage des champs contenant plusieurs dates
  if (!multiline && found && found.length > 1 && !value.includes(" à ")) {
    const groups = formatProductionDates(found);

    return (
      <div
        key={index}
        className="font-mono p-1.5 rounded bg-white/50 hover:bg-white/80 transition-colors"      >
        <div className="label-field-name text-gray-700 mb-1" style={labelStyle}>
          {displayLabel}
        </div>

        <div className="flex flex-wrap justify-center gap-2">
          {groups.map((g, gi) => (
            <div
              key={gi}
              className="px-1 text-center text-sm"
              style={{ minWidth: 100 }}
            >
              <span
                className={`text-primary ${valueWeightClass} ${valueItalicClass}`}
                style={{ fontSize: valueSize, fontFamily }}
              >
                {g}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Affichage des champs normaux
  // « Type de document » : une seule mention (sans doublon singulier/pluriel) et en plus petit.
  const isTypeDocument = isTypeDocumentField(name);
  const shownValue = isTypeDocument ? dedupeVariants(String(value)) : value;
  // Liste de noms clients : chaque nom reste entier et bien séparé des autres.
  const nameList = !multiline && isNameListField(name) ? splitNameList(String(value)) : [];
  return (
    <div
      key={index}
      className="font-mono p-1.5 rounded bg-white/50 hover:bg-white/80 transition-colors"
    >
      {displayLabel && (
        <div className="label-field-name text-gray-700 mb-1" style={labelStyle}>
          {displayLabel}
        </div>
      )}

      {nameList.length > 1 ? (
        <div
          className={`label-name-list text-primary ${valueWeightClass} ${valueItalicClass}`}
          style={{
            fontSize: `calc(${valueSize} * 0.85 * var(--fit, 1))`,
            fontFamily,
            lineHeight: 1.3,
            display: "flex",
            flexDirection: clientListLayout === "lines" ? "column" : "row",
            flexWrap: "wrap",
            justifyContent: "center",
            alignItems: "center",
            rowGap: clientListLayout === "lines" ? "0.25em" : "0.35em",
            columnGap: "0.35em",
            width: "100%",
          }}
        >
          {nameList.map((item, itemIndex) => (
            <span
              key={itemIndex}
              className="label-name-item"
              style={
                clientListLayout === "inline"
                  ? {
                      // Une pastille par nom : les noms ne se mélangent plus.
                      display: "inline-block",
                      padding: "0.08em 0.45em",
                      border: "1px solid rgba(0, 0, 0, 0.28)",
                      borderRadius: "0.3em",
                      background: "rgba(255, 255, 255, 0.7)",
                      whiteSpace: item.length > 28 ? "normal" : "nowrap",
                      wordBreak: "break-word",
                    }
                  : { display: "block", wordBreak: "break-word" }
              }
            >
              {item}
            </span>
          ))}
        </div>
      ) : multiline && groups ? (
        // Un bloc par enregistrement : N° compte (gras), N° client, Nom client.
        // Même police et même taille pour toutes les lignes.
        groups.map((lines, groupIndex) => (
          <span
            key={groupIndex}
            className={`text-primary ${valueItalicClass}`}
            style={{
              display: "block",
              fontSize: `calc(${pairSizePx}px * var(--fit, 1))`,
              fontFamily,
              wordBreak: "break-word",
              lineHeight: "1.45",
              marginTop: groupIndex === 0 ? 0 : "0.5em",
            }}
          >
            {lines.map((line, lineIndex) => (
              <span
                key={lineIndex}
                style={
                  line.segments
                    ? {
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "center",
                        columnGap: "1.5em",
                      }
                    : {
                        display: "block",
                        fontWeight: line.bold ? 700 : 400,
                        fontSize: line.large ? "1.4em" : undefined,
                      }
                }
              >
                {line.segments
                  ? line.segments.map((segment, segmentIndex) => (
                      <span
                        key={segmentIndex}
                        style={{ fontWeight: segment.bold ? 700 : 400, whiteSpace: "nowrap" }}
                      >
                        {segment.text}
                      </span>
                    ))
                  : line.text}
              </span>
            ))}
          </span>
        ))
      ) : (
        <span
          className={`text-primary ${valueWeightClass} ${valueItalicClass}`}
          style={{
            fontSize: multiline
              ? `calc(${pairSizePx}px * var(--fit, 1))`
              : isTypeDocument ? `${fontSize.valueSize}px` : valueSize,
            fontFamily,
            whiteSpace: multiline ? "pre-line" : "normal",
            wordBreak: "break-word",
            lineHeight: "1.4",
          }}
        >
          {shownValue || "—"}
        </span>
      )}
    </div>
  );
})}

          </div>

          {/* QR Code en bas avec plus d'espace */}
          {showQr && (
            <div className="print-label-qr flex flex-col items-center w-full">
              {qrContent.error ? (
                <p
                  role="alert"
                  className="text-sm font-bold text-red-700 border border-red-700 p-2"
                >
                  {qrContent.error}
                </p>
              ) : (
                <div
                  className="grid justify-center w-full"
                  style={{
                    gridTemplateColumns: `repeat(${Math.min(qrContent.parts.length, 2)}, ${renderedQrSize}px)`,
                    gap: `${qrSpacing}px`,
                  }}
                >
                  {qrContent.parts.map((value, index) => (
                    <button
                      type="button"
                      key={index}
                      className="bg-white shrink-0 flex flex-col items-center rounded cursor-pointer"
                      style={{
                        width: renderedQrSize,
                        gridColumn:
                          qrContent.parts.length > 1 &&
                          qrContent.parts.length % 2 === 1 &&
                          index === qrContent.parts.length - 1
                            ? "1 / -1"
                            : undefined,
                        justifySelf: "center",
                      }}
                      title="Cliquer pour voir les détails de la boîte"
                      onClick={event => {
  event.stopPropagation();
  setSelectedQrIndex(index);
  setShowQrModal(true);
}}
                    >
                      <QRCodeSVG
                        value={value}
                        size={renderedQrSize}
                        style={{ width: renderedQrSize, height: renderedQrSize, flexShrink: 0 }}
                        fgColor="#000000"
                        bgColor="#ffffff"
                        level="L"
                        includeMargin={true}
                      />
                      {qrContent.parts.length > 1 && (
                        <span className="text-xs font-bold text-black">
                          QR {index + 1}/{qrContent.parts.length}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {qrContent.parts.length > 1 && (
                <p className="text-xs text-center mt-1">
                  Scanner les {qrContent.parts.length} QR dans l’ordre pour lire
                  toutes les informations.
                </p>
              )}
            </div>
          )}

          {/* Modal interactif — non imprimé — affiche le tableau du QR */}
          {showQr &&
            showQrModal &&
            createPortal(
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden" onClick={event => event.stopPropagation()}>
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Détails de la boîte"
                  className="bg-white rounded shadow-lg max-w-5xl w-full max-h-[90vh] overflow-y-auto min-w-0 p-4"
                >
                  <div className="flex justify-between items-center mb-3">
                    <h3 className="text-lg font-medium">
                      Détails de la boîte {boxNumber}
                    </h3>
                    <button
                      onClick={() => setShowQrModal(false)}
                      className="px-2 py-1 bg-gray-100 rounded"
                      aria-label="Fermer"
                    >
                      Fermer
                    </button>
                  </div>
                  <div className="overflow-auto">
                    <BoxDetailsTable
                      boxNumber={boxNumber}
                      record={qrContent.batches[selectedQrIndex]?.record ?? record}
                      fields={
                        metaFields.length > 0
                          ? metaFields
                          : allFields.map((name) => ({ name, label: name }))
                      }
                    />
                  </div>
                </div>
              </div>,
              document.body,
            )}
        </>
      )}
    </div>
  );
};

// ─── Fonctions utilitaires ────────────────────────────────
/** Champ contenant des noms (ex. « Nom Client », « Client », « Raison sociale »). */
function isNameListField(name: string): boolean {
  const key = normalizeText(name).replace(/[^a-z]/g, "");
  if (isClientNumberField(name)) return false;
  return isClientNameField(name) || key === "client" || key === "clients" || key.includes("raisonsociale") || key.includes("nomentreprise");
}

/** « A, B, C » → ["A", "B", "C"] (sans doublons ni éléments vides). */
function splitNameList(value: string): string[] {
  return Array.from(new Set(value.split(/\s*[,;]\s+|\s*;\s*|\n+/).map((item) => item.trim()).filter(Boolean)));
}

function formatValue(value: LabelValue): string {
  if (Array.isArray(value)) {
    return value.filter((v) => v && v.toString().trim()).join(", ");
  }

  // ✅ AJOUT 1 : Si c'est une année (4 chiffres entre 1900 et 2100), la garder telle quelle
  // Empêche "2015" d'être reformaté en "07/07/1905"
  if (typeof value === "string" || typeof value === "number") {
    const str = String(value).trim();
    if (/^(19|20)\d{2}$/.test(str)) {
      return str;
    }
  }

  // Si c'est une vraie Date JS, conserver la date exacte.
  const anyValue = value as any;
  if (anyValue instanceof Date && !Number.isNaN(anyValue.getTime())) {
    const y = anyValue.getFullYear();
    const day = String(anyValue.getDate()).padStart(2, "0");
    const month = String(anyValue.getMonth() + 1).padStart(2, "0");
    return `${day}/${month}/${y}`;
  }

  if (typeof value === "string") return value;

  if (typeof value === "number") return value.toString();
  return String(value);
}

const isTypeDocumentField = (name: string): boolean =>
  /^type(de)?documents?$/.test(normalizeText(name).replace(/[^a-z]/g, ""));

// « Dossier de crédit, Dossiers de crédit » -> « Dossier de crédit » :
// les variantes qui ne diffèrent que par la casse, les accents, les espaces ou le pluriel
// sont regroupées ; on garde la plus courte (le singulier).
function dedupeVariants(value: string): string {
  const parts = value.split(/\s*[,;]\s*/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return value;
  const keyOf = (text: string) =>
    normalizeText(text).replace(/\s+/g, " ").split(" ").map((word) => (word.length > 3 ? word.replace(/s$/, "") : word)).join(" ");
  const kept = new Map<string, string>();
  for (const part of parts) {
    const key = keyOf(part);
    const current = kept.get(key);
    if (current === undefined || part.length < current.length) kept.set(key, part);
  }
  return Array.from(kept.values()).join(", ");
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const KEY_MAPPING: Record<string, string> = {
  boxNumber: "N° Boîte",
  box: "N° Boîte",
  boite: "N° Boîte",
  boîte: "N° Boîte",
  num_box: "N° Boîte",
  no_box: "N° Boîte",
  numero: "N° Boîte",
  numéro: "N° Boîte",
  date: "Date",
  jour: "Date",
  type: "Type",
  typ: "Type",
  caissier: "Caissiers",
  caissiers: "Caissiers",
  caissiere: "Caissiers",
  preparateur: "Caissiers",
  prep: "Caissiers",
  observation: "Observation",
  obs: "Observation",
  remarque: "Observation",
  note: "Note",
  annee: "Année",
  année: "Année",
  agence: "Nom de l'Agence",
};

function getDisplayKey(rawKey: string): string {
  return KEY_MAPPING[normalizeText(rawKey)] || rawKey;
}

function findValue(
  record: LabelRecord,
  possibleKeys: string[],
): LabelValue | undefined {
  for (const key of possibleKeys) {
    const normalizedKey = normalizeText(key);
    for (const recordKey of Object.keys(record)) {
      if (normalizeText(recordKey) === normalizedKey) {
        const val = record[recordKey];
        if (val !== undefined && val !== null && val !== "") {
          return val;
        }
      }
    }
  }
  return undefined;
}
function splitClientValues(value: string): string[] {
  return String(value)
    .split(/\s*[,;\n|]\s*/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function getValue(record: LabelRecord, key: string): LabelValue | undefined {
  if (record[key] !== undefined && record[key] !== null && record[key] !== "") {
    return record[key];
  }

  const displayName = KEY_MAPPING[key];
  if (displayName) {
    const found = findValue(record, [displayName]);
    if (found !== undefined) return found;
  }

  const normalized = normalizeText(key);
  for (const recordKey of Object.keys(record)) {
    if (normalizeText(recordKey) === normalized) {
      const val = record[recordKey];
      if (val !== undefined && val !== null && val !== "") {
        return val;
      }
    }
  }

  return undefined;
}

export default React.memo(LabelCard);