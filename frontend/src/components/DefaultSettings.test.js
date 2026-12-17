import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SettingsProvider, useSettings } from '../contexts/SettingsContext';
import { useModeleEtiquette } from './useModeleEtiquette';
import { getModeleDefaut, saveModeleDefaut, getModeleEtiquette } from '../services/typeDocumentService';
global.IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('../services/typeDocumentService', () => ({
  getModeleDefaut: jest.fn(), saveModeleDefaut: jest.fn(), getModeleEtiquette: jest.fn(), saveModeleEtiquette: jest.fn(),
}));
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin' } }) }));

let api;
function Probe({ typeId }) {
  const settings = useSettings();
  const modele = useModeleEtiquette(typeId, true);
  api = { settings, modele };
  return null;
}
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

test('default settings are saved, applied to every new generation, and stay editable', async () => {
  let stored = null;
  getModeleDefaut.mockImplementation(async () => (stored ? { config: stored } : null));
  saveModeleDefaut.mockImplementation(async config => { stored = config; });
  getModeleEtiquette.mockResolvedValue(null);
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<SettingsProvider><Probe typeId={null} /></SettingsProvider>));
  await flush();
  expect(api.settings.boxPrefix).toBe('Boîte N°'); // réglages d'origine

  // L'administrateur règle puis définit comme paramètres par défaut.
  act(() => { api.settings.setBoxPrefix('Carton'); api.settings.setFontSize({ ...api.settings.fontSize, labelSize: 22 }); api.settings.setVisibleFields(['A']); });
  await act(async () => { await api.settings.saveAsDefault(); });
  expect(stored.boxPrefix).toBe('Carton');
  expect(stored.visibleFields).toBeUndefined(); // les champs restent propres au type

  // Modification ponctuelle pour la génération en cours.
  act(() => api.settings.setBoxPrefix('Temporaire'));
  expect(api.settings.boxPrefix).toBe('Temporaire');

  // Nouvelle génération : retour aux paramètres par défaut.
  act(() => api.modele.nouvelleGeneration());
  await flush();
  expect(api.settings.boxPrefix).toBe('Carton');
  expect(api.settings.fontSize.labelSize).toBe(22);

  // Un modèle propre au type s'applique par-dessus les paramètres par défaut.
  getModeleEtiquette.mockResolvedValue({ config: { boxPrefix: 'Classeur' } });
  await act(async () => root.render(<SettingsProvider><Probe typeId={7} /></SettingsProvider>));
  await flush();
  expect(api.settings.boxPrefix).toBe('Classeur');
  expect(api.settings.fontSize.labelSize).toBe(22);
  act(() => root.unmount());
});
