import { defineConfig } from 'vite';

// The built dist/ must run from any path, including double-clicking dist/index.html (file://) on an
// offline stall laptop. Browsers refuse <script type="module"> and crossorigin stylesheets from file://,
// so the production bundle is one classic (IIFE) script loaded with `defer`, and fonts are inlined.
function classicScriptHtml() {
  return {
    name: 'classic-script-html',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html) {
      return html
        .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/g, '<script defer src="$1"></script>')
        .replace(/<link rel="stylesheet" crossorigin href=/g, '<link rel="stylesheet" href=')
        .replace(/<link rel="modulepreload"[^>]*>\n?/g, '');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [classicScriptHtml()],
  build: {
    chunkSizeWarningLimit: 1500,
    modulePreload: false,
    // inline woff2 (fonts from file:// are blocked as cross-origin); woff fallbacks stay as files
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? true : undefined),
    rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } },
  },
});
