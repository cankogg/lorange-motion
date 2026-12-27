/* ==========================================================================
   L’ORANGE · ПРОТОТИП ДВИЖЕНИЯ — скрипт
   Vanilla JS, без библиотек. Каждый сценарий — одна функция.
   Порядок: утилиты → m-reveal → m-flow → шапка и меню → маршрутизация (m-vt)
   → «Услуги и цены» → «Мастера» → «Акции» (отсчёт) → форма (m-form)
   → служебное (тост, панель показа).
   Всё, что движется через animate() и startViewTransition(), отключается
   при prefers-reduced-motion: reduce.
   ========================================================================== */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const root = document.documentElement;
  const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
  const reduce = () => mqReduce.matches;
  const EASE = 'cubic-bezier(.2,.7,.2,1)';
  const NB = '\u00a0';                                   // неразрывный пробел
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const plural = (n, one, few, many) => { n = Math.abs(n) % 100; const d = n % 10; return n > 10 && n < 20 ? many : d > 1 && d < 5 ? few : d === 1 ? one : many; };

  /* Если какой-то модуль упал — снимаем html.js: все «скрытые до анимации»
     состояния завязаны на этот класс, поэтому контент останется видимым. */
  const safe = fn => { try { fn(); } catch (err) { console.error(err); root.classList.remove('js'); } };

  /* скролл и resize — не чаще кадра */
  function rafThrottle(fn) {
    let queued = false;
    const run = () => { queued = false; fn(); };
    return () => { if (!queued) { queued = true; requestAnimationFrame(run); } };
  }
  const onScroll = fn => { const h = rafThrottle(fn); addEventListener('scroll', h, { passive: true }); addEventListener('resize', h); h(); };

  /* FLIP: меряем → меняем DOM → «откатываем» сдвиг transform-ом. Новые элементы
     просто проявляются; ничего не анимируется на layout-свойствах. */
  function flip(items, mutate, { dur = 420, stagger = 0 } = {}) {
    const shown = items.filter(el => !el.hidden && el.getClientRects().length);
    if (reduce() || !shown.length) return mutate();
    const first = shown.map(el => el.getBoundingClientRect());
    mutate();
    shown.forEach((el, i) => {
      const a = first[i], b = el.getBoundingClientRect();
      const play = (keyframes, opts) => el.animate(keyframes, { easing: EASE, fill: 'backwards', ...opts });
      if (!b.width && !b.height) return;                                  // элемент скрыли — уходит без анимации
      if (!a.width && !a.height) return play([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: i * stagger });
      const dx = a.left - b.left, dy = a.top - b.top, sx = a.width / b.width, sy = a.height / b.height;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < .01 && Math.abs(sy - 1) < .01) return;
      play([
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, transformOrigin: 'top left' },
        { transform: 'translate(0, 0) scale(1, 1)', transformOrigin: 'top left' },
      ], { duration: dur, delay: i * stagger });
    });
  }

  /* m-flow: один «перетекающий» индикатор на список. JS только меряет и ставит
     переменные; анимируется исключительно transform (.flow в CSS). */
  function makeFlow(list, { place = 'box' } = {}) {
    const flow = $('.flow', list);
    if (!flow) return null;
    list.classList.add('has-flow');
    let current = null;
    function to(el, instant = false) {
      current = el;
      if (!el) return flow.classList.remove('is-on');
      const jump = instant || reduce();
      if (jump) flow.classList.add('no-anim');
      flow.style.setProperty('--fh', (place === 'underline' ? 4 : el.offsetHeight) + 'px');
      flow.style.setProperty('--fx', el.offsetLeft + 'px');
      flow.style.setProperty('--fy', (place === 'underline' ? el.offsetTop + el.offsetHeight - 4 : el.offsetTop) + 'px');
      flow.style.setProperty('--fsx', (el.offsetWidth / 100).toFixed(4));
      flow.classList.add('is-on');
      if (jump) { void flow.offsetWidth; flow.classList.remove('no-anim'); }
    }
    return { to, refresh: () => to(current, true) };
  }

  /* ------------------------------------------------------------------ m-reveal
     Появление блоков — один раз, когда блок вошёл в зону видимости. В списках
     каскад не длиннее 5 шагов. После раскрытия маски ставим .done: фото снова
     нормально реагирует на hover. */
  const reveal = (() => {
    const all = $$('[data-reveal]');
    const indexGroup = g => { let i = 0; $$(':scope > [data-reveal]', g).forEach(el => { if (el.hidden) return; el.style.setProperty('--i', Math.min(i++, 5)); }); };
    $$('[data-reveal-group]').forEach(indexGroup);
    all.forEach(el => el.addEventListener('animationend', e => { if (e.animationName === 'm-sweep') el.classList.add('done'); }));
    let io = null;
    function observe() {
      if (reduce() || !('IntersectionObserver' in window)) return all.forEach(el => el.classList.add('in', 'done'));
      io ||= new IntersectionObserver(entries => {
        for (const en of entries) if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
      all.forEach(el => { if (!el.classList.contains('in')) io.observe(el); });
    }
    /* первый экран новой страницы не «всплывает» — его раскрывает сам переход */
    function prime(view) {
      if (reduce() || !('IntersectionObserver' in window)) return;
      const hit = $$('[data-reveal]', view).filter(el => !el.classList.contains('in') && el.getBoundingClientRect().top < innerHeight * 0.96);
      if (!hit.length) return;
      hit.forEach(el => el.classList.add('in', 'done', 'primed'));
      requestAnimationFrame(() => requestAnimationFrame(() => hit.forEach(el => el.classList.remove('primed'))));
    }
    function replay(view) { $$('[data-reveal]', view).forEach(el => el.classList.remove('in', 'done', 'primed')); observe(); }
    observe();
    return { prime, replay, indexGroup };
  })();

  /* рейтинг: звёзды «наливаются» до 4,9 один раз */
  safe(() => {
    const boxes = $$('[data-stars]');
    const show = b => b.classList.add('in');
    if (reduce() || !('IntersectionObserver' in window)) return boxes.forEach(show);
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { show(e.target); io.unobserve(e.target); } }), { threshold: 0.5 });
    boxes.forEach(b => io.observe(b));
  });

  /* ---------------------------------------------------------- шапка и меню
     Шапка не меняет высоту — «вжимается» логотип и появляется тень. Нижняя панель
     записи и кнопка «наверх» появляются по скроллу. */
  const hdr = $('#hdr'), bar = $('#bar'), topBtn = $('#top');
  let current = null;                                    // текущий маршрут (заполняет render)
  function updateBars() {
    const y = scrollY;
    hdr.classList.toggle('is-stuck', y > 4);
    bar.classList.toggle('show', (!!current && current.page !== '') || y > 420);
    topBtn.classList.toggle('show', y > innerHeight * 0.9);
  }
  safe(() => {
    onScroll(updateBars);
    topBtn.addEventListener('click', () => scrollTo({ top: 0, behavior: reduce() ? 'auto' : 'smooth' }));
  });

  const menu = (() => {
    const btn = $('#menu-btn'), nav = $('#mnav'), label = $('#menu-btn-label'), icon = $('#menu-icon');
    const isOpen = () => nav.classList.contains('open');
    const set = on => { nav.classList.toggle('open', on); btn.setAttribute('aria-expanded', String(on)); label.textContent = on ? 'Закрыть' : 'Меню'; icon.setAttribute('d', on ? 'M3 3l12 12M15 3L3 15' : 'M1 4h16M1 9h16M1 14h16'); };
    btn.addEventListener('click', () => set(!isOpen()));
    addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) { set(false); btn.focus(); } });
    $$('a', nav).forEach((a, i) => a.style.setProperty('--i', i));
    return { close: () => set(false), isOpen };
  })();

  const navFlow = makeFlow($('#nav-list'), { place: 'underline' });

  /* ------------------------------------------------------------ m-vt: маршруты
     Без JS это одна длинная страница с якорями #uslugi…; с JS каждая <section.view>
     становится страницей, а ссылки получают вид #/uslugi. Переход — «апельсин»:
     новая страница раскрывается кругом из точки нажатия (View Transitions API). */
  const VIEWS = $$('.view');
  const META = {
    '': ['L’orange — салон красоты на Комсомольском, 48а, Челябинск', 'Стрижки, окрашивание, косметология, массаж и маникюр на Комсомольском пр-те, 48а. Ежедневно 9:30–19:30. Запись онлайн и по телефону.'],
    uslugi: ['Услуги и цены салона L’orange в Челябинске', 'Прайс салона красоты L’orange: волосы, косметология, ногти, массаж, эпиляция, пирсинг, солярий. Комсомольский пр-т, 48а.'],
    mastera: ['Мастера салона L’orange и их работы — Челябинск', 'Парикмахеры, косметологи, массажист и мастера ногтевого сервиса салона L’orange: стаж, специализация, фото работ и запись.'],
    akcii: ['Акции и сертификаты салона L’orange, Челябинск', 'Действующие акции салона красоты L’orange на аппаратные процедуры и солярий, подарочные сертификаты от 1 000 ₽.'],
    otzyvy: ['Отзывы о салоне L’orange в Челябинске — 4,9 на картах', 'Отзывы гостей салона красоты L’orange с именами и датами, оценки на Яндекс Картах и 2ГИС. Комсомольский пр-т, 48а.'],
    kontakty: ['Контакты L’orange: Комсомольский пр-т, 48а', 'Адрес, телефоны, часы работы, карта, лицензия и реквизиты салона красоты L’orange в Челябинске. Открыто ежедневно.'],
  };
  const parse = (hash = location.hash) => {
    const [page = '', sub = ''] = hash.replace(/^#\/?/, '').split('/');
    return page in META ? { page, sub } : { page: '', sub: '' };
  };
  const hooks = {};
  function render(r, { focus = true, instant = false } = {}) {
    const same = !!current && current.page === r.page;
    current = r;
    VIEWS.forEach(v => v.classList.toggle('is-on', v.dataset.route === r.page));
    const view = VIEWS.find(v => v.dataset.route === r.page);
    ['#nav-list a', '#mnav a'].forEach(s => $$(s).forEach(a => (r.page && a.dataset.route === r.page) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    navFlow?.refresh();
    [document.title, $('meta[name="description"]').content] = META[r.page];
    if (focus && !same) scrollTo({ top: 0, behavior: 'instant' });
    hooks[r.page]?.(r.sub, instant);
    reveal.prime(view);
    if (focus && !same) view.querySelector('h1')?.focus({ preventScroll: true });
    updateBars();
  }
  function go(r, { x, y, el, push = true } = {}) {
    const same = !!current && current.page === r.page;
    if (push) history.pushState(null, '', '#/' + r.page + (r.sub ? '/' + r.sub : ''));
    if (same) { render(r, { focus: false }); if (!r.sub) scrollTo({ top: 0, behavior: reduce() ? 'auto' : 'smooth' }); return; }
    /* без API, при reduce или при открытом мобильном меню (шторка закрывается сама) — мгновенно */
    if (!document.startViewTransition || reduce() || menu.isOpen()) { menu.close(); return render(r); }
    let px = x, py = y;
    if (!px && !py && el) { const b = el.getBoundingClientRect(); px = b.left + b.width / 2; py = b.top + b.height / 2; }
    if (!px && !py) { px = innerWidth / 2; py = innerHeight * 0.38; }
    root.style.setProperty('--vt-x', px + 'px');
    root.style.setProperty('--vt-y', py + 'px');
    root.style.setProperty('--vt-r', Math.ceil(Math.hypot(Math.max(px, innerWidth - px), Math.max(py, innerHeight - py))) + 'px');
    document.startViewTransition(() => render(r));
  }
  /* тот же маршрут без анимации перехода (нужно панели показа) */
  function goQuiet(r) {
    history.pushState(null, '', '#/' + r.page + (r.sub ? '/' + r.sub : ''));
    render(r, { focus: false });
  }
  safe(() => {
    $$('a[href^="#"]').forEach(a => {
      const m = a.getAttribute('href').match(/^#(home|uslugi|mastera|akcii|otzyvy|kontakty)(\/[^/]+)?$/);
      if (m) a.setAttribute('href', '#/' + (m[1] === 'home' ? '' : m[1] + (m[2] || '')));
    });
    document.addEventListener('click', e => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest('a[href]');
      if (!a || !a.getAttribute('href').startsWith('#/')) return;
      e.preventDefault();
      go(parse(a.getAttribute('href')), { x: e.clientX, y: e.clientY, el: a });
    });
    addEventListener('popstate', () => go(parse(), { push: false }));
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    render(parse(), { focus: false });
  });

  /* ------------------------------------------------------- «Услуги и цены»
     Категории — аккордеон. Ссылка категории (из меню, с главной) открывает её,
     прокручивает и мягко подсвечивает. Поиск фильтрует строки с FLIP: строки,
     которые остались, доезжают на новые места, а не прыгают. */
  const price = (() => {
    const view = $('#uslugi');
    if (!view) return { go() {}, refresh() {} };
    const input = $('#q', view), chips = $$('.chip', view), cats = $$('.cat', view);
    const parts = $$('.cat-summary, .cat-note, .grp h3, .row, .cat-foot', view);   // блоки одного уровня вложенности — их и везем
    const rows = $$('.row', view), grps = $$('.grp', view);
    const list = $('#price-list', view), empty = $('#price-empty', view), note = $('#price-note', view), live = $('#price-live', view);
    const flow = makeFlow($('.chips', view));
    const norm = s => s.toLowerCase().replace(/ё/g, 'е');          // как в поиске редизайна
    const wasOpen = new Map();
    let timer = 0, had = '';
    function filter() {
      const q = norm(input.value.trim());
      if (q && !had) cats.forEach(c => wasOpen.set(c, c.open));     // помним, что открыл пользователь
      const hits = [];
      flip(parts, () => {
        let found = 0;
        cats.forEach(c => {
          let any = false;
          $$('.row', c).forEach(r => { const hit = !q || r.dataset.search.includes(q); r.hidden = !hit; if (hit) { any = true; hits.push(r); } });
          $$('.grp', c).forEach(g => { g.hidden = !$$('.row', g).some(r => !r.hidden); });
          c.hidden = !any;
          if (any) { found++; c.open = q ? true : (wasOpen.get(c) ?? c.open); }
        });
        empty.hidden = found > 0; list.hidden = !found; note.hidden = !found;
        live.textContent = q ? `Найдено категорий:${NB}${found}` : '';
      }, { stagger: 4 });
      if (!q) wasOpen.clear();
      had = q;
      if (!q || !hits.length) return;
      hits.slice(0, 30).forEach(r => r.classList.remove('hit'));
      if (!reduce()) { void document.body.offsetWidth; hits.slice(0, 30).forEach(r => r.classList.add('hit')); }
    }
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(filter, 150); });
    $('#price-clear', view).addEventListener('click', () => { input.value = ''; filter(); input.focus(); });
    const go = (sub, instant) => {
      if (input.value) { input.value = ''; filter(); }
      chips.forEach(a => (a.dataset.cat || '') === (sub || '') ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
      const cur = chips.find(a => a.getAttribute('aria-current') === 'true');
      if (cur) flow?.to(cur, true); else flow?.to(null, true);
      flow?.refresh();
      const cat = sub ? document.getElementById('uslugi/' + sub) : null;
      if (!cat) return;
      cat.open = true;
      const under = (parseFloat(getComputedStyle(root).getPropertyValue('--hdr-h')) || 64) + 16;
      scrollTo({ top: cat.getBoundingClientRect().top + scrollY - under, behavior: instant || reduce() ? 'instant' : 'smooth' });
      cat.classList.remove('is-hit'); void cat.offsetWidth; cat.classList.add('is-hit');
      $('h2', cat).setAttribute('tabindex', '-1');
      $('h2', cat).focus({ preventScroll: true });                  // клавиатура и скринридер приезжают вместе со взглядом
    };
    return { go, refresh: () => flow?.refresh() };
  })();
  hooks.uslugi = (sub, instant) => price.go(sub, instant);

  /* ------------------------------------------------------------- «Мастера»
     Фильтр по направлениям с «перетекающей» пилюлей и FLIP-перестановкой строк.
     На мобильном список — нативная карусель (scroll-snap): инерция и остановка
     пальцем работают без JS; JS только ведёт точки-индикатор и кнопки. */
  function makeCarousel(scope) {
    if (!scope) return null;
    const list = $('[data-carousel-list]', scope), dots = $('.dots', scope), live = $('[data-carousel-live]', scope);
    const prev = $('[data-prev]', scope), next = $('[data-next]', scope);
    if (!list) return null;
    const items = () => Array.from(list.children).filter(li => li.tagName === 'LI' && !li.hidden);
    const index = () => {
      const x = list.scrollLeft, base = items()[0]?.offsetLeft || 0;
      let best = 0, bd = Infinity;
      items().forEach((li, i) => { const d = Math.abs(li.offsetLeft - base - x); if (d < bd) { bd = d; best = i; } });
      return best;
    };
    let flow = null, count = -1, timer = 0;
    function update() {
      const c = items().length;
      if (!c || !dots) return;
      if (c !== count) {                                           // точки перерисовываем, только когда число карточек поменялось
        count = c;
        dots.replaceChildren(...Array.from({ length: c }, () => document.createElement('i')));
        flow = document.createElement('span'); flow.className = 'flow'; flow.style.setProperty('--fsx', '.2'); dots.append(flow);
      }
      const i = index();
      if (reduce()) flow.classList.add('no-anim');
      flow.style.setProperty('--fx', (i * 12 - 7) + 'px');
      flow.style.setProperty('--fh', '8px');
      flow.classList.add('is-on');
      if (reduce()) { void flow.offsetWidth; flow.classList.remove('no-anim'); }
      if (prev) prev.disabled = i <= 0;
      if (next) next.disabled = i >= c - 1;
      clearTimeout(timer);                                         // скринридеру говорим один раз, когда прокрутка остановилась
      timer = setTimeout(() => { if (live) live.textContent = `Карточка ${NB}${index() + 1}${NB}из${NB}${c}`; }, 350);
    }
    const step = dir => {
      const all = items(), li = all[index() + dir];
      if (li) list.scrollTo({ left: li.offsetLeft - all[0].offsetLeft, behavior: reduce() ? 'auto' : 'smooth' });
    };
    prev?.addEventListener('click', () => step(-1));
    next?.addEventListener('click', () => step(1));
    let raf = 0;
    list.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }, { passive: true });
    addEventListener('resize', rafThrottle(update));
    update();
    return { update };
  }
  safe(() => {
    const view = $('#mastera');
    if (!view) return;
    const cards = $('[data-cards]', view), items = $$(':scope > li', cards);
    const tabs = $$('[data-filter] .chip', view), flow = makeFlow($('[data-filter] .chips', view));
    const car = makeCarousel($('[data-carousel="masters"]', view));
    const worksCar = makeCarousel($('[data-carousel="works"]', view));
    const placeFlow = () => { const b = tabs.find(t => t.getAttribute('aria-pressed') === 'true') || tabs[0]; if (b) flow?.to(b, true); };
    placeFlow();
    /* страница «Мастера» при загрузке скрыта, поэтому индикатор и карусели меряем при каждом показе */
    hooks.mastera = () => { placeFlow(); car?.update(); requestAnimationFrame(() => { car?.update(); worksCar?.update(); }); };
    tabs.forEach(b => b.addEventListener('click', () => {
      const g = b.dataset.group;
      tabs.forEach(t => t.setAttribute('aria-pressed', String(t === b)));
      flow?.to(b);
      items.forEach(li => li.classList.add('in', 'done', 'primed'));   // уже показанное не «всплывает» заново
      requestAnimationFrame(() => items.forEach(li => li.classList.remove('primed')));
      flip(items, () => items.forEach(li => { li.hidden = !!g && li.dataset.group !== g; }), { stagger: 25 });
      reveal.indexGroup(cards);
      requestAnimationFrame(() => car?.update());
    }));
  });

  /* --------------------------------------------------------------- «Акции»
     Бейджи — только с реальными датами (data-until). Отсчёт идёт, пока акция
     действует; меняется только та цифра, что сменилась. Когда акция завершается,
     карточка гаснет и уезжает в архив, а соседние доезжают вверх (FLIP). */
  const promos = (() => {
    const MONTHS = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
    const deadline = iso => new Date(`${iso}T23:59:59+05:00`).getTime();   // Челябинск — как в isActive() редизайна
    const all = () => $$('li[data-until]');
    let timer = 0;
    const stop = () => clearTimeout(timer);
    function ensureCount(card) {
      if ($('[data-count]', card)) return;
      const p = document.createElement('p');
      p.className = 'badge is-demo';
      p.dataset.badge = '';
      p.innerHTML = '<span>Срок акции</span><span class="count" data-count aria-hidden="true"></span><span class="sr-only" data-sr></span>';
      $('.count', p).innerHTML = '<span class="u"><b>–</b><i></i></span>'.repeat(3);
      $('.promo-body', card).append(p);
    }
    function renderCount(card, left) {
      const box = $('[data-count]', card);
      if (!box) return;
      box.hidden = false;
      const s = Math.max(0, Math.floor(left / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
      const units = d > 0 ? [[d, plural(d, 'день', 'дня', 'дней')], [h, 'ч'], [m, 'мин']] : [[h, 'ч'], [m, 'мин'], [s % 60, 'с']];
      $$('.u', box).forEach((u, i) => {
        const [v, name] = units[i], b = $('b', u), txt = String(v).padStart(2, '0');
        $('i', u).textContent = name;
        if (b.textContent === txt) return;
        b.textContent = txt;
        if (!reduce()) b.animate([{ transform: 'translateY(55%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: EASE });
      });
      $('[data-sr]', card).textContent = `До конца акции${NB}${units.map(([v, n]) => `${v}${NB}${n}`).join(' ')}`;
    }
    function retire(card, quiet) {
      const box = card.parentElement, sibs = box ? $$(':scope > li', box).filter(li => li !== card) : [];
      const arch = $('#promos-archive'), demo = card.dataset.until === 'demo';
      const li = document.createElement('li');
      li.className = 'promo promo--old';
      const name = document.createElement('span');
      name.className = 'promo-old-title';
      name.textContent = card.dataset.title;
      li.append(name, ` — ${card.dataset.price}. ${card.dataset.term}. Акция завершилась${demo ? ' (демо)' : ''}.`);
      const move = () => { card.remove(); if (arch) arch.append(li); syncArchive(); };
      if (quiet || reduce()) return move();
      card.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.985)' }], { duration: 180, easing: 'ease-in', fill: 'forwards' })
        .finished.then(() => { flip(sibs, move); if (arch && li.isConnected) li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: EASE }); })
        .catch(move);
    }
    function syncArchive() {
      const arch = $('#promos-archive'), sec = $('#promos-archive-sec'), has = !!arch?.children.length;
      if (arch) arch.hidden = !has;
      if (sec) sec.hidden = !has;
      $$('.promos').forEach(ul => { const empty = ul.previousElementSibling; if (empty?.classList.contains('promos-empty')) empty.hidden = !!ul.children.length; });
    }
    function tick() {
      const now = Date.now();
      let again = false;
      all().forEach(c => {
        const left = Number(c.dataset.end) - now;
        if (!(left > 0)) return retire(c, false);
        again = true;
        renderCount(c, left);
      });
      if (again) timer = setTimeout(tick, 1000);
    }
    const start = () => { stop(); if (!all().length) return; tick(); };
    /* на старте: даты → метки времени; закончившиеся с момента сборки убираем без анимации */
    const now = Date.now();
    all().forEach(c => { c.dataset.end ||= String(deadline(c.dataset.until)); if (!(+c.dataset.end > now)) retire(c, true); });
    syncArchive();
    start();
    function demo(ms) {
      const card = $('#akcii .promos > li');
      if (!card) return;
      card.dataset.end = String(Date.now() + ms);
      card.dataset.until = card.dataset.until || 'demo';
      ensureCount(card);
      $('[data-badge]', card)?.classList.add('is-demo');
      start();
    }
    return { start, demo };
  })();
  hooks.akcii = () => promos.start();

  /* --------------------------------------------------------------- m-form
     Фокус — кольцо (CSS). Ошибка: текст появляется, поле слегка вздрагивает,
     фокус переходит на первое неверное поле. Отправка: кнопка держит ширину и
     показывает индикатор; успех — «капля» падает, галочка прорисовывается,
     сообщение поднимается. Отправка в прототипе симулируется (0,7 с). */
  const FIELDS = ['name', 'phone', 'date', 'consent'];
  const SHAKE = [{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(0)' }];
  function initForm(form) {
    const box = form.closest('[data-booking]'), done = $('[data-done]', box);
    const f = n => form.elements.namedItem(n);
    const btn = $('[data-submit]', form), label = $('[data-label]', btn), live = $('[data-form-live]', form);
    const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const ok = k => {
      const el = f(k), v = el.value;
      if (k === 'name') return v.trim().length >= 2;
      if (k === 'phone') { const d = v.replace(/\D/g, ''); return d.length >= 10 && d.length <= 11; }
      if (k === 'date') return !v || v >= today();
      return el.checked;
    };
    const setErr = (k, on) => { const el = f(k); el.setAttribute('aria-invalid', String(on)); document.getElementById(el.getAttribute('aria-describedby'))?.toggleAttribute('hidden', !on); };
    const reset = () => { form.reset(); FIELDS.forEach(k => setErr(k, false)); done.hidden = true; form.hidden = false; };
    const revalidate = e => { const k = e.target.name; if (FIELDS.includes(k) && e.target.getAttribute('aria-invalid') === 'true' && ok(k)) setErr(k, false); };
    f('date').min = today();
    form.addEventListener('input', revalidate);
    form.addEventListener('change', revalidate);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (btn.getAttribute('aria-busy') === 'true') return;
      const bad = FIELDS.filter(k => !ok(k));
      FIELDS.forEach(k => setErr(k, bad.includes(k)));
      if (bad.length) {
        const el = f(bad[0]), target = el.closest('.consent') || el;
        el.focus();
        if (!reduce()) target.animate(SHAKE, { duration: 320, easing: 'ease-out' });
        live.textContent = `Форма не отправлена: заполните правильно ${bad.length}${NB}${plural(bad.length, 'поле', 'поля', 'полей')}`;
        return;
      }
      btn.style.minWidth = btn.offsetWidth + 'px';                   // кнопка не меняет ширину, пока идёт загрузка
      btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.classList.add('is-loading'); label.textContent = 'Отправляем…';
      await wait(reduce() ? 250 : 700);
      btn.disabled = false; btn.removeAttribute('aria-busy'); btn.classList.remove('is-loading'); label.textContent = 'Записаться';
      const v = k => f(k).value, day = v('date') && v('date').split('-').reverse().join('.');
      const text = [['Имя', v('name')], ['Телефон', v('phone')], v('service') && ['Услуга', v('service')], v('master') && ['Мастер', v('master')], day && ['День', day], v('time') && ['Время', v('time')], v('comment') && ['Комментарий', v('comment')]]
        .filter(Boolean).map(([k, x]) => `${k}: ${x}`).join('\n');
      $('[data-text]', done).textContent = text;
      $('[data-mail]', done).href = `mailto:info@lorange.ru?subject=${encodeURIComponent('Запись в салон')}&body=${encodeURIComponent(text)}`;
      form.hidden = true; done.hidden = false;
      $('.done-title', done).focus({ preventScroll: true });
    });
    $('[data-edit]', done).addEventListener('click', () => { done.hidden = true; form.hidden = false; f('name').focus(); });
    $('[data-copy]', done).addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('[data-text]', done).textContent); toast('Текст скопирован'); }
      catch { toast('Не получилось скопировать — выделите текст вручную'); }
    });
    return { el: form, reset };
  }
  const forms = $$('form[data-form]').map(form => { try { return initForm(form); } catch (err) { console.error(err); return null; } });

  /* окно записи: кнопки [data-book] открывают <dialog>, пресет услуги/мастера подставляется в селекты */
  const dlg = $('#book-dialog');
  let opener = null;
  safe(() => {
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-book]');
      if (!b || !dlg) return;
      opener = b;
      menu.close();
      const form = $('form', dlg);
      forms.find(x => x && x.el === form)?.reset();
      for (const pair of (b.dataset.book || '').split(';')) {
        const i = pair.indexOf('=');
        if (i < 0) continue;
        const sel = form.elements.namedItem(pair.slice(0, i)), val = pair.slice(i + 1);
        if (sel && [...sel.options].some(o => o.value === val)) sel.value = val;
      }
      if (!dlg.open) dlg.showModal();
    });
    dlg.addEventListener('close', () => { if (opener && !opener.closest('.view:not(.is-on)')) opener.focus({ preventScroll: true }); });
    $('[data-dlg-close]', dlg).addEventListener('click', () => dlg.close());
  });

  /* карта Яндекса грузится только по кнопке (в редизайне так же) и мягко проявляется */
  safe(() => {
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-map]');
      if (!b) return;
      const frame = document.createElement('iframe');
      frame.title = 'Салон L’orange на Яндекс Картах';
      frame.src = 'https://yandex.ru/map-widget/v1/?ll=61.334115%2C55.19551&z=17&pt=61.334115%2C55.19551%2Cpm2orm';
      b.closest('.mapbox').replaceChildren(frame);
      if (!reduce()) frame.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: EASE });
    });
  });

  /* тост: короткое подтверждение внизу, role="status" */
  let toastTimer = 0;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('show');
    void t.offsetWidth;                 // перезапуск, если тост уже висит
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  /* заставка главной — один раз за сессию: через 1,3 с ставим no-intro, чтобы при
     возврате на главную она не повторялась. «Дыхание» кнопки гаснет при первом
     любом действии (наведение, фокус, нажатие, скролл). */
  let introTimer = setTimeout(() => root.classList.add('no-intro'), 1300);
  const wake = () => root.classList.add('no-breath');
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(n => addEventListener(n, wake, { passive: true, once: true }));
  addEventListener('scroll', wake, { passive: true, once: true });
  $('.btn-hero')?.addEventListener('pointerenter', wake, { once: true });
  $('.btn-hero')?.addEventListener('focus', wake, { once: true });

  /* панель показа — только в прототипе: повторить сценарии и посмотреть, что умеет браузер */
  safe(() => {
    const panel = $('#demo-panel'), btn = $('#demo-toggle');
    if (!panel) return;
    const hide = () => { if (panel.hidePopover) panel.hidePopover(); else panel.hidden = true; };
    if (!panel.showPopover) panel.hidden = true;
    if (!panel.showPopover) btn.addEventListener('click', () => { panel.hidden = !panel.hidden; btn.setAttribute('aria-expanded', String(!panel.hidden)); });
    panel.addEventListener('toggle', () => btn.setAttribute('aria-expanded', String(panel.matches(':popover-open'))));
    const paint = () => {
      const rows = {
        'prefers-reduced-motion': reduce() ? 'reduce' : 'no-preference',
        'View Transitions': 'startViewTransition' in document ? 'да' : 'нет — мгновенно',
        'маска-«долька» (@property)': CSS.supports('background', 'paint(worklet)') ? 'да' : 'нет — без маски',
        'пружина (linear())': CSS.supports('transition-timing-function', 'linear(0,1)') ? 'да' : 'нет — ease-out',
        'параллакс hero (scroll())': CSS.supports('animation-timeline', 'scroll()') ? 'да' : 'нет — статично',
        'аккордеон (details-content)': CSS.supports('interpolate-size', 'allow-keywords') ? 'да' : 'нет — мгновенно',
        'наведение': matchMedia('(hover: hover)').matches ? 'есть' : 'нет — тач',
      };
      $('.demo-status', panel).innerHTML = Object.entries(rows).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    };
    paint();
    mqReduce.addEventListener?.('change', paint);
    const actions = {
      intro: async () => {
        hide();
        if (current && current.page) goQuiet({ page: '', sub: '' });
        scrollTo({ top: 0, behavior: 'instant' });
        root.classList.remove('no-breath', 'no-intro');
        await wait(30);
        $('#home').getAnimations({ subtree: true }).forEach(a => a.play());
        clearTimeout(introTimer);
        introTimer = setTimeout(() => root.classList.add('no-intro'), 1400);
      },
      reveal: () => { hide(); scrollTo({ top: 0, behavior: 'instant' }); reveal.replay(VIEWS.find(v => v.classList.contains('is-on'))); },
      count: () => { hide(); goQuiet({ page: 'akcii', sub: '' }); promos.demo(2 * 86400e3 + 3 * 3600e3 + 14 * 60e3); },
      end: () => { hide(); goQuiet({ page: 'akcii', sub: '' }); promos.demo(6400); },
      reset: () => { location.hash = '#/akcii'; location.reload(); },
    };
    panel.addEventListener('click', e => { const b = e.target.closest('[data-demo]'); if (b) actions[b.dataset.demo]?.(); });
  });

  /* после загрузки шрифтов и при resize индикаторы перемеряем без анимации */
  const reflow = rafThrottle(() => { navFlow?.refresh(); price.refresh(); });
  document.fonts?.ready.then(reflow);
  addEventListener('resize', reflow);
  mqReduce.addEventListener?.('change', () => { if (reduce()) $$('[data-reveal]').forEach(el => el.classList.add('in', 'done')); reflow(); });

  /* первый render() в блоке маршрутизации прошёл до определения хуков страниц
     (price, mastera, promos) — повторяем после инициализации всех модулей */
  safe(() => render(parse(), { focus: false, instant: true }));
})();
