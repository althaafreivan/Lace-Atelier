import { enablePatches } from 'immer';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './ui/tokens.css';
import { AppShell } from './ui/AppShell';
import { ErrorBoundary } from './ui/chrome/ErrorBoundary';

enablePatches();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary variant="root" title="Lace Atelier">
      <AppShell />
    </ErrorBoundary>
  </StrictMode>,
);
