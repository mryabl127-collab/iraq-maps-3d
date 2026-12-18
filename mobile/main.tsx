// Entry of the Android shell: the same map screen, bundled with its fonts so it opens without a connection.
import { createRoot } from 'react-dom/client';
import '@fontsource/changa/400.css';
import '@fontsource/changa/500.css';
import '@fontsource/changa/600.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/800.css';
import '../src/styles.css';
import MapsApp from '../src/components/maps/MapsApp';

createRoot(document.getElementById('root')!).render(<MapsApp />);
