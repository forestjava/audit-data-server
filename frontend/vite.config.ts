import { defineConfig } from 'vite';

// Locally the backend runs on 8090 (npm start in backend). In Docker nginx does this instead (nginx.conf).
const proxy = { '/api': 'http://127.0.0.1:8090' };

export default defineConfig({ server: { proxy }, preview: { proxy } });
