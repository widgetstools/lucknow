import '@widgetstools/datagrid/style.css';
import { useColorScheme } from '@widgetstools/design-system/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { Showcase } from './Showcase';
import './styles.css';

function App() {
  const { scheme, resolved, setScheme } = useColorScheme();
  return <Showcase scheme={scheme} resolved={resolved} setScheme={setScheme} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
