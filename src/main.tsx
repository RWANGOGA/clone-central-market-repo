import '@fontsource-variable/inter';
import '@fontsource-variable/newsreader';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import { installActivityTracking } from './app/lib/activity';
import { tabSessionReady } from './app/lib/tabSession';
import './styles/index.css';

// Before anything asks who is signed in: report idleness to the API, and end
// any session left behind by tabs that were all closed.
installActivityTracking();
void tabSessionReady();

createRoot(document.getElementById('root')!).render(<App />);
