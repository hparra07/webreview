// =============================================
// WebReview — Cloudflare Worker Proxy
// =============================================
// INSTRUCTIONS:
// 1. Go to https://dash.cloudflare.com/
// 2. Click "Workers & Pages" in the sidebar
// 3. Click "Create" → "Create Worker"
// 4. Name it "webreview-proxy" (or whatever you want)
// 5. Click "Deploy" to create it
// 6. Click "Edit Code" and paste this entire file
// 7. Click "Deploy" again
// 8. Your proxy URL will be: https://webreview-proxy.<your-subdomain>.workers.dev
// 9. Paste that URL in WebReview Settings → Proxy URL
// =============================================

const ALLOWED_ORIGINS = [
  'https://hparra07.github.io',
  'http://localhost:8090',
  'http://localhost:3000',
  'http://localhost:5500'
];

const ELEMENT_PICKER_SCRIPT = `
<script data-webreview-injected="true">
(function() {
  if (window.__webreviewInjected) return;
  window.__webreviewInjected = true;

  let highlight = null;
  let enabled = false;
  let selectedEl = null;

  function createHighlight() {
    const el = document.createElement('div');
    el.id = '__webreview-highlight';
    el.style.cssText = 'position:fixed;pointer-events:none;z-index:999999;border:2px solid #6366f1;background:rgba(99,102,241,0.08);transition:all 0.1s ease;display:none;border-radius:3px;';
    const label = document.createElement('div');
    label.id = '__webreview-label';
    label.style.cssText = 'position:absolute;top:-22px;left:0;background:#6366f1;color:white;font-size:11px;padding:2px 8px;border-radius:3px;font-family:-apple-system,sans-serif;white-space:nowrap;pointer-events:none;';
    el.appendChild(label);
    document.body.appendChild(el);
    return el;
  }

  function getSelector(el) {
    if (el.id) return '#' + el.id;
    let tag = el.tagName.toLowerCase();
    if (el.className && typeof el.className === 'string') {
      const cls = el.className.trim().split(/\\s+/).filter(c => !c.startsWith('__webreview')).slice(0, 2).join('.');
      if (cls) return tag + '.' + cls;
    }
    return tag;
  }

  // Ruta estructural única hasta el elemento (nth-of-type desde <body>).
  // A diferencia de un selector por clase, esta ruta identifica exactamente
  // AL elemento que se clickeó, incluso si hay diez botones con la misma clase.
  // Sobrevive a cambios de tamaño de viewport (desktop/tablet/mobile) porque
  // el DOM no cambia al redimensionar, solo el layout visual.
  function getDomPath(el) {
    if (!el || el === document.body || el === document.documentElement) return '';
    var parts = [];
    var node = el;
    while (node && node.nodeType === 1 && node !== document.body) {
      var parent = node.parentNode;
      if (!parent || !parent.children) break;
      var tag = node.tagName;
      var siblings = Array.prototype.filter.call(parent.children, function(c) { return c.tagName === tag; });
      var idx = siblings.indexOf(node) + 1;
      parts.unshift(tag + ':nth-of-type(' + idx + ')');
      node = parent;
    }
    return parts.length ? 'body > ' + parts.join(' > ') : '';
  }

  function locateAt(x, y) {
    var el = document.elementFromPoint(x, y);
    if (el && el.closest && el.closest('#__webreview-pins')) el = null;
    if (el && el.hasAttribute && el.hasAttribute('data-webreview-injected')) el = null;
    if (!el || el === document.body || el === document.documentElement) return null;
    var r = el.getBoundingClientRect();
    return {
      path: getDomPath(el),
      selector: getSelector(el),
      tag: el.tagName.toLowerCase(),
      rect: { x: r.left, y: r.top, width: r.width, height: r.height },
      scrollX: window.scrollX,
      scrollY: window.scrollY
    };
  }

  document.addEventListener('mousemove', function(e) {
    if (!enabled) return;
    const target = e.target;
    if (!target || target.id === '__webreview-highlight' || target.id === '__webreview-label') return;
    if (target.hasAttribute && target.hasAttribute('data-webreview-injected')) return;

    if (!highlight) highlight = createHighlight();
    const rect = target.getBoundingClientRect();
    highlight.style.display = 'block';
    highlight.style.left = rect.left + 'px';
    highlight.style.top = rect.top + 'px';
    highlight.style.width = rect.width + 'px';
    highlight.style.height = rect.height + 'px';
    highlight.querySelector('#__webreview-label').textContent = getSelector(target) + ' (' + Math.round(rect.width) + 'x' + Math.round(rect.height) + ')';
    selectedEl = target;
  }, true);

  document.addEventListener('click', function(e) {
    if (!enabled || !selectedEl) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = selectedEl.getBoundingClientRect();
    const data = {
      type: 'webreview-element-selected',
      selector: getSelector(selectedEl),
      tag: selectedEl.tagName.toLowerCase(),
      text: (selectedEl.textContent || '').trim().substring(0, 100),
      rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
      pageWidth: document.documentElement.scrollWidth,
      pageHeight: document.documentElement.scrollHeight,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollX: window.scrollX,
      scrollY: window.scrollY
    };
    window.parent.postMessage(data, '*');
  }, true);

  // ---- Renderizado de pines DENTRO de la página (anclados al DOM) ----
  var pinsContainer = null;
  var currentPins = [];
  var activePinId = null;

  function ensurePinsContainer() {
    if (pinsContainer && document.body.contains(pinsContainer)) return pinsContainer;
    pinsContainer = document.createElement('div');
    pinsContainer.id = '__webreview-pins';
    pinsContainer.setAttribute('data-webreview-injected', 'true');
    pinsContainer.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:0;overflow:visible;z-index:999998;pointer-events:none;';
    document.body.appendChild(pinsContainer);
    return pinsContainer;
  }

  function renderPinsInPage() {
    var c = ensurePinsContainer();
    c.innerHTML = '';
    currentPins.forEach(function(p) {
      // Posición por defecto: coordenadas absolutas del documento tal como
      // se guardaron (fallback si no hay ruta o el elemento ya no existe).
      var x = p.x, y = p.y;
      var selRect = p.sel || null;

      // Si el pin tiene una ruta de DOM (nth-of-type), la resolvemos de nuevo
      // en cada render: así el pin sigue al elemento real sin importar si el
      // layout cambió (panel abierto, tablet, mobile, etc). No usa clases CSS,
      // usa la posición estructural exacta del elemento que se clickeó.
      if (p.path) {
        try {
          var el = document.querySelector(p.path);
          if (el) {
            var er = el.getBoundingClientRect();
            var elLeft = er.left + window.scrollX;
            var elTop = er.top + window.scrollY;
            if (typeof p.relX === 'number' && typeof p.relY === 'number') {
              x = elLeft + p.relX * er.width;
              y = elTop + p.relY * er.height;
            }
            if (typeof p.relX1 === 'number') {
              selRect = {
                x1: elLeft + p.relX1 * er.width,
                y1: elTop + p.relY1 * er.height,
                x2: elLeft + p.relX2 * er.width,
                y2: elTop + p.relY2 * er.height
              };
            }
          }
        } catch (err) {}
      }

      // Recuadro del área, solo para el pin seleccionado
      if (p.id === activePinId && selRect) {
        var rect = document.createElement('div');
        rect.style.cssText = 'position:absolute;border:2px solid #ef4444;background:rgba(239,68,68,0.08);border-radius:3px;pointer-events:none;' +
          'left:' + selRect.x1 + 'px;top:' + selRect.y1 + 'px;width:' + (selRect.x2 - selRect.x1) + 'px;height:' + (selRect.y2 - selRect.y1) + 'px;';
        c.appendChild(rect);
      }

      var pin = document.createElement('div');
      var bg = p.status === 'resolved' ? '#22c55e' : '#ef4444';
      var ring = p.id === activePinId ? 'box-shadow:0 0 0 3px rgba(239,68,68,0.35),0 2px 6px rgba(0,0,0,0.4);' : 'box-shadow:0 2px 6px rgba(0,0,0,0.4);';
      pin.style.cssText = 'position:absolute;left:' + x + 'px;top:' + y + 'px;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;background:' + bg + ';color:#fff;display:flex;align-items:center;justify-content:center;font:600 12px -apple-system,sans-serif;pointer-events:auto;cursor:pointer;border:2px solid #fff;' + ring;
      pin.textContent = p.id;
      pin.addEventListener('click', function(ev) {
        ev.preventDefault();
        ev.stopPropagation();
        window.parent.postMessage({ type: 'webreview-pin-clicked', id: p.id }, '*');
      });
      c.appendChild(pin);
    });
  }

  window.addEventListener('resize', function() { renderPinsInPage(); });

  window.addEventListener('message', function(e) {
    if (e.data === 'webreview-enable-picker') {
      enabled = true;
      document.body.style.cursor = 'crosshair';
    } else if (e.data === 'webreview-disable-picker') {
      enabled = false;
      document.body.style.cursor = '';
      if (highlight) highlight.style.display = 'none';
    } else if (e.data && e.data.type === 'webreview-render-pins') {
      currentPins = e.data.pins || [];
      activePinId = e.data.activeId || null;
      renderPinsInPage();
    } else if (e.data && e.data.type === 'webreview-hover') {
      // El padre pregunta qué elemento hay en estas coordenadas (viewport)
      var loc = locateAt(e.data.x, e.data.y);
      if (loc) {
        window.parent.postMessage({ type: 'webreview-hover-result', selector: loc.selector, path: loc.path, tag: loc.tag, rect: loc.rect, scrollX: loc.scrollX, scrollY: loc.scrollY }, '*');
      } else {
        window.parent.postMessage({ type: 'webreview-hover-result', selector: null }, '*');
      }
    } else if (e.data && e.data.type === 'webreview-locate') {
      // Igual que hover, pero para una consulta puntual (ej: centro de un área
      // arrastrada) que necesita respuesta identificada por requestId.
      var locResult = locateAt(e.data.x, e.data.y);
      window.parent.postMessage({ type: 'webreview-locate-result', requestId: e.data.requestId, result: locResult }, '*');
    } else if (e.data && e.data.type === 'webreview-scroll-to') {
      // El panel de feedback pide llevar la vista hasta un comentario.
      // Si el pin tiene ruta de DOM, centramos ESE elemento; si no, scrolleamos
      // a la coordenada absoluta que se guardó como respaldo.
      var target = e.data.path ? (function() { try { return document.querySelector(e.data.path); } catch(err) { return null; } })() : null;
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      } else if (typeof e.data.y === 'number') {
        window.scrollTo({ top: Math.max(0, e.data.y - window.innerHeight / 2), left: 0, behavior: 'smooth' });
      }
    }
  });

  // Interceptar navegación: los links deben seguir pasando por el proxy
  var PROXY_ORIGIN = window.location.origin;
  var TARGET_ORIGIN = document.querySelector('base') ? new URL(document.querySelector('base').href).origin : '';

  function toProxyUrl(href) {
    try {
      var abs = new URL(href, TARGET_ORIGIN || undefined);
      if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return null;
      return PROXY_ORIGIN + '/?url=' + encodeURIComponent(abs.href);
    } catch (err) { return null; }
  }

  document.addEventListener('click', function(e) {
    if (enabled) return; // en modo picker el otro handler se encarga
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href');
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    var proxied = toProxyUrl(a.href);
    if (!proxied) return;
    e.preventDefault();
    e.stopPropagation();
    window.parent.postMessage({ type: 'webreview-navigating', url: a.href }, '*');
    window.location.href = proxied;
  }, true);

  // Interceptar submits de formularios GET (búsquedas, etc.)
  document.addEventListener('submit', function(e) {
    var form = e.target;
    if (!form || (form.method || 'get').toLowerCase() !== 'get') return;
    var action = form.getAttribute('action') || TARGET_ORIGIN;
    try {
      var abs = new URL(action, TARGET_ORIGIN || undefined);
      var params = new URLSearchParams(new FormData(form));
      abs.search = params.toString();
      var proxied = toProxyUrl(abs.href);
      if (!proxied) return;
      e.preventDefault();
      window.location.href = proxied;
    } catch (err) {}
  }, true);

  // Avisar al padre la posición de scroll para que los pines queden anclados al contenido
  var scrollTicking = false;
  function reportScroll() {
    if (scrollTicking) return;
    scrollTicking = true;
    requestAnimationFrame(function() {
      scrollTicking = false;
      window.parent.postMessage({
        type: 'webreview-scroll',
        scrollX: window.scrollX,
        scrollY: window.scrollY
      }, '*');
    });
  }
  window.addEventListener('scroll', reportScroll, true);
  window.addEventListener('resize', reportScroll);

  var currentTargetUrl = new URLSearchParams(window.location.search).get('url') || '';
  window.parent.postMessage({ type: 'webreview-proxy-ready', url: currentTargetUrl, version: 2 }, '*');
})();
</script>
`;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: corsHeaders(origin)
      });
    }

    const targetUrl = url.searchParams.get('url');
    if (!targetUrl) {
      return new Response(JSON.stringify({
        status: 'ok',
        service: 'webreview-proxy',
        usage: 'Add ?url=https://example.com to proxy a site'
      }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
      });
    }

    try {
      const target = new URL(targetUrl);

      const headers = new Headers();
      headers.set('User-Agent', request.headers.get('User-Agent') || 'Mozilla/5.0');
      headers.set('Accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8');
      headers.set('Accept-Language', 'en-US,en;q=0.5');

      const response = await fetch(target.href, {
        headers,
        redirect: 'follow'
      });

      const contentType = response.headers.get('Content-Type') || '';

      if (contentType.includes('text/html')) {
        let html = await response.text();

        html = html.replace(/<base\s[^>]*>/gi, '');

        const baseTag = `<base href="${target.origin}${target.pathname.replace(/\/[^/]*$/, '/')}">`;

        if (html.includes('<head>')) {
          html = html.replace('<head>', '<head>' + baseTag);
        } else if (html.includes('<HEAD>')) {
          html = html.replace('<HEAD>', '<HEAD>' + baseTag);
        } else {
          html = baseTag + html;
        }

        // Los scripts type="module" (apps React/Vue/Vite) exigen CORS del
        // navegador para poder ejecutarse, sin importar el origen. Muchos
        // hostings estáticos (S3/CloudFront, etc) no mandan
        // Access-Control-Allow-Origin en sus bundles JS, así que el navegador
        // los bloquea en silencio y la página queda en blanco (el <div id="root">
        // nunca se llena). Los enrutamos también por el proxy para que sea
        // nuestro propio worker el que responda con headers CORS permisivos.
        html = html.replace(/<script([^>]*?)\ssrc=(["'])(.*?)\2([^>]*)>/gi, (full, pre, quote, src, post) => {
          if (!/type=["']module["']/i.test(pre + post) && !/crossorigin/i.test(pre + post)) return full;
          try {
            const abs = new URL(src, target.href).href;
            const proxied = url.origin + '/?url=' + encodeURIComponent(abs);
            return `<script${pre} src=${quote}${proxied}${quote}${post}>`;
          } catch(e) { return full; }
        });

        // Mismo problema con hojas de estilo marcadas crossorigin (típico en
        // builds de Vite/CRA): si el hosting no manda CORS, el navegador
        // descarta el CSS entero y la página se ve "rota" sin ningún estilo.
        html = html.replace(/<link([^>]*?)\shref=(["'])(.*?)\2([^>]*)>/gi, (full, pre, quote, href, post) => {
          const attrs = pre + post;
          if (!/rel=["']stylesheet["']/i.test(attrs) || !/crossorigin/i.test(attrs)) return full;
          try {
            const abs = new URL(href, target.href).href;
            const proxied = url.origin + '/?url=' + encodeURIComponent(abs);
            return `<link${pre} href=${quote}${proxied}${quote}${post}>`;
          } catch(e) { return full; }
        });

        html = html.replace('</body>', ELEMENT_PICKER_SCRIPT + '</body>');

        const responseHeaders = new Headers();
        responseHeaders.set('Content-Type', 'text/html; charset=utf-8');
        responseHeaders.set('Access-Control-Allow-Origin', origin || '*');
        responseHeaders.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
        responseHeaders.set('Cache-Control', 'no-cache');

        return new Response(html, {
          status: response.status,
          headers: responseHeaders
        });
      }

      const responseHeaders = new Headers();
      responseHeaders.set('Content-Type', contentType);
      responseHeaders.set('Access-Control-Allow-Origin', origin || '*');
      responseHeaders.set('Cache-Control', 'public, max-age=86400');

      return new Response(response.body, {
        status: response.status,
        headers: responseHeaders
      });

    } catch (e) {
      return new Response(JSON.stringify({ error: e.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
      });
    }
  }
};

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400'
  };
}
