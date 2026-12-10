(() => {
  // ---- Настройки ----------------------------------------------------------
  const IMG_W = 2040, IMG_H = 1148;   // размер слоёв
  const BASE_W = 1920, BASE_H = 1080; // опорное разрешение (fullHD)
  const EASING = 0.08;                // плавность (0.05 — вязко, 0.2 — резко)
  const INVERT = true;                // true: слои уходят против движения курсора

  const ZOOM = 0.012;                 // макс. зум при отклонении курсора (0.012 = 1.2%), 0 — выключить
  const TILT_X_DEG = 0.7;             // макс. наклон влево/вправо в градусах, 0 — выключить
  const TILT_Y_DEG = 1.2;             // макс. наклон вверх/вниз в градусах, 0 — выключить
  // Вертикаль: курсор вверх → верх «приближается», вниз → низ.
  const TILT_INVERT_Y = false;
  // Горизонталь: false — как было раньше; true — сторона курсора приближается.
  const TILT_INVERT_X = false;
  const PERSPECTIVE = 1400;           // «сила» перспективы в px (меньше — драматичнее)

  // Доля зума для каждого слоя (1 = полный ZOOM). Ищется по имени файла.
  // Можно переопределить атрибутом data-zoom прямо в HTML.
  const ZOOM_BY_LAYER = { car: 1, lights: 1, lamp: 0.6, interior: 0.6, skyline: 0.2 };

  // Мигание фар при наведении: два ярких всплеска за FLASH_MS
  const FLASH_MS = 900;

  // Сбой сигнала (строки «едут»)
  const GLITCH_IDLE_MS = [5000, 14000];   // пауза между сбоями (мин, макс)
  const GLITCH_FRAMES = [3, 7];           // сколько подёргиваний в одном сбое
  const GLITCH_FRAME_MS = [40, 110];      // длительность одного подёргивания
  const GLITCH_SHIFT = [8, 36];           // сила сдвига строк в px (мин, макс)
  const GLITCH_LINE_FREQ = [0.01, 0.12];  // толщина полос: больше число — тоньше строки
  const GLITCH_RGB = [2, 9];              // расхождение каналов в px (мин, макс); [0, 0] — выключить

  // Глитч при включении голограммы
  const HOLO_FRAMES = [4, 6];             // сколько подёргиваний
  const HOLO_FRAME_MS = [40, 70];         // длительность подёргивания
  const HOLO_SHIFT = [10, 28];            // сдвиг строк, px
  const HOLO_RGB = [2, 7];                // расхождение каналов, px

  // Мерцание ламп
  const LAMP_REST = 0.6;              // «спокойная» яркость слоя ламп (0 — только вспышки, без приглушения)
  const LAMP_IDLE_MS = [1200, 6000];  // пауза между сериями подёргиваний (мин, макс)
  const LAMP_BURST = [1, 4];          // сколько подёргиваний в серии (мин, макс)
  const LAMP_STEP_MS = [30, 140];     // длительность одного подёргивания (мин, макс)
  const LAMP_DIP = 0.1;               // насколько глубоко лампа может «проседать» (0 — до полной темноты)
  // -------------------------------------------------------------------------

  const layers = [...document.querySelectorAll('.layer')].map(el => {
    const src = el.getAttribute('src') || '';
    const name = Object.keys(ZOOM_BY_LAYER).find(n => src.includes(n));
    const zoomAttr = parseFloat(el.dataset.zoom);
    return {
      el,
      depth: parseFloat(el.dataset.depth) || 0,
      zoom: Number.isFinite(zoomAttr) ? zoomAttr : (name ? ZOOM_BY_LAYER[name] : 0.5),
    };
  });

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let k = 1, base = 1, spareX = 0, spareY = 0;
  const target = { x: 0, y: 0 };   // позиция курсора (-1..1)
  const current = { x: 0, y: 0 };  // сглаженное значение
  let running = false;

  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    k = Math.max(vw / BASE_W, vh / BASE_H);   // на fullHD k = 1

    // Запас на параллакс считаем как раньше — по "голому" масштабу k,
    // чтобы настроенная амплитуда смещения не менялась.
    spareX = Math.max(0, (IMG_W * k - vw) / 2);
    spareY = Math.max(0, (IMG_H * k - vh) / 2);

    // Наклон «проваливает» дальние края внутрь; компенсируем лёгким увеличением слоёв.
    const sinX = Math.sin(TILT_X_DEG * Math.PI / 180);
    const sinY = Math.sin(TILT_Y_DEG * Math.PI / 180);
    const recess = Math.max((IMG_W / 2) * sinX, (IMG_H / 2) * sinY) / PERSPECTIVE;
    base = k * (1 + recess * 1.3);

    render();
  }

  function render() {
    const dir = INVERT ? -1 : 1;
    const signX = TILT_INVERT_X ? -1 : 1;
    const signY = TILT_INVERT_Y ? -1 : 1;
    const dist = Math.min(1, Math.hypot(current.x, current.y)); // 0 в центре → 1 у краёв

    const rotY = current.x * TILT_X_DEG * signX;
    // CSS: отрицательный rotateX приближает верх, положительный — низ.
    // Курсор вверх (y < 0) → верх ближе, поэтому знак «+».
    const rotX = current.y * TILT_Y_DEG * signY;

    for (const { el, depth, zoom } of layers) {
      const x = dir * current.x * spareX * depth;
      const y = dir * current.y * spareY * depth;
      const s = base * (1 + ZOOM * zoom * dist);
      el.style.transform =
        `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) ` +
        `perspective(${(PERSPECTIVE * k).toFixed(0)}px) ` +
        `rotateX(${rotX.toFixed(3)}deg) rotateY(${rotY.toFixed(3)}deg) ` +
        `scale(${s.toFixed(4)})`;
    }
  }

  function tick() {
    current.x += (target.x - current.x) * EASING;
    current.y += (target.y - current.y) * EASING;
    render();

    const settled = Math.abs(target.x - current.x) < 0.0005 &&
                    Math.abs(target.y - current.y) < 0.0005;
    if (settled) { running = false; return; }
    requestAnimationFrame(tick);
  }

  function kick() {
    if (!running) { running = true; requestAnimationFrame(tick); }
  }

  function onMove(e) {
    target.x = (e.clientX / window.innerWidth)  * 2 - 1;
    target.y = (e.clientY / window.innerHeight) * 2 - 1;
    if (reduceMotion) { current.x = target.x; current.y = target.y; render(); }
    else kick();
  }

  function onLeave() {            // курсор ушёл за окно — плавно возвращаем в центр
    target.x = 0; target.y = 0;
    kick();
  }

  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('mouseleave', onLeave);
  window.addEventListener('blur', onLeave);
  window.addEventListener('resize', resize);

  // ---- Мигание фар ---------------------------------------------------------
  if (location.search.includes('debug')) document.body.classList.add('debug');

  const lights = document.getElementById('lights');
  let flash = null;

  function blink() {
    if (!lights || reduceMotion) return;               // уважаем «уменьшить анимацию»
    if (flash && flash.playState === 'running') return; // не перезапускаем, пока мигает
    flash = lights.animate(
      [
        { opacity: 0,   offset: 0    },
        { opacity: 1,   offset: 0.14 },  // первая вспышка
        { opacity: 0.1, offset: 0.34 },
        { opacity: 0.1, offset: 0.44 },
        { opacity: 1,   offset: 0.58 },  // вторая вспышка
        { opacity: 0,   offset: 1    },
      ],
      { duration: FLASH_MS, easing: 'ease-out' }
    );
  }

  document.querySelectorAll('.hit').forEach(z => z.addEventListener('pointerenter', blink));

  // ---- Мерцание ламп -------------------------------------------------------
  const rand = ([a, b]) => a + Math.random() * (b - a);
  const randInt = ([a, b]) => Math.floor(a + Math.random() * (b - a + 1));

  function flickerLamp(el) {
    el.style.opacity = LAMP_REST;

    function burst() {
      const steps = randInt(LAMP_BURST);
      let i = 0;
      (function step() {
        if (i++ < steps) {
          // случайная яркость: то провал, то вспышка выше «покоя»
          const v = Math.random() < 0.6
            ? LAMP_DIP + Math.random() * (LAMP_REST - LAMP_DIP)   // приглушение
            : LAMP_REST + Math.random() * (1 - LAMP_REST);        // вспышка
          el.style.opacity = v.toFixed(2);
          setTimeout(step, rand(LAMP_STEP_MS));
        } else {
          el.style.opacity = LAMP_REST;
          setTimeout(burst, rand(LAMP_IDLE_MS));
        }
      })();
    }
    setTimeout(burst, rand(LAMP_IDLE_MS));   // у каждой лампы своё стартовое смещение
  }

  if (!reduceMotion) document.querySelectorAll('.lamp').forEach(flickerLamp);

  // ---- Сбой сигнала --------------------------------------------------------
  const sceneEl = document.getElementById('scene');
  const glitchNoise = document.getElementById('glitch-noise');
  const glitchShift = document.getElementById('glitch-shift');
  const glitchR = document.getElementById('glitch-r');
  const glitchB = document.getElementById('glitch-b');

  function setSplit(px) {                 // красный вправо, синий влево
    if (!glitchR || !glitchB) return;
    glitchR.setAttribute('dx', px.toFixed(1));
    glitchB.setAttribute('dx', (-px).toFixed(1));
  }

  function glitchBurst() {
    const frames = randInt(GLITCH_FRAMES);
    let i = 0;
    sceneEl.classList.add('glitch');
    (function frame() {
      if (i++ < frames) {
        const clean = Math.random() < 0.25;   // иногда картинка на миг «выправляется»
        glitchNoise.setAttribute('baseFrequency', `0 ${rand(GLITCH_LINE_FREQ).toFixed(3)}`);
        glitchNoise.setAttribute('seed', randInt([1, 999]));
        glitchShift.setAttribute('scale', clean ? 0 : rand(GLITCH_SHIFT).toFixed(1));
        setSplit(clean ? 0 : rand(GLITCH_RGB));
        setTimeout(frame, rand(GLITCH_FRAME_MS));
      } else {
        sceneEl.classList.remove('glitch');
        glitchShift.setAttribute('scale', 0);
        setSplit(0);
        setTimeout(glitchBurst, rand(GLITCH_IDLE_MS));
      }
    })();
  }

  if (!reduceMotion && glitchNoise && glitchShift) setTimeout(glitchBurst, rand(GLITCH_IDLE_MS));

  // ---- Голограммы: глитч при включении -------------------------------------
  const hn = id => document.getElementById(id);
  const holoNoise = hn('holo-noise'), holoShift = hn('holo-shift');
  const holoR = hn('holo-r'), holoB = hn('holo-b');
  let holoToken = 0;

  function holoReset(holo) {
    holoToken++;                                  // отменяет текущий глитч
    holo.classList.remove('glitching');
    holoShift.setAttribute('scale', 0);
    holoR.setAttribute('dx', 0); holoB.setAttribute('dx', 0);
  }

  function holoGlitch(holo) {
    if (reduceMotion || !holoNoise) return;
    holoReset(holo);
    const my = holoToken;
    const frames = randInt(HOLO_FRAMES);
    let i = 0;
    holo.classList.add('glitching');
    (function frame() {
      if (my !== holoToken) return;
      if (i++ < frames) {
        const px = rand(HOLO_RGB);
        holoNoise.setAttribute('baseFrequency', `0 ${rand(GLITCH_LINE_FREQ).toFixed(3)}`);
        holoNoise.setAttribute('seed', randInt([1, 999]));
        holoShift.setAttribute('scale', rand(HOLO_SHIFT).toFixed(1));
        holoR.setAttribute('dx', px.toFixed(1));
        holoB.setAttribute('dx', (-px).toFixed(1));
        setTimeout(frame, rand(HOLO_FRAME_MS));
      } else {
        holoReset(holo);
      }
    })();
  }

  document.querySelectorAll('.robot').forEach(robot => {
    const hit = robot.querySelector('.robot-hit');
    const wrap = document.getElementById(robot.dataset.holo);
    const holo = wrap && wrap.querySelector('.holo');
    if (!hit || !holo) return;
    hit.addEventListener('pointerenter', () => { wrap.classList.add('on'); holoGlitch(holo); });
    hit.addEventListener('pointerleave', () => { wrap.classList.remove('on'); holoReset(holo); });
  });

  // Страховка от скролла колесом/тачем
  window.addEventListener('wheel', e => e.preventDefault(), { passive: false });
  window.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

  resize();
})();
