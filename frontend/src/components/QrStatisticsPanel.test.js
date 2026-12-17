import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { TextEncoder } from 'util';
import { SettingsProvider } from '../contexts/SettingsContext';
import QrStatisticsPanel from './QrStatisticsPanel';
import LabelCard from './LabelCard';
global.TextEncoder = TextEncoder;
global.IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('qrcode.react', () => ({ QRCodeSVG: props => <svg data-value={props.value} /> }));

test('the QR content follows the settings chosen in the panel', () => {
  const container = document.createElement('div'); document.body.appendChild(container);
  const root = createRoot(container);
  const record = {
    numero_boite: '1', Nature: 'Caution, Avance',
    __sourceRows: JSON.stringify([
      { Nature: 'Attestation de ligne de crédit', 'N° client': '09767866', 'Nature Dossier': 'hhfg' },
      { Nature: 'Avance sur marché', 'N° client': '09665556', 'Nature Dossier': 'hhhg' },
    ]),
  };
  const qr = () => container.querySelector('svg[data-value]').getAttribute('data-value');
  const click = label => act(() => Simulate.click(container.querySelector(`[aria-label="${label}"]`)));
  try {
    act(() => root.render(<SettingsProvider><QrStatisticsPanel records={[record]} /><LabelCard record={record} allFields={['Nature']} visibleFields={['Nature']} boxNumber="1" size="md" /></SettingsProvider>));
    expect(qr()).toContain('RÉPARTITION PAR NATURE');
    expect(qr()).not.toContain('09767866');

    click('Lister le détail des dossiers dans le QR'); // N° client pré-sélectionné
    expect(qr()).toContain('• Attestation de ligne de crédit : 1 dossier\n  - N° client : 09767866');

    act(() => Simulate.change(container.querySelector('input[value="Nature Dossier"]'), { target: { checked: true } }));
    click('Afficher le récapitulatif de la répartition dans le QR');
    expect(qr()).toContain('  - N° client : 09665556 | Nature Dossier : hhhg');
    expect(qr()).not.toContain('RÉPARTITION');
    expect(container.querySelector('[data-testid="qr-content-preview"]').textContent).toBe(qr());

    click('Lister le détail des dossiers dans le QR');
    expect(qr()).not.toContain('09767866');
  } finally { act(() => root.unmount()); container.remove(); }
});
