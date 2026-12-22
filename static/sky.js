// Фон старого вида — «Туманность»: облака света и звёздная пыль (WebGL2), едет при прокрутке (--sc из look.js).
// Цвет выбирается в меню слева или в шапке (.sky-menu) и помнится на этом устройстве; «Случайный» (так сначала) — новый на каждый заход:
// один и тот же, пока ходишь по страницам, другой — в новой вкладке или после получаса без сайта, без повторов подряд. Скрипт стоит сразу после .look-bg, чтобы фон был с первого кадра.
// Нет WebGL2 — остаётся прежний фон из look.css; «меньше движения» в системе — картинка стоит.
(() => {
  const host = document.querySelector('.look-bg'), root = document.documentElement; if (!host) return;
  // [тёмный низ, основа, главный, второй, третий, акцент]; null — цвет открытой книги (--amb)
  const PAL = {
    book:     ['#16083a', '#26105e', null, '#8f6bf0', '#4f97f0', '#ff9ecc'],
    amethyst: ['#170733', '#331060', '#a84df0', '#e06be0', '#7a5cf5', '#ff9edb'],
    emerald:  ['#04161f', '#0a2f3a', '#1fa884', '#2fc7b0', '#2b7fc4', '#b8f0a0'],
    azure:    ['#050f2e', '#0d2560', '#2f74e8', '#4fb4f2', '#5a6cf0', '#a8d8ff'],
    rose:     ['#1f0719', '#451035', '#d6457f', '#f07a9c', '#a03a9c', '#ffc27a'],
    sunset:   ['#1a0830', '#46124f', '#f0605a', '#f58a4f', '#9a48d0', '#ffc46b'],
    midnight: ['#080a1c', '#151a3c', '#5560b0', '#8088c8', '#3f6a9c', '#d6d2f0'],
  };
  const NAME = {book: 'Цвет книги', amethyst: 'Аметист', emerald: 'Изумруд', azure: 'Лазурь', rose: 'Роза и золото', sunset: 'Закат', midnight: 'Полночь'};
  const swatch = n => { const c = PAL[n]; return `linear-gradient(135deg,${c[2] || 'var(--amb)'},${c[3]} 50%,${c[5]})`; };
  const AWAY = 30 * 60e3;   // сколько не заходить, чтобы цвет сменился и без закрытия вкладки
  const read = (s, k) => { try { return JSON.parse(s.getItem(k)); } catch { return null; } };
  const save = (s, k, v) => { try { s.setItem(k, JSON.stringify(v)); } catch {} };
  let sky;   // {pal — расцветка, t0 — начало движения (общее для страниц: облака не прыгают), seen — когда была на сайте}
  function choose(again) {   // again — «Случайный» нажали: другой цвет сразу
    sky = read(sessionStorage, 'sky');
    const pick = read(localStorage, 'skyPick');
    if (PAL[pick]) sky = {pal: pick, t0: sky?.t0 ?? Date.now() - Math.random() * 600e3};
    else if (again || !sky || !PAL[sky.pal] || Date.now() - sky.seen > AWAY) {
      const last = read(localStorage, 'skyLast'), names = Object.keys(PAL).filter(n => n !== last && n !== sky?.pal);
      sky = {pal: names[Math.floor(Math.random() * names.length)], t0: sky?.t0 ?? Date.now() - Math.random() * 600e3};
      save(localStorage, 'skyLast', sky.pal);
    }
    touch();
    // край за страницей и строка состояния телефона — в тон
    root.style.backgroundColor = PAL[sky.pal][0];
    root.style.setProperty('--sky-deep', PAL[sky.pal][1]);   // нижнее меню на телефоне (look.css)
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', PAL[sky.pal][0]);
    showMenu();
  }
  let menus = [];   // их два: в меню слева и в шапке (виден один)
  function showMenu() {   // отметить выбранное и подписать
    const pick = read(localStorage, 'skyPick'), random = !PAL[pick];
    for (const menu of menus) {
      menu.style.setProperty('--sw', swatch(sky.pal));
      menu.querySelectorAll('.sky-row button').forEach(b => b.setAttribute('aria-pressed', b.dataset.sky === (random ? 'random' : pick)));
      menu.querySelector('.sky-name').textContent = random ? `Случайный: ${NAME[sky.pal]}` : NAME[pick];
    }
  }
  function buildMenu(m, redraw) {
    const row = m.querySelector('.sky-row');
    for (const n of [...Object.keys(PAL), 'random']) {
      const b = document.createElement('button'), text = NAME[n] || 'Случайный — новый при каждом заходе';
      b.type = 'button'; b.dataset.sky = n; b.title = text; b.setAttribute('aria-label', text);
      if (n === 'random') {   // кубик
        b.style.setProperty('--sw', 'conic-gradient(#ffc6e2,#ffe08f,#a6ecd0,#b5dbff,#dacbff,#ffc6e2)');
        b.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><g fill="currentColor"><circle cx="9" cy="9" r="1.6"/><circle cx="15" cy="15" r="1.6"/><circle cx="12" cy="12" r="1.6"/></g></svg>';
      } else b.style.setProperty('--sw', swatch(n));
      b.onclick = () => { save(localStorage, 'skyPick', n === 'random' ? null : n); choose(n === 'random'); redraw(); };
      row.append(b);
    }
    menus.push(m); m.hidden = false; showMenu();
    document.addEventListener('click', e => { if (!m.contains(e.target)) m.open = false; });
    m.addEventListener('keydown', e => { if (e.key === 'Escape') { m.open = false; m.querySelector('summary').focus(); } });
  }
  const touch = () => { sky.seen = Date.now(); save(sessionStorage, 'sky', sky); };

  const FS = `#version 300 es
precision highp float; out vec4 o;
uniform vec2 R; uniform float T,S; uniform vec3 P[6];
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*ns(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
float stars(vec2 px,float cell,float dens,float size){vec2 q=px/cell,i=floor(q),f=fract(q)-.5;float r=h1(i+7.3);
 if(r>dens)return 0.;vec2 c=(vec2(h1(i+1.7),h1(i+9.1))-.5)*.7;float d=length(f-c)*cell;
 return smoothstep(size,0.,d)*(.55+.45*sin(T*(.5+r*9.)+r*300.));}
void main(){
 vec2 px=gl_FragCoord.xy, p=(px-.5*R)/max(R.y,R.x*.6);
 vec2 q=p*1.5+vec2(T*.008,-S*.8), w=vec2(fb(q+T*.018),fb(q+vec2(5.2,1.3)-T*.015));
 float f=fb(q+2.3*w), e=fb(q*2.2+w*1.5+8.);
 vec3 c=mix(P[0]*.75,P[1]*1.2,smoothstep(.2,.65,f));
 c+=P[2]*pow(smoothstep(.34,.66,f),1.3)*smoothstep(1.25,.15,length(p-vec2(-.4,.3)));
 c+=mix(P[3],P[4],smoothstep(.3,.7,w.y))*pow(smoothstep(.36,.64,w.x),1.3)*.62;
 c+=P[5]*pow(smoothstep(.42,.66,e)*smoothstep(.40,.62,f),1.4)*.55;
 c*=.72+.5*smoothstep(.25,.6,e);
 c+=vec3(1.,.96,.9)*(stars(px,46.,.32,1.4)*.55+stars(px+17.,105.,.34,2.1)*.85);
 c*=1.-.45*smoothstep(.38,.85,dot(c,vec3(.3,.59,.11)));   // не ярче, чем читается белый текст
 c+=(h1(px+fract(T)*61.)-.5)*.022;                         // зерно: без полос на переходах
 o=vec4(c,1.);}`;

  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', {antialias: false, alpha: false, powerPreference: 'low-power'});
  if (!gl) return;
  const pr = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}'], [gl.FRAGMENT_SHADER, FS]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s);
  }
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.warn('sky.js', gl.getProgramInfoLog(pr)); return; }
  gl.useProgram(pr);
  const U = Object.fromEntries(['R', 'T', 'S', 'P'].map(n => [n, gl.getUniformLocation(pr, n)]));

  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const dot = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  let amb = hex('#8f6cf0'), ambSeen = '', now = null, was = 0;
  function colors(style) {   // --amb и смена расцветки подъезжают плавно, по времени
    const c = style.getPropertyValue('--amb').trim();
    if (c && c !== ambSeen) { ambSeen = c; dot.fillStyle = c; dot.fillRect(0, 0, 1, 1); amb = [...dot.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255); }
    const to = PAL[sky.pal].flatMap(h => h ? hex(h) : amb), t = performance.now(), k = 1 - Math.exp((was - t) / 350); was = t;
    return now = now ? now.map((v, i) => v + (to[i] - v) * k) : to;
  }
  const size = () => { cv.width = innerWidth; cv.height = innerHeight; gl.viewport(0, 0, cv.width, cv.height); };
  function draw() {
    const style = getComputedStyle(root);
    gl.uniform2f(U.R, cv.width, cv.height); gl.uniform1f(U.T, (Date.now() - sky.t0) / 1000);
    gl.uniform1f(U.S, parseFloat(style.getPropertyValue('--sc')) || 0); gl.uniform3fv(U.P, colors(style));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const again = () => { if (still && !lost) { was = 0; draw(); } };   // без движения кадр рисуем сами
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let last = 0, lost = false;
  function tick(t) {   // ~25 кадров в секунду; в скрытой вкладке браузер сам не вызывает
    if (lost) return;
    if (t - last > 38) { last = t; draw(); }
    requestAnimationFrame(tick);
  }
  choose(); size(); draw();
  host.append(cv); host.classList.add('sky');
  if (still) setTimeout(() => { was = 0; draw(); }, 1500);   // цвет книги узнаётся чуть позже
  else requestAnimationFrame(tick);
  addEventListener('DOMContentLoaded', () => document.querySelectorAll('.sky-menu').forEach(m => buildMenu(m, again)));   // шапка ниже по странице
  addEventListener('resize', () => { if (!lost) { size(); draw(); } });
  // телефон забрал видеопамять — возвращаемся к прежнему фону
  cv.addEventListener('webglcontextlost', () => { lost = true; cv.remove(); host.classList.remove('sky'); menus.forEach(m => m.hidden = true); });
  // ушла — запоминаем когда; вернулась через полчаса и позже — новый цвет
  document.addEventListener('visibilitychange', () => { if (document.hidden) touch(); else { choose(); again(); } });
  addEventListener('pagehide', touch);
})();
