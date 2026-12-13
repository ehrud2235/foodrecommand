import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { loadFonts } from './fonts.js';
import './styles.css';

loadFonts().finally(() => {
  createRoot(document.getElementById('root')).render(<App />);
});
