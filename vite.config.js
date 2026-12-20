import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// A new id for every build. The app compares it with version.json to spot that a newer version
// was deployed (Home Screen apps can stay open for days) and offers a refresh.
const build = Date.now().toString(36);
// On GitHub Pages the site is served from /<repo>/, set by the deploy workflow.
export default defineConfig({
    base: process.env.BASE_PATH ?? '/',
    define: { __BUILD_ID__: JSON.stringify(build) },
    plugins: [
        react(),
        {
            name: 'version-file',
            apply: 'build',
            generateBundle() {
                this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) });
            },
        },
    ],
});
