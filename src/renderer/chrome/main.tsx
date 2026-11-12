import { createRoot } from 'react-dom/client';
import '../styles/base.css';
import './chrome.css';
import { Chrome } from './Chrome';

createRoot(document.getElementById('root')!).render(<Chrome />);
