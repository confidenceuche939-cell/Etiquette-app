import { buildQrText, defaultQrContent, NO_GROUPING } from './qrContent';

const rows = [
  { Nature: 'Attestation de ligne de crédit', 'Numéro client': '09767866', 'Nature Dossier': 'hhfg' },
  { Nature: 'Avance sur marché', 'Numéro client': '09665556', 'Nature Dossier': 'hhhg' },
  { Nature: 'Attestation de ligne de crédit', 'Numéro client': '09665556', 'Nature Dossier': 'vhjjv' },
  { Nature: 'Attestation de ligne de crédit', 'Numéro client': '09665557', 'Nature Dossier': 'hhhh' },
];

test('default settings keep the historical summary', () => {
  const { text } = buildQrText(rows, '1', defaultQrContent);
  expect(text).toBe([
    'BOÎTE : 1', '', 'NOMBRE TOTAL DE DOSSIERS : 4', '',
    'RÉPARTITION PAR NATURE', '',
    '• Attestation de ligne de crédit : 3 dossiers',
    '• Avance sur marché : 1 dossier',
  ].join('\n'));
});

test('lists each dossier with the chosen columns under its nature', () => {
  const { text } = buildQrText(rows, '1', {
    ...defaultQrContent,
    contentShowSummary: false,
    contentDetailEnabled: true,
    contentDetailFields: ['Numéro client', 'Nature Dossier'],
  });
  expect(text).toContain([
    '• Attestation de ligne de crédit : 3 dossiers',
    '  - Numéro client : 09767866 | Nature Dossier : hhfg',
    '  - Numéro client : 09665556 | Nature Dossier : vhjjv',
    '  - Numéro client : 09665557 | Nature Dossier : hhhh',
    '',
    '• Avance sur marché : 1 dossier',
    '  - Numéro client : 09665556 | Nature Dossier : hhhg',
  ].join('\n'));
  expect(text).not.toContain('RÉPARTITION');
});

test('order, hidden columns, merging and no grouping are honoured', () => {
  const base = { ...defaultQrContent, contentDetailEnabled: true, contentShowHeader: false, contentShowSummary: false };
  expect(buildQrText(rows, '1', { ...base, contentDetailFields: ['Nature Dossier', 'Numéro client'] }).text)
    .toContain('  - Nature Dossier : hhfg | Numéro client : 09767866');
  expect(buildQrText(rows, '1', { ...base, contentDetailFields: ['Numéro client', 'Nature Dossier'], hiddenColumns: ['Nature Dossier'] }).text)
    .not.toContain('hhfg');
  const merged = buildQrText(rows, '1', { ...base, contentGroupField: NO_GROUPING, contentDetailFields: ['Numéro client'], contentMergeDuplicates: true }).text;
  expect(merged).toContain('DÉTAIL DES DOSSIERS');
  expect(merged).toContain('  - Numéro client : 09665556 (x2)');
  const byClient = buildQrText(rows, '1', { ...base, contentGroupField: 'Numéro client', contentDetailFields: ['Nature'] }).text;
  expect(byClient).toContain('• 09665556 : 2 dossiers\n  - Nature : Avance sur marché\n  - Nature : Attestation de ligne de crédit');
});
