/* Temas de temporada · Regalafacil PY
   - Se activa solo, por fecha (hora de Paraguay). Para agregar otra fecha, sumá una línea a SCHEDULE.
   - Para probarlo fuera de fecha:  /?tema=navidad   |   para apagarlo:  /?tema=off
   - Nunca rompe la tienda: todo va dentro de try/catch. */
(function () {
  'use strict';
  try {
    var SCHEDULE = [
      { id: 'navidad', from: '2026-12-01', to: '2026-12-25' }
    ];
    var KNOWN = { navidad: true };

    function todayPY() {
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date());
      } catch (e) {
        return new Date().toISOString().slice(0, 10);
      }
    }

    function pickSeason() {
      var q = new URLSearchParams(location.search).get('tema');
      if (q === 'off') return null;
      if (q && KNOWN[q]) return q;
      var today = todayPY();
      for (var i = 0; i < SCHEDULE.length; i++) {
        if (today >= SCHEDULE[i].from && today <= SCHEDULE[i].to) return SCHEDULE[i].id;
      }
      return null;
    }

    var season = pickSeason();
    if (!season) return;
    document.documentElement.setAttribute('data-season', season);

    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var saveData = navigator.connection && navigator.connection.saveData;
    var lowMem = navigator.deviceMemory && navigator.deviceMemory <= 2;

    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text) n.textContent = text;
      return n;
    }

    /* ---------- Cinta navideña ---------- */
    function buildStrip() {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@1,600&display=swap';
      document.head.appendChild(link);

      var strip = el('div', 'rf-xmas');
      strip.setAttribute('role', 'region');
      strip.setAttribute('aria-label', 'Navidad');

      var bulbs = el('div', 'rf-xmas__bulbs');
      bulbs.setAttribute('aria-hidden', 'true');

      var body = el('div', 'rf-xmas__body');
      body.appendChild(el('span', 'rf-xmas__title', 'Feliz Navidad'));
      body.appendChild(el('span', 'rf-xmas__text', 'Elegí un regalo y pedilo directo por WhatsApp.'));

      if (typeof window.openGiftAssistant === 'function') {
        var btn = el('button', 'rf-xmas__btn', 'Buscar un regalo');
        btn.type = 'button';
        btn.addEventListener('click', function () { window.openGiftAssistant(); });
        body.appendChild(btn);
      }

      strip.appendChild(bulbs);
      strip.appendChild(body);

      var header = document.querySelector('header');
      if (header && header.parentNode) header.parentNode.insertBefore(strip, header);
      else document.body.insertBefore(strip, document.body.firstChild);
    }

    /* ---------- Destellos dorados (liviano) ---------- */
    function startSparkles() {
      if (reduced || saveData || lowMem) return;
      var c = document.createElement('canvas');
      c.id = 'rfSparkles';
      c.setAttribute('aria-hidden', 'true');
      document.body.appendChild(c);
      var ctx = c.getContext('2d');
      if (!ctx) return;

      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var W = 0, H = 0, items = [], raf = 0, last = 0;

      function make(anywhere) {
        return {
          x: Math.random() * W,
          y: anywhere ? Math.random() * H : -10,
          r: 0.8 + Math.random() * 1.6,
          v: 10 + Math.random() * 18,
          sw: Math.random() * Math.PI * 2,
          sp: 0.4 + Math.random() * 0.6,
          cross: Math.random() < 0.25
        };
      }

      function resize() {
        W = window.innerWidth;
        H = window.innerHeight;
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var n = Math.max(10, Math.min(26, Math.round(W / 45)));
        while (items.length < n) items.push(make(true));
        items.length = n;
      }

      function frame(t) {
        raf = requestAnimationFrame(frame);
        var dt = Math.min(0.05, (t - last) / 1000 || 0);
        last = t;
        ctx.clearRect(0, 0, W, H);
        for (var i = 0; i < items.length; i++) {
          var p = items[i];
          p.y += p.v * dt;
          p.sw += p.sp * dt;
          var x = p.x + Math.sin(p.sw) * 12;
          var a = 0.35 + 0.45 * Math.abs(Math.sin(p.sw * 1.7));
          ctx.fillStyle = 'rgba(214,170,70,' + a.toFixed(3) + ')';
          if (p.cross) {
            var s = p.r * 2.2;
            ctx.fillRect(x - s, p.y - 0.4, s * 2, 0.8);
            ctx.fillRect(x - 0.4, p.y - s, 0.8, s * 2);
          } else {
            ctx.beginPath();
            ctx.arc(x, p.y, p.r, 0, 6.2832);
            ctx.fill();
          }
          if (p.y > H + 10) items[i] = make(false);
        }
      }

      function run() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
      function stop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }

      resize();
      window.addEventListener('resize', resize);
      document.addEventListener('visibilitychange', function () { document.hidden ? stop() : run(); });
      run();
    }

    function init() {
      try { buildStrip(); } catch (e) {}
      try { startSparkles(); } catch (e) {}
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  } catch (e) { /* la tienda sigue funcionando sin tema */ }
})();
