import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyTheme } from '@features/theme/services/theme';
import { App } from './app/App';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Element #root is missing in index.html');

applyTheme();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
