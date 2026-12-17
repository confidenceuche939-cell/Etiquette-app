import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TextEncoder } from 'util';
import LabelCard from './LabelCard';
global.TextEncoder = TextEncoder;
global.IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('qrcode.react', () => ({ QRCodeSVG: () => <svg /> }));
let mockLayout = 'inline';
jest.mock('../contexts/SettingsContext', () => ({ useSettings: () => ({
  fontSize: { labelSize: 22, valueSize: 18, agenceSize: 20, qrSize: 200 },
  fontStyle: { labelWeight: 'semibold', valueWeight: 'bold', labelItalic: false },
  fontFamily: 'sans-serif', showQr: false, valueSpacing: 0, boxPrefix: 'Boîte N°',
  fieldRange: { enabled: false, from: '', to: '' }, clientListLayout: mockLayout,
}) }));

test('labels use the chosen size and client names are shown as separate items', () => {
  const container = document.createElement('div'); document.body.appendChild(container);
  const root = createRoot(container);
  const record = { numero_boite: '1', 'Type de document': 'Dossier de crédit',
    'Nom Client': 'Cabinet Ophtalmologie vision santé, E/se BAH Lalia, GOTECH Mali SARL' };
  const fields = ['numero_boite', 'Type de document', 'Nom Client'];
  try {
    act(() => root.render(<LabelCard record={record} allFields={fields} visibleFields={fields} boxNumber="1" size="md" boxField="numero_boite" />));
    const labels = Array.from(container.querySelectorAll('.label-field-name'));
    expect(labels.map(label => label.textContent)).toEqual(['Type de document', 'Nom Client']);
    labels.forEach(label => { expect(label.style.fontSize).toBe('22px'); expect(label.style.fontWeight).toBe('600'); });
    const list = container.querySelector('.label-name-list');
    expect(list.style.flexDirection).toBe('row');
    expect(list.textContent).toContain('E/se BAH Lalia');
    expect(list.children).toHaveLength(3);
    mockLayout = 'lines';
    act(() => root.render(<LabelCard record={{ ...record }} allFields={fields} visibleFields={fields} boxNumber="1" size="md" boxField="numero_boite" />));
    expect(container.querySelector('.label-name-list').style.flexDirection).toBe('column');
  } finally { act(() => root.unmount()); container.remove(); }
});
