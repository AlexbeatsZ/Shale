import { createRoot } from 'react-dom/client';
import { UserscriptSettings } from '../../web/src/components/UserscriptSettings';

// Render the production settings and preload bridge in a hidden, isolated window.
createRoot(document.getElementById('root')!).render(<UserscriptSettings />);
