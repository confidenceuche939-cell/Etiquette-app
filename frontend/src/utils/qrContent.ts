// Construction paramétrable du texte contenu dans le QR code d'une boîte.
//
// Exemple de rendu avec le détail activé :
//
//   BOÎTE : 1
//   NOMBRE TOTAL DE DOSSIERS : 4
//
//   • Attestation de ligne de crédit : 3 dossiers
//     - Numéro client : 09767866 | Nature Dossier : hhfg
//     - Numéro client : 09665556 | Nature Dossier : vhjjv
//     - Numéro client : 09665557 | Nature Dossier : hhhh
//
//   • Avance sur marché : 1 dossier
//     - Numéro client : 09665556 | Nature Dossier : hhhg

export const NO_GROUPING = "__aucun__";

export interface QrContentSettings {
  /** Afficher « BOÎTE » et « NOMBRE TOTAL DE DOSSIERS » en tête du QR. */
  contentShowHeader: boolean;
  /** Colonne de regroupement ("" = colonne Nature détectée automatiquement, NO_GROUPING = aucun). */
  contentGroupField: string;
  /** Afficher le récapitulatif « RÉPARTITION PAR … » (nombre de dossiers par groupe). */
  contentShowSummary: boolean;
  /** Lister chaque dossier sous son groupe. */
  contentDetailEnabled: boolean;
  /** Colonnes affichées pour chaque dossier, dans l'ordre. */
  contentDetailFields: string[];
  /** Séparateur entre les colonnes d'un même dossier. */
  contentDetailSeparator: string;
  /** Fusionner les dossiers dont les informations affichées sont identiques (ex. « (x2) »). */
  contentMergeDuplicates: boolean;
}

export const defaultQrContent: QrContentSettings = {
  contentShowHeader: true,
  contentGroupField: "",
  contentShowSummary: true,
  contentDetailEnabled: false,
  contentDetailFields: [],
  contentDetailSeparator: " | ",
  contentMergeDuplicates: false,
};

type Labels = Array<{ name: string; label: string }>;
type Row = Record<string, unknown>;

export const normalizeKey = (value: string) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export function fieldLabel(field: string, labels: Labels): string {
  return labels.find((item) => item.name === field)?.label || field;
}

/** Lit la valeur d'une colonne dans une ligne, en tolérant les écarts d'accents ou d'espaces. */
export function rowValue(row: Row, field: string, labels: Labels = []): string {
  const label = fieldLabel(field, labels);
  let raw = row[field] ?? row[label];
  if (raw === undefined || raw === null) {
    const wanted = [normalizeKey(field), normalizeKey(label)];
    const entry = Object.entries(row).find(([key]) => wanted.includes(normalizeKey(key)));
    raw = entry?.[1];
  }
  return String(raw ?? "").trim();
}

/** Colonne Nature détectée automatiquement (comportement historique). */
export function detectNatureField(rows: Row[], labels: Labels, allFields: string[] = []): string {
  const candidates = [
    ...labels.flatMap((item) => [item.name, item.label]),
    ...allFields,
    ...rows.flatMap((row) => Object.keys(row)),
  ];
  return candidates.find((name) => normalizeKey(name).includes("nature")) || "";
}

const plural = (count: number) => `${count} dossier${count > 1 ? "s" : ""}`;

export interface QrTextResult {
  text: string;
  error?: string;
}

export function buildQrText(
  rows: Row[],
  boxNumber: string,
  settings: QrContentSettings & { hiddenColumns?: string[] },
  labels: Labels = [],
  allFields: string[] = [],
): QrTextResult {
  const options = { ...defaultQrContent, ...settings };
  const hidden = options.hiddenColumns || [];
  const isHidden = (field: string) =>
    hidden.includes(field) || hidden.includes(fieldLabel(field, labels));

  // Colonne de regroupement.
  let groupField = "";
  if (options.contentGroupField !== NO_GROUPING) {
    groupField = options.contentGroupField || detectNatureField(rows, labels, allFields);
    if (!groupField && !options.contentDetailEnabled) {
      return { text: "", error: "La colonne Nature des dossiers est introuvable. Choisissez une colonne de regroupement dans les réglages du QR." };
    }
    if (groupField && isHidden(groupField)) groupField = "";
  }
  const groupTitle = groupField ? fieldLabel(groupField, labels).toUpperCase() : "";

  // Colonnes du détail.
  const detailFields = options.contentDetailEnabled
    ? options.contentDetailFields.filter((field) => field && !isHidden(field) && field !== groupField)
    : [];
  const separator = options.contentDetailSeparator || " | ";

  const detailLine = (row: Row) =>
    detailFields
      .map((field) => {
        const value = rowValue(row, field, labels);
        return value ? `${fieldLabel(field, labels)} : ${value}` : "";
      })
      .filter(Boolean)
      .join(separator) || "(aucune information)";

  // Regroupement des lignes (ordre alphabétique des groupes, ordre Excel des dossiers).
  const groups = new Map<string, Row[]>();
  rows.forEach((row) => {
    const key = groupField ? rowValue(row, groupField, labels) || "Non renseignée" : "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  });
  const sortedGroups = [...groups.entries()].sort(([a], [b]) =>
    a.localeCompare(b, "fr", { numeric: true }),
  );

  const linesFor = (groupRows: Row[]) => {
    const lines = groupRows.map(detailLine);
    if (!options.contentMergeDuplicates) return lines.map((line) => `  - ${line}`);
    const counts = new Map<string, number>();
    lines.forEach((line) => counts.set(line, (counts.get(line) || 0) + 1));
    return [...counts].map(([line, count]) => `  - ${line}${count > 1 ? ` (x${count})` : ""}`);
  };

  const sections: string[] = [];

  if (options.contentShowHeader) {
    sections.push(`BOÎTE : ${boxNumber}\n\nNOMBRE TOTAL DE DOSSIERS : ${rows.length}`);
  }

  if (groupField && options.contentShowSummary) {
    sections.push(
      [
        `RÉPARTITION PAR ${groupTitle}`,
        "",
        ...sortedGroups.map(([group, groupRows]) => `• ${group} : ${plural(groupRows.length)}`),
      ].join("\n"),
    );
  }

  if (detailFields.length) {
    const blocks = groupField
      ? sortedGroups.map(([group, groupRows]) =>
          [`• ${group} : ${plural(groupRows.length)}`, ...linesFor(groupRows)].join("\n"),
        )
      : [linesFor(rows).join("\n")];
    const title = options.contentShowSummary || !groupField
      ? groupField ? `DÉTAIL PAR ${groupTitle}` : "DÉTAIL DES DOSSIERS"
      : "";
    sections.push([title, ...blocks].filter(Boolean).join("\n\n"));
  }

  const text = sections.join("\n\n").trim();
  if (!text) {
    return {
      text: "",
      error: "Le contenu du QR est vide : activez au moins une information dans les réglages du QR.",
    };
  }
  return { text };
}
