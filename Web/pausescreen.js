/* Jellyfin Pause Screen: web client part. */
(function () {
    'use strict';
    if (window.__pauseScreenLoaded) return;
    window.__pauseScreenLoaded = true;

    const POSITIONS = ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-center', 'middle-right',
        'bottom-left', 'bottom-center', 'bottom-right'];
    const EFFECTS = [['fade', 'Fade out'], ['slide-left', 'Slide left'], ['slide-right', 'Slide right'],
        ['slide-up', 'Slide up'], ['slide-down', 'Slide down'], ['zoom', 'Zoom out'], ['none', 'Disappear instantly']];
    const serverDefaults = Object.assign({
        Enabled: true, DelaySeconds: 4, Position: 'middle-left', Effect: 'fade', EffectMilliseconds: 400,
        DimPercent: 65, HideControls: true, ReturnAfterInput: true
    }, window.__pauseScreenDefaults);

    let video = null;       // the paused video, or null
    let timer = null;
    let watcher = null;
    let previewTimer = null;
    let token = 0;          // bumps on every cancel so late server replies are ignored
    let overlay = null;
    let panel = null;
    let lastPointer = null;
    let cache = null;       // { id, promise }

    /* ---------- settings ---------- */
    function storageKey() {
        const api = window.ApiClient;
        return 'pauseScreen:' + ((api && api.getCurrentUserId()) || 'anonymous');
    }
    function userChoices() {
        try { return JSON.parse(localStorage.getItem(storageKey())) || {}; } catch (e) { return {}; }
    }
    function settings() {
        const s = Object.assign({}, serverDefaults, userChoices());
        const num = (v, min, max, d) => Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : d;
        s.DelaySeconds = num(s.DelaySeconds, 0.5, 600, 4);
        s.EffectMilliseconds = num(s.EffectMilliseconds, 0, 3000, 400);
        s.DimPercent = num(s.DimPercent, 0, 95, 65);
        if (!POSITIONS.includes(s.Position)) s.Position = 'middle-left';
        if (!EFFECTS.some(e => e[0] === s.Effect)) s.Effect = 'fade';
        return s;
    }
    function saveChoice(name, value) {
        const choices = userChoices();
        choices[name] = value;
        try { localStorage.setItem(storageKey(), JSON.stringify(choices)); } catch (e) { /* private mode */ }
    }

    /* ---------- item details ---------- */
    async function fetchDetails() {
        const api = window.ApiClient;
        const sessions = await api.getJSON(api.getUrl('Sessions', { deviceId: api.deviceId() }));
        const playing = sessions.map(s => s.NowPlayingItem).find(Boolean);
        if (!playing) return null;
        if (cache && cache.id === playing.Id) return cache.promise;
        const promise = (async () => {
            const userId = api.getCurrentUserId();
            const item = await api.getItem(userId, playing.Id);
            const series = item.SeriesId ? await api.getItem(userId, item.SeriesId).catch(() => null) : null;
            return { item, series };
        })();
        cache = { id: playing.Id, promise };
        promise.catch(() => { cache = null; });
        return promise;
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function buildCard({ item, series }) {
        const api = window.ApiClient;
        const card = el('div', 'jps-card');
        const episode = item.Type === 'Episode';
        const name = (episode && item.SeriesName) || item.Name || '';
        const title = el('h1', 'jps-title', name);

        let logoId = null;
        let logoTag = null;
        if (item.ImageTags && item.ImageTags.Logo) {
            logoId = item.Id; logoTag = item.ImageTags.Logo;
        } else if (item.ParentLogoItemId) {
            logoId = item.ParentLogoItemId; logoTag = item.ParentLogoImageTag;
        }
        if (logoId) {
            const logo = el('img', 'jps-logo');
            logo.alt = name;
            logo.onerror = () => logo.replaceWith(title);
            logo.src = api.getUrl('Items/' + logoId + '/Images/Logo', { tag: logoTag, maxWidth: 800 });
            card.appendChild(logo);
        } else {
            card.appendChild(title);
        }

        if (episode) {
            const parts = [];
            if (item.ParentIndexNumber != null) parts.push('Season ' + item.ParentIndexNumber);
            if (item.IndexNumber != null) {
                parts.push('Episode ' + item.IndexNumber + (item.IndexNumberEnd ? '-' + item.IndexNumberEnd : ''));
            }
            parts.push(item.Name);
            card.appendChild(el('div', 'jps-episode', parts.filter(Boolean).join(' \u00b7 ')));
        }

        const meta = el('div', 'jps-meta');
        const year = item.ProductionYear || (series && series.ProductionYear);
        if (year) meta.appendChild(el('span', null, String(year)));
        const minutes = Math.round((item.RunTimeTicks || 0) / 600000000);
        if (minutes) {
            meta.appendChild(el('span', null, minutes >= 60 ? Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm' : minutes + 'm'));
        }
        const stars = item.CommunityRating || (series && series.CommunityRating);
        if (stars) {
            const span = el('span');
            span.append(el('b', 'jps-star', '\u2605'), ' ' + Number(stars).toFixed(1));
            meta.appendChild(span);
        }
        const age = item.OfficialRating || (series && series.OfficialRating);
        if (age) meta.appendChild(el('span', 'jps-age', age));
        card.appendChild(meta);

        const overview = item.Overview || (series && series.Overview);
        if (overview) card.appendChild(el('p', 'jps-overview', overview));
        return card;
    }

    /* ---------- show / hide ---------- */
    function menuOpen() {
        return !!panel || !!document.querySelector('.actionSheet, .dialog.opened');
    }

    function render(details, s) {
        removeOverlay();
        const [v, h] = s.Position.split('-');
        overlay = el('div', 'jps jps-v-' + v + ' jps-h-' + h);
        overlay.style.setProperty('--jps-dim', s.DimPercent / 100);
        overlay.style.setProperty('--jps-ms', (s.Effect === 'none' ? 0 : s.EffectMilliseconds) + 'ms');
        overlay.dataset.effect = s.Effect;
        overlay.appendChild(buildCard(details));
        document.body.appendChild(overlay);
        overlay.getBoundingClientRect(); // apply the hidden state first so the fade-in runs
        overlay.classList.add('jps-on');
        document.body.classList.toggle('jps-hide-controls', !!s.HideControls);
    }

    function removeOverlay() {
        document.querySelectorAll('.jps').forEach(n => n.remove());
        overlay = null;
        document.body.classList.remove('jps-hide-controls');
    }

    function hide() {
        document.body.classList.remove('jps-hide-controls');
        if (!overlay) return;
        const leaving = overlay;
        overlay = null;
        if (leaving.dataset.effect === 'none') {
            leaving.remove();
            return;
        }
        leaving.classList.remove('jps-on');
        leaving.classList.add('jps-out', 'jps-fx-' + leaving.dataset.effect);
        setTimeout(() => leaving.remove(), parseFloat(leaving.style.getPropertyValue('--jps-ms')) + 50);
    }

    function cancel() {
        token++;
        clearTimeout(timer);
        clearInterval(watcher);
        clearTimeout(previewTimer);
        timer = watcher = previewTimer = null;
        hide();
    }

    function stillPaused() {
        return video && video.isConnected && video.paused && !video.ended;
    }

    function schedule() {
        cancel();
        const s = settings();
        if (!s.Enabled || !stillPaused() || !window.ApiClient) return;
        const mine = token;
        const details = fetchDetails(); // load early so it appears on time
        details.catch(() => {});
        timer = setTimeout(async () => {
            try {
                const data = await details;
                if (mine !== token || !data || !stillPaused()) return;
                if (menuOpen() || document.hidden) { schedule(); return; }
                render(data, s);
                // Stopping playback removes the video without a 'play' event.
                watcher = setInterval(() => { if (!stillPaused()) cancel(); }, 500);
            } catch (e) {
                console.warn('[PauseScreen] could not load item details', e);
            }
        }, s.DelaySeconds * 1000);
    }

    function onActivity() {
        if (!video) return;
        const wasShowing = !!overlay;
        if (wasShowing && !settings().ReturnAfterInput) {
            cancel();
            video = null;
            return;
        }
        schedule(); // hides it and restarts the countdown
    }

    /* ---------- events ---------- */
    const isPlayer = t => t instanceof HTMLVideoElement && t.classList.contains('htmlvideoplayer');

    document.addEventListener('pause', e => {
        if (!isPlayer(e.target)) return;
        video = e.target;
        schedule();
    }, true);
    ['play', 'playing', 'emptied', 'ended'].forEach(type => document.addEventListener(type, e => {
        if (!isPlayer(e.target)) return;
        cancel();
        video = null;
    }, true));

    const inOurUi = t => t instanceof Element && !!t.closest('.jps-panel, .btnPauseScreen');
    window.addEventListener('pointermove', e => {
        const moved = lastPointer && Math.hypot(e.screenX - lastPointer.x, e.screenY - lastPointer.y);
        if (!lastPointer || moved > 6) {
            const first = !lastPointer;
            lastPointer = { x: e.screenX, y: e.screenY };
            if (!first && !inOurUi(e.target)) onActivity();
        }
    }, true);
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(type => window.addEventListener(type, e => {
        if (!inOurUi(e.target)) onActivity();
    }, { capture: true, passive: true }));

    /* ---------- per-user settings panel ---------- */
    function field(label, control) {
        const row = el('label', 'jps-row');
        row.append(el('span', null, label), control);
        return row;
    }
    function numberInput(name, min, max, step) {
        const input = el('input');
        Object.assign(input, { type: 'number', min, max, step, value: settings()[name], name });
        input.onchange = () => { if (input.value !== '') saveChoice(name, Number(input.value)); input.value = settings()[name]; };
        return input;
    }
    function checkbox(name) {
        const input = el('input');
        Object.assign(input, { type: 'checkbox', checked: !!settings()[name], name });
        input.onchange = () => saveChoice(name, input.checked);
        return input;
    }
    function select(name, options) {
        const input = el('select');
        input.name = name;
        options.forEach(([value, text]) => input.appendChild(new Option(text, value)));
        input.value = settings()[name];
        input.onchange = () => saveChoice(name, input.value);
        return input;
    }

    function closePanel() {
        if (!panel) return;
        panel.remove();
        panel = null;
        if (stillPaused()) schedule();
    }

    async function preview() {
        const mine = token;
        try {
            const data = await fetchDetails();
            if (!data || mine !== token) return;
            const s = settings();
            panel.style.visibility = 'hidden';
            render(data, s);
            previewTimer = setTimeout(() => {
                hide();
                previewTimer = setTimeout(() => { if (panel) panel.style.visibility = ''; }, s.EffectMilliseconds + 100);
            }, 2500);
        } catch (e) {
            console.warn('[PauseScreen] preview failed', e);
        }
    }

    function openPanel() {
        if (panel) { closePanel(); return; }
        cancel();
        panel = el('div', 'jps-panel');
        panel.setAttribute('role', 'dialog');
        panel.appendChild(el('h3', null, 'Pause screen'));
        panel.append(
            field('Show pause screen', checkbox('Enabled')),
            field('Appear after (seconds)', numberInput('DelaySeconds', 0.5, 600, 0.5)),
            field('Position', select('Position', POSITIONS.map(p => [p, p.replace('-', ' ')]))),
            field('How it disappears', select('Effect', EFFECTS)),
            field('Disappear speed (ms)', numberInput('EffectMilliseconds', 0, 3000, 50)),
            field('Darken video (%)', numberInput('DimPercent', 0, 95, 5)),
            field('Hide player controls', checkbox('HideControls')),
            field('Come back if still paused', checkbox('ReturnAfterInput'))
        );
        const buttons = el('div', 'jps-buttons');
        const button = (text, action) => {
            const b = el('button', null, text);
            b.type = 'button';
            b.onclick = action;
            buttons.appendChild(b);
        };
        button('Preview', preview);
        button('Reset', () => {
            try { localStorage.removeItem(storageKey()); } catch (e) { /* ignore */ }
            panel.remove();
            panel = null;
            openPanel();
        });
        button('Close', closePanel);
        panel.appendChild(buttons);
        // Keep Jellyfin's keyboard shortcuts and click handlers away from the panel.
        ['keydown', 'keyup', 'click', 'dblclick', 'pointerdown'].forEach(t => panel.addEventListener(t, e => {
            e.stopPropagation();
            if (t === 'keydown' && e.key === 'Escape') closePanel();
        }));
        document.body.appendChild(panel);
    }

    function addButton() {
        const bar = document.querySelector('.videoOsdBottom .buttons');
        if (!bar || bar.querySelector('.btnPauseScreen')) return;
        const button = el('button', 'btnPauseScreen autoSize paper-icon-button-light');
        button.type = 'button';
        button.title = 'Pause screen settings';
        button.setAttribute('aria-label', button.title);
        button.appendChild(el('span', 'xlargePaperIconButton material-icons info'));
        button.addEventListener('click', openPanel);
        bar.insertBefore(button, bar.querySelector('.btnVideoOsdSettings'));
    }

    const style = el('style');
    style.textContent = `
.jps{position:fixed;inset:0;z-index:99990;display:flex;padding:8vh 5vw;box-sizing:border-box;pointer-events:none;
 color:#fff;opacity:0;background:rgba(0,0,0,var(--jps-dim));transition:opacity var(--jps-ms) ease}
.jps.jps-on{opacity:1}
.jps-v-top{align-items:flex-start}.jps-v-middle{align-items:center}.jps-v-bottom{align-items:flex-end}
.jps-h-left{justify-content:flex-start;text-align:left}.jps-h-center{justify-content:center;text-align:center}
.jps-h-right{justify-content:flex-end;text-align:right}
.jps-card{max-width:min(40em,90vw);font-size:clamp(14px,1.25vw,28px);text-shadow:0 1px 4px #000;
 transition:transform var(--jps-ms) ease}
.jps-logo{max-width:min(100%,30em);max-height:24vh;object-fit:contain}
.jps-title{font-size:2.8em;line-height:1.1;margin:0;font-weight:700}
.jps-episode{font-size:1.15em;font-weight:600;margin-top:.8em}
.jps-meta{display:flex;flex-wrap:wrap;gap:1em;align-items:center;margin-top:1em;font-weight:600}
.jps-h-center .jps-meta{justify-content:center}.jps-h-right .jps-meta{justify-content:flex-end}
.jps-star{color:#f5c518}
.jps-age{border:1px solid rgba(255,255,255,.55);border-radius:.3em;padding:0 .45em;font-size:.85em}
.jps-overview{line-height:1.6;color:#d0d0d0;margin:1em 0 0;display:-webkit-box;-webkit-box-orient:vertical;
 -webkit-line-clamp:6;overflow:hidden}
.jps-fx-slide-left .jps-card{transform:translateX(-60vw)}.jps-fx-slide-right .jps-card{transform:translateX(60vw)}
.jps-fx-slide-up .jps-card{transform:translateY(-70vh)}.jps-fx-slide-down .jps-card{transform:translateY(70vh)}
.jps-fx-zoom .jps-card{transform:scale(.5)}
body.jps-hide-controls .videoOsdBottom,body.jps-hide-controls .skinHeader{opacity:0!important;transition:opacity .3s}
.jps-panel{position:fixed;right:2vw;top:50%;transform:translateY(-50%);z-index:99999;width:min(24em,94vw);max-height:92vh;
 overflow:auto;box-sizing:border-box;background:#1c1c1e;color:#fff;border-radius:10px;padding:1em 1.2em;
 box-shadow:0 8px 40px #000a}
.jps-panel h3{margin:0 0 .6em}
.jps-row{display:flex;justify-content:space-between;align-items:center;gap:1em;margin:.55em 0}
.jps-row select,.jps-row input[type=number]{width:11em;box-sizing:border-box;background:#2c2c2e;color:#fff;
 border:1px solid #555;border-radius:5px;padding:.35em}
.jps-row input[type=checkbox]{width:1.2em;height:1.2em}
.jps-buttons{display:flex;gap:.6em;justify-content:flex-end;margin-top:1em}
.jps-buttons button{background:#00a4dc;color:#fff;border:0;border-radius:5px;padding:.5em 1em;cursor:pointer}`;
    document.head.appendChild(style);

    new MutationObserver(() => {
        addButton();
        // Leaving the player closes the panel.
        if (panel && !document.querySelector('video.htmlvideoplayer')) closePanel();
    }).observe(document.body, { childList: true, subtree: true });
    addButton();
})();
