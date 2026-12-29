import {defineConfig, loadEnv} from 'vite';
import react from '@vitejs/plugin-react'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'

// The service worker of the PWA (src/offline/sw.js) as /sw.js, with the files of this build to store at installation and a version that
// changes with them (so a new build replaces the old store). pdf.js (about 2 MB, only to read a PDF as the plan behind a page) is not stored
// at installation: it is fetched, and then kept, the first time it is used.
const onlyOnUse = (name, file) => name.includes('pdf.worker') || (file.type === 'chunk' && (file.moduleIds || []).some((id) => id.includes('/pdfjs-dist/')))
const serviceWorker = () => ({
    name: 'plugged-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
        const files = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png',
            ...Object.keys(bundle).filter((name) => !name.endsWith('.map') && !onlyOnUse(name, bundle[name])).map((name) => '/' + name)]
        const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12)
        const source = readFileSync(new URL('./src/offline/sw.js', import.meta.url), 'utf8')
            .replace("'__VERSION__'", JSON.stringify(version))
            .replace("['__PRECACHE__']", JSON.stringify(files))
        this.emitFile({type: 'asset', fileName: 'sw.js', source})
    },
})

// The version of Plugged: the `version` of server/package.json (the only place it is written), built into the page as __PLUGGED_VERSION__
// (src/app/version.js).
const pluggedVersion = () => JSON.parse(readFileSync(new URL('../server/package.json', import.meta.url), 'utf8')).version

// A finger does not hover: on a touch screen the browser keeps the :hover of what was tapped last, so a button would stay lit. Every rule with :hover is
// only for a pointer that can hover (its other selectors stay as they are).
const hoverOnlyWithPointer = {
    postcssPlugin: 'hover-only-with-pointer',
    OnceExit(root, {AtRule}) {
        root.walkRules(/:hover/, (rule) => {
            if (rule.parent?.type === 'atrule' && /hover:\s*hover/.test(rule.parent.params)) return
            const [hover, others] = [rule.selectors.filter((one) => one.includes(':hover')), rule.selectors.filter((one) => !one.includes(':hover'))],
                media = new AtRule({name: 'media', params: '(hover: hover)', source: rule.source})
            media.append(rule.clone({selectors: hover}))
            rule.after(media)
            if (others.length) rule.selectors = others
            else rule.remove()
        })
    },
}

// Ports for `npm run dev` (environment variables, or in frontend/.env.local):
//   DEV_PORT     port of the Vite dev server (default 5173)
//   BACKEND_PORT port of the server that /api and the addresses for AI assistants are proxied to (default 8080)
const ports = (mode) => {
    const env = loadEnv(mode, process.cwd(), ['DEV_PORT', 'BACKEND_PORT'])
    return {dev: Number(env.DEV_PORT) || 5173, backend: Number(env.BACKEND_PORT) || 8080}
}

// Two builds (npm run build): the pages into server/web, and with --ssr the drawing of the sheets for the server (sheetDrawing.jsx, one file that
// needs no packages) into server/drawing.
export default defineConfig(({mode, isSsrBuild}) => ({
    plugins: [react(), ...(isSsrBuild ? [] : [serviceWorker()])],
    css: {postcss: {plugins: [hoverOnlyWithPointer]}},
    define: {__PLUGGED_VERSION__: JSON.stringify(pluggedVersion())},
    server: {port: ports(mode).dev, proxy: Object.fromEntries(['/api', '/mcp', '/oauth/token', '/oauth/register', '/.well-known'].map((path) => [path, `http://localhost:${ports(mode).backend}`]))},
    // the libraries that are imported only when they are used (an export, a PDF as plan): prepared when the dev server starts, so the first
    // use does not make it prepare them and reload the page
    optimizeDeps: {include: ['pdfjs-dist', 'jspdf', 'svg2pdf.js', 'fflate', 'qrcode', 'pako']},
    build: {outDir: isSsrBuild ? '../server/drawing' : '../server/web', emptyOutDir: true, copyPublicDir: !isSsrBuild, target: isSsrBuild ? 'node26' : undefined},
    ssr: isSsrBuild ? {noExternal: true} : undefined,
    test: {
        include: ['src/**/*.test.{js,jsx}'], // the Playwright tests in /e2e are run by `npm run e2e`
        environment: 'jsdom', globals: true, testTimeout:20000, setupFiles: './src/test/setup.js', restoreMocks: true,
        coverage: {
            provider: 'v8',
            include: ['src/**'],
            exclude: ['src/test/**', 'src/main.jsx', 'src/offline/sw.js', '**/*.test.*'],
            reporter: ['text', 'html'],
            thresholds: {lines: 95, statements: 95, functions: 95, branches: 90}
        }
    }
}))
