import { state } from './state.js';
import { loadStrings, resolveLang } from './i18n.js';
import { $ } from './dom.js';
import { t, OPUS } from './audio.js';
import { asset, original, preload, lessonFiles } from './preload.js';
import { showStartScreen } from './startScreen.js';
import { openLangModal } from './langModal.js';
import { setLang, wireChrome, startFlow } from './router.js';
import * as sc from './scene.js';
import * as X from './extras.js';
import { XAPI } from './xapi.js';
import './fit.js';                                                         // long words shrink to fit their box instead of breaking / overflowing

// a local (blob:) picture that fails falls back to its real file once
addEventListener('error', e => { const el = e.target; if (el && el.tagName === 'IMG' && el.src.startsWith('blob:') && !el.dataset.fb) { el.dataset.fb = 1; el.src = original(el.src); } }, true);

const hasWebGL = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } };

(async () => {
  try {
    state.S = await loadStrings();                                         // all on-screen text: assets/text/strings.json
    // ?lang= / ?lan= / ?lng= picks the launch language (en, hi, gu, mr, te, tl, od; ta / or also accepted)
    const q = new URLSearchParams(location.search);
    const demo = q.get('mode') === 'demo';                                // stall demo opens in Gujarati unless a language is given
    state.lang = resolveLang(q.get('lang') || q.get('lan') || q.get('lng') || (demo ? 'gu' : 'en'), state.S);   // e.g. ?lan=gu
    document.documentElement.dataset.mode = demo ? 'demo' : 'learn';
    state.dev = q.get('dev') === '1';                                    // ?dev=1: Skip button + Next never locked (testing)
    if (!hasWebGL()) { clearTimeout(window.bootTimer); window.bootFail(t('errWebGL')); return; }
    const [A, sizes] = await Promise.all([fetch('assets/audio/manifest.json', { cache: 'no-cache' }).then(r => r.json()), fetch('assets/asset-sizes.json', { cache: 'no-cache' }).then(r => r.json()).catch(() => ({}))]);
    state.A = A; state.sizes = sizes;
    wireChrome(); setLang(state.lang);
    $('#langb').onclick = openLangModal;
    // everything the lesson needs comes down behind the bar (models, pictures, fonts, this language's voice) - the bar is the
    // only progress shown; "Let's start" appears only at 100 %
    const bar = $('#loadBar');
    await preload(lessonFiles(sizes, A, state.lang, OPUS, state.S), sizes, f => { window.bootPoke && window.bootPoke(); bar.style.width = (4 + f * 96).toFixed(1) + '%'; bar.parentElement.setAttribute('aria-valuenow', Math.round(f * 100)); });
    document.querySelectorAll('img[data-logo]').forEach(i => { i.src = asset(original(i.getAttribute('src'))); });
    await sc.init();                                                       // builds the scene from the local copies
    X.init();                                                              // lesson props (PPE, hazards, LA, bench, terminals) + 3D picking
    clearTimeout(window.bootTimer);
    $('#load').classList.add('h');
    state.ready = true;
    if (state.dev) {
      window.__sc = sc; window.__X = X; import('./lab.js').then(m => { window.__lab = m; }); import('./flow.js').then(m => { window.__flow = m; }); import('./fstate.js').then(m => { window.__F = m.F; });
      // ?dev=1: relative cost of each post tier: window.__bench('high', 20) -> ms per frame (gl.finish after each frame)
      import('./post.js').then(P => { window.__post = P; window.__bench = (tier, n = 20) => { P.setTier(tier, true); const gl = sc.renderer.getContext(); P.renderPost(performance.now(), 0); gl.finish();
        const t0 = performance.now(); for (let i = 0; i < n; i++) { P.renderPost(performance.now() + 1e4 * (i + 1), i); gl.finish(); } return (performance.now() - t0) / n; }; });
    }
    showStartScreen(() => { if (!state.ready) return; state.startDone = true; XAPI.launched(); startFlow(); });   // guard: nothing starts before everything is loaded
  } catch (e) {
    console.error('[boot]', e);
    clearTimeout(window.bootTimer);
    window.bootFail(t('errLoad') + (new URLSearchParams(location.search).get('dev') === '1' ? ' [' + (e && (e.message || e)) + ']' : ''));   // ?dev=1 shows the real reason
  }
})();
