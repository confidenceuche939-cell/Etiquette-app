import { labelToRecord, StoredLabel } from '../services/labelService';
import React, { useCallback, useMemo, useRef, useState, useEffect } from "react";
import { isBoxField } from '../utils/boxField';
import FileUpload from "../components/FileUpload";
import ServiceSelect from "../components/ServiceSelect";
import { useModeleEtiquette } from "../components/useModeleEtiquette";
import SettingsPanel from "../components/SettingsPanel";
import PrintPreview, { PrintPreviewHandle } from "../components/PrintPreview";
import { uploadExcel } from "../services/api";
import { getAllAgences, Agence } from "../services/agenceService";
import {
  getTypesByAgence,
  TypeDocument,
} from "../services/typeDocumentService";
import {
  LabelRecord,
  BoxGroup,
  ColumnCount,
  LabelSize,
  FieldFilters,
} from "../types";
import { useSettings } from "../contexts/SettingsContext";
import { createPerfId, logFrontendPerf, perfNow, printWithPerformance } from "../utils/performance";

// ─── Helpers ──────────────────────────────────────────────────

const DATE_FIELD_RE = /\b(date|jour|production|expiration|echeance)\b/i;
const ERROR_PAGE_SIZE = 10;

interface ValidationRowError {
  row: number | string;
  sheet: string;
}

function normalizeText(value: unknown) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function isDateField(field: string) {
  const normalized = normalizeText(field);
  if (/\b(annee|annees|year|years)\b/.test(normalized)) return false;
  return DATE_FIELD_RE.test(normalized);
}

function parseRecordDate(value: unknown) {
  const text = String(value ?? "").trim();
  const match = text.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (match) {
    const [, day, month, year] = match;
    return new Date(Number(year), Number(month) - 1, Number(day));
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseInputDate(value?: string) {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function hasActiveFilter(filter?: FieldFilters[string]) {
  return Boolean(filter?.value?.trim() || filter?.from || filter?.to);
}

function recordMatchesFilters(record: LabelRecord, filters: FieldFilters) {
  return Object.entries(filters).every(([field, filter]) => {
    if (!hasActiveFilter(filter)) return true;

    if (isDateField(field)) {
      const recordDate = parseRecordDate(String(record[field] ?? ""));
      if (!recordDate) return false;
      const from = parseInputDate(filter.from);
      const to = parseInputDate(filter.to);
      if (from && recordDate < from) return false;
      if (to && recordDate > to) return false;
      return true;
    }

    const wanted = normalizeText(filter.value);
    if (!wanted) return true;
    return normalizeText(String(record[field] ?? "")).includes(wanted);
  });
}

function isYearField(field: string) {
  const normalized = normalizeText(field);
  return (
    normalized === "annee" ||
    normalized === "annees" ||
    normalized === "year" ||
    normalized.includes("annee")
  );
}

function recordMatchesSelectedYears(
  record: LabelRecord,
  selectedYears: string[],
): boolean {
  if (selectedYears.length === 0) return true;
  
  const sheetYear = String(record._sheetYear || "").trim();
  if (sheetYear && selectedYears.includes(sheetYear)) return true;
  
  const yearFields = Object.keys(record).filter(f => 
    isYearField(f) || 
    f === 'annee' || 
    f === 'année' ||
    f === 'year'
  );
  
  for (const field of yearFields) {
    const value = String(record[field] ?? "").trim();
    if (!value) continue;
    
    const years = value.split(/[,;|]/).map(y => y.trim()).filter(Boolean);
    if (years.some(year => selectedYears.includes(year))) return true;
  }
  
  const boxNumberKeys = ["N° de la Boite", "N° de la Boîte", "numero_boite", "Numéro de la boite"];
  for (const key of boxNumberKeys) {
    const boxNumber = String(record[key] || "").trim();
    if (boxNumber) {
      const match = boxNumber.match(/\/(20\d{2})/);
      if (match && selectedYears.includes(match[1])) return true;
    }
  }
  
  return false;
}

function extractYearFromBoxNumber(boxNumber: string): string | null {
  const match = boxNumber.match(/\/(20\d{2})/);
  return match ? match[1] : null;
}

function mergeRecords(records: LabelRecord[]): LabelRecord[] {
  if (records.length <= 1) return records;

  const merged: LabelRecord = {};
  const allKeys = new Set<string>();
  records.forEach((r) => Object.keys(r).forEach((k) => allKeys.add(k)));

  for (const key of allKeys) {
    const values = records.map((r) => String(r[key] ?? "").trim());
    const uniqueValues = [...new Set(values)].filter((v) => v !== "");

    if (uniqueValues.length === 0) {
      merged[key] = "";
    } else if (uniqueValues.length === 1) {
      merged[key] = uniqueValues[0];
    } else {
      merged[key] = uniqueValues.join(", ");
    }
  }

  merged.__sourceRows = JSON.stringify(records.flatMap(record => {
    try {
      const rows = JSON.parse(String(record.__sourceRows || 'null'));
      if (Array.isArray(rows)) return rows;
    } catch { /* Conserver la ligne telle quelle si nécessaire. */ }
    return [record];
  }));
  return [merged];
}

function groupByBox(records: LabelRecord[], boxField: string): BoxGroup[] {
  const groups = new Map<string, { records: LabelRecord[]; year: string }>();
  
  for (const record of records) {
    const boxVal = String(record[boxField] ?? "").trim() || "Sans boîte";
    const year = String(record._sheetYear || record.annee || record.année || "").trim();
    
    if (!groups.has(boxVal)) {
      groups.set(boxVal, { records: [], year });
    }
    groups.get(boxVal)!.records.push(record);
  }
  
  return Array.from(groups.entries())
    .map(([boxNumber, { records, year }]) => ({
      boxNumber,
      records: mergeRecords(records),
      year: year || extractYearFromBoxNumber(boxNumber) || undefined,
    }))
    .sort((a, b) => {
      if (a.year !== b.year) {
        return (a.year || '').localeCompare(b.year || '');
      }
      return a.boxNumber.localeCompare(b.boxNumber, undefined, { numeric: true });
    });
}

// ─── Contenu statique de la page d'accueil ────────────────────

const PARCOURS = ["Importer", "Vérifier", "Imprimer"];

const ETAPES_AIDE: [string, string][] = [
  ["Importer", "Choisissez le service et le type, puis déposez le fichier Excel."],
  ["Vérifier", "Consultez les boîtes et leurs dossiers pour repérer les erreurs."],
  ["Imprimer", "Réglez le format de l’étiquette et lancez l’impression."],
];

const COLONNES_ATTENDUES = ["N° de la Boite", "Date de Production", "Type de Document", "Nom des caissiers", "Nom de l'Agence", "Année"];

const EXEMPLE_LIGNES = [
  ["001/2023", "08/08/2023", "Pièces de caisse", "Djénéba C.", "DGEI", "2023"],
  ["002/2023", "09/08/2023", "Pièces de caisse", "Moussa D.", "DGEI", "2023"],
];

// ─── Icônes ───────────────────────────────────────────────────

const Svg: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className || ""}`}>
    {children}
  </svg>
);
const IconChevron = () => <Svg className="!h-4 !w-4 text-secondary"><path d="m9 6 6 6-6 6" /></Svg>;
const IconCheck = () => <Svg><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></Svg>;
const IconAlert = () => <Svg><circle cx="12" cy="12" r="9" /><path d="M12 8v5" /><path d="M12 16.5h.01" /></Svg>;
const IconInfo: React.FC<{ className?: string }> = ({ className }) => <Svg className={className}><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 7.5h.01" /></Svg>;
const IconLock = () => <Svg><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Svg>;
const IconSpinner = () => <Svg className="animate-spin motion-reduce:animate-none text-accent"><path d="M12 3a9 9 0 1 0 9 9" /></Svg>;

// ─── Composant Home ───────────────────────────────────────────

const Home: React.FC = () => {
  const previewRef = useRef<PrintPreviewHandle>(null);
  const {
    cols,
    size,
    visibleFields,
    filters,
    setCols,
    setSize,
    setVisibleFields,
    setFilters,
    updateFilter,
    clearFilters,
    toggleField,
    reorderFields,
  } = useSettings();

  const [boxes, setBoxes] = useState<BoxGroup[]>([]);
  const [rawRecords, setRawRecords] = useState<LabelRecord[]>([]);
  const [fields, setFields] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [validationErrors, setValidationErrors] = useState<ValidationRowError[]>([]);
  const [validationErrorPage, setValidationErrorPage] = useState(0);
  const [filename, setFilename] = useState("");
  const [boxField, setBoxField] = useState<string>("");
  const [enrichedInfo, setEnrichedInfo] = useState<{ original: number; saved: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [selectedYears, setSelectedYears] = useState<string[]>([]);
  const [detectedFields, setDetectedFields] = useState<string[]>([]);
  const [availableYearsFromFile, setAvailableYearsFromFile] = useState<string[]>([]);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [importStats, setImportStats] = useState<{
    saved: number;
    doublons: number;
    agences: number;
    nouvellesAgences: number;
    types: number;
    nouveauxTypes: number;
    relations: number;
    isReimport: boolean;
    message?: string;
  } | null>(null);

  const [agences, setAgences] = useState<Agence[]>([]);
  const [types, setTypes] = useState<TypeDocument[]>([]);
  const [selectedAgenceId, setSelectedAgenceId] = useState<number | null>(null);
  const [selectedTypeId, setSelectedTypeId] = useState<number | null>(null);
  const modeleEtiquette = useModeleEtiquette(selectedTypeId, true);
  const [loadingAgences, setLoadingAgences] = useState(false);

  useEffect(() => {
    const loadAgences = async () => {
      setLoadingAgences(true);
      try {
        const response = await getAllAgences();
        setAgences(response.data);
        if (response.data.length > 0) {
          setSelectedAgenceId(response.data[0].id);
        }
      } catch (err) {
        console.error("Erreur chargement agences", { statusCode: (err as any)?.response?.status || 0 });
        setError("Impossible de charger les agences");
      } finally {
        setLoadingAgences(false);
      }
    };
    loadAgences();
  }, []);

  useEffect(() => {
    const loadTypes = async () => {
      if (!selectedAgenceId) {
        setTypes([]);
        setSelectedTypeId(null);
        return;
      }

      try {
        const response = await getTypesByAgence(selectedAgenceId);
        setTypes(response.data);
        if (response.data.length > 0) {
          setSelectedTypeId(response.data[0].id);
        } else {
          setSelectedTypeId(null);
        }
      } catch (err) {
        console.error("Erreur chargement types", { statusCode: (err as any)?.response?.status || 0 });
        setTypes([]);
        setSelectedTypeId(null);
      }
    };
    loadTypes();
  }, [selectedAgenceId]);

  const allRecords = rawRecords;
  
  const filteredRecords = useMemo(
    () =>
      allRecords.filter((record) => {
        const matchesFilters = recordMatchesFilters(record, filters);
        if (!matchesFilters) return false;
        
        const matchesYears = recordMatchesSelectedYears(record, selectedYears);
        if (!matchesYears) return false;
        
        return true;
      }),
    [allRecords, filters, selectedYears],
  );

  const availableYears = useMemo(() => {
    if (availableYearsFromFile.length > 0) {
      return availableYearsFromFile;
    }
    return [...new Set(
      allRecords.flatMap((record) => {
        const years: string[] = [];
        if (record._sheetYear) years.push(String(record._sheetYear));
        Object.keys(record).forEach(key => {
          if (isYearField(key) || key === 'annee' || key === 'année') {
            const value = String(record[key] ?? "").trim();
            if (value) {
              value.split(/[,;|]/).forEach(y => {
                const trimmed = y.trim();
                if (trimmed) years.push(trimmed);
              });
            }
          }
        });
        return years;
      })
    )].sort();
  }, [allRecords, availableYearsFromFile]);

  const filteredBoxes = useMemo(() => {
    if (!boxField || !filteredRecords.length) return [];
    return groupByBox(filteredRecords, boxField);
  }, [filteredRecords, boxField]);

  const displayError = (
    errorMessage: string,
    rowErrors: ValidationRowError[] = [],
  ) => {
    let displayMsg = errorMessage;
    let suggestion = '';
    
    if (errorMessage.includes("type") && errorMessage.includes("Pièce de caisse")) {
      suggestion = '\n💡 Astuce: Sélectionnez "Pièces de caisse" dans le menu déroulant.';
    } else if (errorMessage.includes("agence")) {
      suggestion = '\n💡 Astuce: Vérifiez que le nom de l\'agence correspond à celui sélectionné.';
    } else if (errorMessage.includes("créer un nouveau type")) {
      suggestion = '\n💡 Astuce: Créez d\'abord ce type dans la section "Types de documents".';
    }
    
    setError(displayMsg + suggestion);
    setValidationErrors(rowErrors);
    setValidationErrorPage(0);
    setBoxes([]);
    setRawRecords([]);
    setUploadSuccess(false);
  };

  const handleFile = async (file: File) => {
    if (!selectedAgenceId) {
      setError("Veuillez sélectionner une agence");
      return;
    }
    if (!selectedTypeId) {
      setError("Veuillez sélectionner un type de document");
      return;
    }

    const perfId = createPerfId();
    const importStartedAt = perfNow();
    logFrontendPerf("import-start", 0, { fileBytes: file.size }, perfId);
    setLoading(true);
    setError("");
    setValidationErrors([]);
    setValidationErrorPage(0);
    setEnrichedInfo(null);
    setImportStats(null);
    setUploadSuccess(false);
    setBoxes([]);
    setRawRecords([]);

    setFilename(file.name);
    setFilters({});
    setAvailableYearsFromFile([]);
    setSelectedYears([]);
    setSheetNames([]);
    setUploading(true);
    setError("⏳ Envoi, lecture et enregistrement du fichier en cours...");

    try {
      
      try {
        const formDataStartedAt = perfNow();
        const formData = new FormData();
        formData.append("file", file);
        formData.append("agence_id", String(selectedAgenceId));
        formData.append("type_document_id", String(selectedTypeId));
        logFrontendPerf("upload-formdata-preparation", perfNow() - formDataStartedAt, {
          fileBytes: file.size,
        }, perfId);

        const response = await uploadExcel(formData, perfId);
        
        logFrontendPerf("import-roundtrip-complete", perfNow() - importStartedAt, {
          statusSuccess: Boolean(response?.success),
          enrichedBoxes: Array.isArray(response?.enriched) ? response.enriched.length : 0,
          rows: Number(response?.totalLignes || 0),
        }, perfId);
        
        // ✅ Vérifier si la réponse contient des données
        if (response && response.success) {
          console.log("✅ Upload réussi, données reçues");
          
          if (response.enriched && response.enriched.length > 0) {
            console.log(`📦 ${response.enriched.length} boîtes enrichies reçues`);
            
            const metaFields = response.metaFields || [];
            const metaFieldNames = metaFields.map((mf: { name: string }) => mf.name);

            const allFields: string[] = response.fields || ["numero_boite", ...metaFieldNames];
            setFields(allFields);
            setBoxField(response.boxField || 'numero_boite');
            setVisibleFields(allFields);
            setDetectedFields(allFields);

            if (response.availableYears) {
              setAvailableYearsFromFile(response.availableYears);
              setSelectedYears(response.availableYears);
            }
            setSheetNames(response.sheets || []);

            const responsePreparationStartedAt = perfNow();
            const enrichedBoxes: BoxGroup[] = response.enriched.map((item: StoredLabel) => ({
              boxNumber: item.numero_boite, records: [labelToRecord(item)], year: item.annee,
            }));

            // ✅ AFFICHER LES ÉTIQUETTES
            setBoxes(enrichedBoxes);
            setUploadSuccess(true);
            
            const allRecords: LabelRecord[] = enrichedBoxes.flatMap(box => box.records);
            setRawRecords(allRecords);
            logFrontendPerf("import-response-preparation", perfNow() - responsePreparationStartedAt, {
              boxes: enrichedBoxes.length,
              labels: allRecords.length,
              fields: allFields.length,
            }, perfId);

            setEnrichedInfo({
              original: response.totalLignes || 0,
              saved: response.savedCount || 0,
            });

            setImportStats({
              saved: response.savedCount || 0,
              doublons: 0,
              agences: response.agenceTrouvees?.length || 0,
              nouvellesAgences: 0,
              types: response.typesTrouves?.length || 0,
              nouveauxTypes: response.metaFieldsCrees || 0,
              relations: response.totalBoites || 0,
              isReimport: false,
              message: response.message || "Importation réussie",
            });
            
            setError(""); // ✅ Effacer l'erreur
            console.log("✅ Étiquettes affichées avec succès !");
            
          } else {
            throw new Error("Le serveur n’a confirmé aucune étiquette enregistrée. Vérifiez l’import.");
          }
        } else {
          console.warn("⚠️ Format de réponse inattendu", { hasResponse: Boolean(response) });
          setError("La réponse du serveur n'est pas au format attendu");
        }
        
      } catch (err: any) {
        console.warn("⚠️ Validation/Stockage échoué", { statusCode: err.response?.status || 0 });
        
        let errorMessage = "Erreur lors de la validation";
        if (err.response?.data?.error) {
          errorMessage = err.response.data.error;
        } else if (err.message) {
          errorMessage = err.message;
        }
        
        const rowErrors = Array.isArray(err.response?.data?.validationErrors)
          ? err.response.data.validationErrors
          : [];
        displayError(errorMessage, rowErrors);
        
      } finally {
        setUploading(false);
      }
    } catch (err: any) {
      console.error("❌ Erreur de lecture du fichier", { errorName: err?.name || "Error" });
      setError(err.message || "Erreur lors de la lecture du fichier");
      setBoxes([]);
      setRawRecords([]);
    } finally {
      setLoading(false);
    }
  };

  const handleLabelSaved = useCallback((label: StoredLabel) => {
    const updated = labelToRecord(label);
    setRawRecords(previous => previous.map(record => String(record.__labelId) === String(label.id) ? updated : record));
    setBoxes(previous => previous.map(box => box.records.some(record => String(record.__labelId) === String(label.id))
      ? { ...box, boxNumber: label.numero_boite, year: label.annee, records: [updated] } : box));
    setAvailableYearsFromFile([]);
    setSelectedYears([]);
  }, []);

  const requestPrint = useCallback(() => previewRef.current?.printAll(), []);
  const executePrint = useCallback(() => printWithPerformance("home-preview"), []);

  const reset = () => {
    modeleEtiquette.nouvelleGeneration(); // repartir des paramètres par défaut
    setBoxes([]);
    setRawRecords([]);
    setFields([]);
    setVisibleFields([]);
    setFilters({});
    setFilename("");
    setError("");
    setValidationErrors([]);
    setValidationErrorPage(0);
    setEnrichedInfo(null);
    setSelectedYears([]);
    setAvailableYearsFromFile([]);
    setSheetNames([]);
    setImportStats(null);
    setDetectedFields([]);
    setUploadSuccess(false);
  };

  const toggleYear = (year: string) => {
    setSelectedYears(prev => {
      if (prev.includes(year)) {
        return prev.filter(y => y !== year);
      } else {
        return [...prev, year].sort();
      }
    });
  };

  const statisticsRecords = useMemo(() => filteredBoxes.flatMap(box => box.records), [filteredBoxes]);
  const hasData = boxes.length > 0 && uploadSuccess;
  const isProgress = uploading && error.startsWith("⏳");
  const totalBoxes = filteredBoxes.length;
  const validationErrorPages = Math.ceil(validationErrors.length / ERROR_PAGE_SIZE);
  const visibleValidationErrors = validationErrors.slice(
    validationErrorPage * ERROR_PAGE_SIZE,
    (validationErrorPage + 1) * ERROR_PAGE_SIZE,
  );


  return (
    <div className="flex flex-1 min-h-[calc(100vh-120px)]">
      {!hasData ? (
        <main className="home-b -mx-4 -my-6 min-h-[calc(100vh-4rem)] flex-1 bg-background px-4 py-8 text-primary sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-7">
            {/* ─── Fil d'Ariane, titre et parcours en 3 étapes ─── */}
            <div className="flex flex-col gap-4">
              <nav aria-label="Fil d'Ariane" className="flex flex-wrap items-center gap-2 text-sm text-secondary">
                <span>Accueil</span>
                <IconChevron />
                <span>Étiquettes</span>
                <IconChevron />
                <span aria-current="page" className="font-semibold text-primary">Préparer des étiquettes</span>
              </nav>

              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                <div className="max-w-2xl">
                  <h1 className="font-display text-3xl font-bold tracking-tight text-primary">Préparer des étiquettes</h1>
                  <p className="mt-1 text-base text-secondary">
                    Suivez les trois étapes pour générer et imprimer vos étiquettes de boîtes avec QR code. Les dossiers sont regroupés par boîte, puis mis en page pour l’impression.
                  </p>
                </div>

                <ol aria-label="Étapes à suivre" className="flex shrink-0 items-center gap-3 self-start rounded-lg border border-border bg-surface px-5 py-3 shadow-sm lg:self-auto">
                  {PARCOURS.map((etape, i) => (
                    <React.Fragment key={etape}>
                      {i > 0 && <li aria-hidden="true" className="h-px w-6 shrink-0 bg-border-strong/50" />}
                      <li aria-current={i === 0 ? "step" : undefined} className="flex shrink-0 items-center gap-2">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                            i === 0 ? "bg-accent text-white" : "bg-surface-muted text-secondary"
                          }`}
                        >
                          {i + 1}
                        </span>
                        <span className={`whitespace-nowrap text-sm ${i === 0 ? "font-semibold text-primary" : "text-secondary"}`}>
                          {etape}
                        </span>
                      </li>
                    </React.Fragment>
                  ))}
                </ol>
              </div>
            </div>

            {/* ─── Grille principale : 8 colonnes de contenu + 4 colonnes d'aide ─── */}
            <div className="grid grid-cols-1 items-start gap-7 xl:grid-cols-12">
              <div className="flex flex-col gap-6 xl:col-span-8">
                {/* Carte 1 : service, type et fichier */}
                <section aria-labelledby="home-etape-import" className="flex flex-col gap-6 rounded-lg border border-border bg-white p-6 shadow-sm">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-light font-display text-base font-semibold text-accent-hover">1</span>
                    <h2 id="home-etape-import" className="font-display text-xl font-semibold text-primary">
                      Choisir le service et importer le fichier Excel
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label htmlFor="home-service" className="mb-1.5 block text-sm font-semibold text-primary">
                        Service producteur
                      </label>
                      <ServiceSelect
                        id="home-service"
                        agences={agences}
                        value={selectedAgenceId || null}
                        onChange={(id) => setSelectedAgenceId(id ?? 0)}
                        detail={(a) => (a.active ? "" : "inactive")}
                        disabled={loadingAgences}
                        placeholder="Choisir un service"
                      />
                    </div>

                    <div>
                      <label htmlFor="home-type" className="mb-1.5 block text-sm font-semibold text-primary">
                        Type de document
                      </label>
                      <select
                        id="home-type"
                        value={selectedTypeId || ""}
                        onChange={(e) => setSelectedTypeId(Number(e.target.value))}
                        className="ui-field w-full"
                        disabled={!selectedAgenceId || loadingAgences}
                      >
                        <option value="">Choisir un type</option>
                        {types.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.nom} {!t.active && "(inactif)"}
                          </option>
                        ))}
                      </select>
                      {selectedAgenceId && types.length === 0 && !loadingAgences && (
                        <p className="mt-1.5 text-sm text-warning">
                          Aucun type n’est rattaché à ce service. Ajoutez-en un dans l’écran Types.
                        </p>
                      )}
                    </div>
                  </div>

                  <FileUpload onFile={handleFile} loading={loading || uploading} />

                  {/* Envoi en cours */}
                  {isProgress && (
                    <div role="status" className="flex items-center gap-3 rounded-md border border-border bg-surface p-4 text-sm text-primary">
                      <IconSpinner />
                      <p>Envoi, lecture et enregistrement du fichier en cours…</p>
                    </div>
                  )}

                  {/* Erreur */}
                  {error && !isProgress && (
                    <div role="alert" className="rounded-md border border-danger/30 bg-danger/10 p-4">
                      <div className="flex items-start gap-3 text-danger">
                        <IconAlert />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold">Le fichier n’a pas pu être importé</p>
                          <p className="mt-1 whitespace-pre-line text-sm">{error}</p>

                          {validationErrors.length > 0 && (
                            <div className="mt-3 rounded-md border border-danger/20 bg-white p-3">
                              <ul className="space-y-1 font-mono text-xs text-danger">
                                {visibleValidationErrors.map((rowError, index) => (
                                  <li key={`${rowError.sheet}-${rowError.row}-${index}`}>
                                    Feuille « {rowError.sheet} », ligne {rowError.row}
                                  </li>
                                ))}
                              </ul>
                              {validationErrorPages > 1 && (
                                <div className="mt-3 flex items-center justify-between gap-3 border-t border-danger/15 pt-3">
                                  <button
                                    type="button"
                                    onClick={() => setValidationErrorPage((page) => Math.max(0, page - 1))}
                                    disabled={validationErrorPage === 0}
                                    className="min-h-9 rounded border border-danger/40 px-3 text-xs font-semibold text-danger disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    Précédent
                                  </button>
                                  <span className="font-mono text-xs text-danger">
                                    Page {validationErrorPage + 1} sur {validationErrorPages} — {validationErrors.length} lignes
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setValidationErrorPage((page) => Math.min(validationErrorPages - 1, page + 1))}
                                    disabled={validationErrorPage >= validationErrorPages - 1}
                                    className="min-h-9 rounded border border-danger/40 px-3 text-xs font-semibold text-danger disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    Suivant
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          {(error.includes("type") || error.includes("Pièce")) && (
                            <div className="mt-3 rounded-md border border-danger/20 bg-white p-3 text-xs text-primary">
                              <p>
                                <strong>Astuce :</strong> vérifiez que le type de document dans votre fichier Excel correspond à celui sélectionné dans le menu déroulant.
                              </p>
                              <p className="mt-1 text-secondary">
                                Exemple : « Pièce de caisse » → sélectionnez « Pièces de caisse ».
                              </p>
                            </div>
                          )}
                          {error.includes("agence") && (
                            <div className="mt-3 rounded-md border border-danger/20 bg-white p-3 text-xs text-primary">
                              <strong>Astuce :</strong> vérifiez que le nom de l’agence dans votre fichier Excel correspond à celui sélectionné dans le menu déroulant.
                            </div>
                          )}
                          {error.includes("créer") && (
                            <div className="mt-3 rounded-md border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
                              Le type que vous utilisez n’existe pas encore dans la base de données. Veuillez le créer d’abord dans la section « Types de documents ».
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Import réussi (affiché brièvement avant le passage à l'aperçu) */}
                  {importStats && uploadSuccess && (
                    <div
                      role="status"
                      className={`rounded-md border p-4 ${
                        importStats.isReimport
                          ? "border-warning/30 bg-warning/10 text-warning"
                          : "border-success/30 bg-success/10 text-success"
                      }`}
                    >
                      <p className="flex items-center gap-2 text-sm font-semibold">
                        <IconCheck />
                        <span>
                          {importStats.message || `Stockage terminé : ${importStats.saved} boîte(s) sauvegardée(s)`}
                          {importStats.doublons > 0 && (
                            <span className="ml-2 font-normal">— {importStats.doublons} doublon(s) ignoré(s)</span>
                          )}
                        </span>
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs text-primary">
                        <span className="rounded-full bg-white px-3 py-1">{importStats.agences} agence(s) trouvée(s)</span>
                        {importStats.nouvellesAgences > 0 && (
                          <span className="rounded-full bg-white px-3 py-1 text-accent">+{importStats.nouvellesAgences} nouvelle(s)</span>
                        )}
                        <span className="rounded-full bg-white px-3 py-1">{importStats.types} type(s) trouvé(s)</span>
                        {importStats.nouveauxTypes > 0 && (
                          <span className="rounded-full bg-white px-3 py-1 text-accent">+{importStats.nouveauxTypes} nouveau(x)</span>
                        )}
                        <span className="rounded-full bg-white px-3 py-1">{importStats.relations} relation(s) créée(s)</span>
                      </div>
                      {detectedFields.length > 0 && (
                        <p className="mt-2 text-xs text-secondary">Champs détectés : {detectedFields.join(", ")}</p>
                      )}
                      {sheetNames.length > 0 && (
                        <p className="mt-1 text-xs text-secondary">Feuilles : {sheetNames.join(", ")}</p>
                      )}
                    </div>
                  )}
                </section>

                {/* Carte 2 : structure attendue du fichier */}
                <section aria-labelledby="home-structure" className="flex flex-col gap-4 rounded-lg border border-border bg-white p-6 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="max-w-2xl">
                      <h2 id="home-structure" className="font-display text-xl font-semibold text-primary">
                        Structure attendue du fichier
                      </h2>
                      <p className="mt-1 text-sm text-secondary">
                        Une feuille par année est possible (par exemple 2021, 2022, 2023). La première ligne contient les en-têtes ci-dessous.
                      </p>
                    </div>
                    <span className="rounded-full bg-surface-muted px-3 py-1 text-sm font-medium text-secondary">.xlsx ou .xls</span>
                  </div>
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full min-w-[40rem] border-collapse text-left">
                      <thead className="border-b border-border bg-surface">
                        <tr>
                          {COLONNES_ATTENDUES.map((h) => (
                            <th key={h} scope="col" className="whitespace-nowrap px-4 py-3 text-sm font-semibold text-primary">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-white">
                        {EXEMPLE_LIGNES.map((row, r) => (
                          <tr key={r} className="even:bg-surface/50">
                            {row.map((c, i) => (
                              <td key={i} className="whitespace-nowrap px-4 py-3.5 font-mono text-sm text-primary">{c}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>

              {/* ─── Aide et modèle d'étiquette ─── */}
              <aside aria-label="Aide et modèle d’étiquette" className="flex flex-col gap-5 rounded-lg border border-border bg-white p-6 shadow-sm xl:col-span-4">
                <div className="flex items-center justify-between border-b border-border pb-4">
                  <h2 className="font-display text-xl font-semibold text-primary">Comment ça se passe</h2>
                  <IconInfo className="text-secondary" />
                </div>

                <ol className="flex flex-col gap-4">
                  {ETAPES_AIDE.map(([titre, texte], i) => (
                    <li key={titre} className="flex gap-3">
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${i === 0 ? "bg-accent text-white" : "bg-surface-muted text-secondary"}`}>
                        {i + 1}
                      </span>
                      <div>
                        <p className="font-semibold text-primary">{titre}</p>
                        <p className="mt-0.5 text-sm text-secondary">{texte}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                {selectedTypeId && (
                  <div
                    role="status"
                    className={`flex items-start gap-3 rounded-md p-4 text-sm ${
                      modeleEtiquette.existe && modeleEtiquette.locked
                        ? "bg-warning/10 text-warning"
                        : "bg-surface text-primary"
                    }`}
                  >
                    {modeleEtiquette.existe && modeleEtiquette.locked ? <IconLock /> : <IconInfo />}
                    <div className="flex flex-col gap-1">
                      {modeleEtiquette.existe && modeleEtiquette.locked ? (
                        <>
                          <p className="font-semibold">Modèle d’étiquette fixé</p>
                          <p>Le modèle de ce type sera appliqué automatiquement. Seul un administrateur peut le modifier.</p>
                        </>
                      ) : modeleEtiquette.existe ? (
                        <>
                          <p className="font-semibold">Modèle enregistré pour ce type</p>
                          <p>Il sera appliqué à l’import. Vous pourrez l’ajuster ensuite dans les réglages.</p>
                        </>
                      ) : (
                        <>
                          <p className="font-semibold">Aucun modèle enregistré</p>
                          <p>Les réglages par défaut seront utilisés pour ce type de document.</p>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </aside>
            </div>
          </div>
        </main>
      ) : (
        <>
          <SettingsPanel
            locked={modeleEtiquette.locked}
            statisticsRecords={statisticsRecords}
            fields={fields}
            filename={filename}
            total={totalBoxes}
            sourceTotal={boxes.length}
            availableYears={availableYears}
            selectedYears={selectedYears}
            onToggleYear={toggleYear}
            onPrint={requestPrint}
            onReset={reset}
          />
          <PrintPreview
            ref={previewRef}
            onLabelSaved={handleLabelSaved}
            onPrint={executePrint}
            boxes={filteredBoxes}
            fields={fields}
            visibleFields={visibleFields}
            cols={cols}
            size={size}
            boxField={boxField}
            selectedYears={selectedYears}
          />
        </>
      )}
    </div>
  );
};

export default Home;
