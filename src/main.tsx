import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GencowProvider } from '@gencow/react';
import { apiClient } from './lib/apiClient';
import App from './App';
import './styles.css';
import './clay.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GencowProvider apiClient={apiClient}>
      <App />
    </GencowProvider>
  </StrictMode>,
);
