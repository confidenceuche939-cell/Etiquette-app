import { QrStatisticsSettings, defaultQrStatistics } from '../utils/qrStatistics';
import React, { createContext, useCallback, useContext, useRef, useState, ReactNode } from "react";
import { getModeleDefaut, saveModeleDefaut } from "../services/typeDocumentService";
import {
  ColumnCount,
  LabelSize,
  FontSize,
  FontStyle,
  FieldFilters,
  LabelsPerPage,
  FontFamily,
} from "../types";

interface SettingsContextValue {
  qrStatistics: QrStatisticsSettings;
  setQrStatistics: React.Dispatch<React.SetStateAction<QrStatisticsSettings>>;
  fieldRange: { enabled: boolean; from: string; to: string };
  setFieldRange: (value: { enabled: boolean; from: string; to: string }) => void;
  showQr: boolean;
  setShowQr: (value: boolean) => void;
  valueSpacing: number;
  setValueSpacing: (value: number) => void;
  qrSpacing: number;
  setQrSpacing: (value: number) => void;
  boxPrefix: string;
  setBoxPrefix: (value: string) => void;
  /** Affichage des listes de noms (ex. Nom Client) : à la suite ou un par ligne. */
  clientListLayout: 'inline' | 'lines';
  setClientListLayout: (value: 'inline' | 'lines') => void;
  // États
  cols: ColumnCount;
  size: LabelSize;
  fontSize: FontSize;
  fontStyle: FontStyle;
  fontFamily: FontFamily;
  visibleFields: string[];
  filters: FieldFilters;
  labelsPerPage: LabelsPerPage;
  labelLayout: 'auto' | 'row';
  setLabelLayout: (layout: 'auto' | 'row') => void;
  orientation: 'landscape' | 'portrait';
  setOrientation: (o: 'landscape' | 'portrait') => void;

  // Actions
  setCols: (cols: ColumnCount) => void;
  setSize: (size: LabelSize) => void;
  setFontSize: (fontSize: FontSize) => void;
  setFontStyle: (fontStyle: FontStyle) => void;
  setFontFamily: (fontFamily: FontFamily) => void;
  setVisibleFields: (fields: string[]) => void;
  setFilters: (filters: FieldFilters) => void;
  setLabelsPerPage: (count: LabelsPerPage) => void;
  updateFilter: (
    field: string,
    key: "value" | "from" | "to",
    value: string,
  ) => void;
  clearFilters: () => void;
  toggleField: (key: string) => void;
  reorderFields: (startIndex: number, endIndex: number) => void;
  // Modèle d'étiquette figé par type de document
  getModele: () => Record<string, any>;
  applyModele: (modele: Record<string, any>) => void;
  // Paramètres par défaut (enregistrés sur le serveur, communs à tous les types)
  defaultModele: Record<string, any> | null;
  /** Recharge les paramètres par défaut depuis le serveur et les renvoie. */
  loadDefaults: () => Promise<Record<string, any> | null>;
  /** Remet les réglages d'usine puis applique les paramètres par défaut. */
  applyDefaults: (defaults?: Record<string, any> | null) => void;
  /** Enregistre les réglages actuels comme paramètres par défaut. */
  saveAsDefault: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | undefined>(
  undefined,
);

const DEFAULT_FONT_SIZE: FontSize = {
  labelSize: 14,
  valueSize: 18,
  qrSize: 220,
  agenceSize: 32,
};

const DEFAULT_FONT_STYLE: FontStyle = {
  labelWeight: "semibold",
  valueWeight: "bold",
  labelItalic: false,
  valueItalic: false,
};

export const SettingsProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [qrStatistics, setQrStatistics] = useState(defaultQrStatistics);
  const [cols, setCols] = useState<ColumnCount>(2);
  const [size, setSize] = useState<LabelSize>("md");
  const [fontSize, setFontSize] = useState<FontSize>(DEFAULT_FONT_SIZE);
  const [fontStyle, setFontStyle] = useState<FontStyle>(DEFAULT_FONT_STYLE);
  const [fontFamily, setFontFamily] = useState<FontFamily>("Arial");
  const [visibleFields, setVisibleFields] = useState<string[]>([]);
  const [filters, setFilters] = useState<FieldFilters>({});
  const [labelsPerPage, setLabelsPerPage] = useState<LabelsPerPage>(2);
  const [labelLayout, setLabelLayout] = useState<'auto' | 'row'>('auto');
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [showQr, setShowQr] = useState(true);
  const [valueSpacing, setValueSpacing] = useState(0);
  const [qrSpacing, setQrSpacing] = useState(12);
  const [boxPrefix, setBoxPrefix] = useState('Boîte N°');
  const [clientListLayout, setClientListLayout] = useState<'inline' | 'lines'>('inline');
  const [fieldRange, setFieldRange] = useState({ enabled: false, from: '', to: '' });

  const updateFilter = (
    field: string,
    key: "value" | "from" | "to",
    value: string,
  ) => {
    setFilters((prev) => ({
      ...prev,
      [field]: {
        ...prev[field],
        [key]: value,
      },
    }));
  };

  const clearFilters = () => setFilters({});

  const toggleField = (key: string) => {
    setVisibleFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const reorderFields = (startIndex: number, endIndex: number) => {
    setVisibleFields((prev) => {
      const newOrder = [...prev];
      const [removed] = newOrder.splice(startIndex, 1);
      newOrder.splice(endIndex, 0, removed);
      return newOrder;
    });
  };

  const getModele = () => ({
    cols, size, fontSize, fontStyle, fontFamily, visibleFields, labelsPerPage, labelLayout, orientation,
    showQr, valueSpacing, qrSpacing, boxPrefix, qrStatistics, clientListLayout,
  });

  const applyModele = (m: Record<string, any>) => {
    if (!m || typeof m !== 'object') return;
    if (m.cols !== undefined) setCols(m.cols);
    if (m.size !== undefined) setSize(m.size);
    if (m.fontStyle) setFontStyle(m.fontStyle);
    if (m.fontFamily) setFontFamily(m.fontFamily);
    if (Array.isArray(m.visibleFields)) setVisibleFields(m.visibleFields);
    if (m.labelsPerPage !== undefined) setLabelsPerPage(m.labelsPerPage);
    if (m.labelLayout) setLabelLayout(m.labelLayout);
    if (m.orientation === 'portrait' || m.orientation === 'landscape') setOrientation(m.orientation);
    if (m.showQr !== undefined) setShowQr(m.showQr);
    if (m.valueSpacing !== undefined) setValueSpacing(m.valueSpacing);
    if (m.qrSpacing !== undefined) setQrSpacing(m.qrSpacing);
    if (m.boxPrefix !== undefined) setBoxPrefix(m.boxPrefix);
    if (m.clientListLayout === 'inline' || m.clientListLayout === 'lines') setClientListLayout(m.clientListLayout);
    // Les anciens modèles n'ont pas forcément la taille des libellés.
    if (m.fontSize) setFontSize({ ...DEFAULT_FONT_SIZE, ...m.fontSize });
    // Les anciens modèles n'ont pas les nouveaux réglages du QR : compléter avec les valeurs par défaut.
    if (m.qrStatistics) setQrStatistics({ ...defaultQrStatistics, ...m.qrStatistics });
  };

  // ─── Paramètres par défaut ───────────────────────────────
  // Les champs visibles dépendent du type de document : ils ne font pas
  // partie des paramètres par défaut (le modèle du type s'en charge).
  const withoutFields = (config: Record<string, any>) => {
    const { visibleFields: _ignored, ...rest } = config || {};
    return rest;
  };
  const FACTORY = useRef({
    cols: 2, size: "md", fontSize: DEFAULT_FONT_SIZE, fontStyle: DEFAULT_FONT_STYLE, fontFamily: "Arial",
    labelsPerPage: 2, labelLayout: "auto", orientation: "landscape", showQr: true, valueSpacing: 0,
    qrSpacing: 12, boxPrefix: "Boîte N°", qrStatistics: defaultQrStatistics, clientListLayout: "inline",
  }).current;
  const [defaultModele, setDefaultModele] = useState<Record<string, any> | null>(null);

  const loadDefaults = useCallback(async () => {
    try {
      const data = await getModeleDefaut();
      const config = data?.config ? withoutFields(data.config) : null;
      setDefaultModele(config);
      return config;
    } catch {
      return null; // serveur injoignable ou non connecté : réglages d'usine
    }
  }, []);

  const applyDefaults = (defaults: Record<string, any> | null = defaultModele) => {
    applyModele({ ...FACTORY, ...(defaults || {}) });
  };

  const saveAsDefault = async () => {
    const config = withoutFields(getModele());
    await saveModeleDefaut(config);
    setDefaultModele(config);
  };

  return (
    <SettingsContext.Provider
      value={{
        qrStatistics, setQrStatistics,
        fieldRange, setFieldRange,
        showQr, setShowQr,
        valueSpacing, setValueSpacing,
        qrSpacing, setQrSpacing,
        boxPrefix, setBoxPrefix,
        clientListLayout, setClientListLayout,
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
        setVisibleFields,
        setFilters,
        setLabelsPerPage,
        updateFilter,
        clearFilters,
        toggleField,
        reorderFields,
        getModele,
        applyModele,
        defaultModele,
        loadDefaults,
        applyDefaults,
        saveAsDefault,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }
  return context;
};
