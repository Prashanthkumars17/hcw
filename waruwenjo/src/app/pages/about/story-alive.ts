/* eslint-disable */
// @ts-nocheck
// Story photo motion: gentle wind in the leaves and a quiet, breathing figure. The picture itself is
// unchanged; only the masked areas move (WebGL, with a plain-canvas fallback). Ported from the approved
// About Us design. Plays only while on screen and never under reduced motion.
const noop = () => undefined;

export function startStoryAlive(root: HTMLElement, rm: boolean, imgUrl: string, maskUrl: string): () => void {
  var stopped = false;
    var cv = root.querySelector('#aliveCanvas'), frame = root.querySelector('#storyFrame');
    if (!cv || !frame) return noop;
    var dbgOn = /motion-debug/.test(location.hash), dbgEl = null, frames = 0, mode = '';
    function dbg(msg) {
      if (!dbgOn) return;
      if (!dbgEl) { dbgEl = document.createElement('div'); dbgEl.style.cssText = 'position:absolute;left:12px;top:12px;z-index:9;max-width:90%;padding:6px 10px;border-radius:8px;background:rgba(255,248,220,.96);color:#4a3800;font:600 12px/1.4 system-ui,sans-serif'; frame.appendChild(dbgEl); }
      dbgEl.textContent = msg;
    }
    if (rm) { return noop; }
    var visible = true, started = 0, t0 = performance.now(), raf = 0, loop = null;
    function tick(now) {
      raf = 0; if (!visible || !loop) return;
      loop(now);
      if (!started) { started = 1; cv.classList.add('on'); }
      if (dbgOn && (++frames % 20 === 1)) dbg('motion RUNNING (' + mode + '): frame ' + frames);
      raf = requestAnimationFrame(tick);
    }
    function kick() { if (loop && visible && !raf) raf = requestAnimationFrame(tick); }
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; kick(); }, { threshold: 0.05 }).observe(frame);
    document.addEventListener('visibilitychange', function () { visible = !document.hidden; kick(); });

    // ---------- Method 1: WebGL ----------
    function setupGL(a, b) {
      var gl = null;
      try { gl = cv.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: false }); } catch (e) {}
      if (!gl) return false;
      var vs = 'attribute vec2 p; varying vec2 uv; void main(){ uv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }';
      var fs = 'precision mediump float; varying vec2 uv; uniform sampler2D img, msk; uniform float t;' +
        'void main(){ vec4 m = texture2D(msk, uv);' +
        ' float gust = .65 + .35*sin(t*.23) + .2*sin(t*.61+1.3);' +
        ' float sw = sin(t*.9 + uv.x*7.0 + uv.y*5.0)*.6 + sin(t*1.7 + uv.x*15.0 - uv.y*9.0)*.4;' +
        ' float sv = sin(t*1.1 + uv.x*11.0 + uv.y*13.0);' +
        ' vec2 o = vec2(sw*.0090, sv*.0032) * m.r * gust;' +
        ' o += vec2(sin(t*.35)*.0020, sin(t*1.15)*.0016) * m.g;' +
        ' o += vec2(sin(t*.42+.8)*.0034*max(0.,sin(t*.17)+.3), -abs(sin(t*.42+.8))*.0022*max(0.,sin(t*.17)+.3)) * m.b;' +
        ' gl_FragColor = vec4(texture2D(img, uv + o).rgb, 1.); }';
      function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; }
      var v = sh(gl.VERTEX_SHADER, vs), f = sh(gl.FRAGMENT_SHADER, fs); if (!v || !f) return false;
      var pr = gl.createProgram(); gl.attachShader(pr, v); gl.attachShader(pr, f); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false;
      gl.useProgram(pr);
      var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      var tU = gl.getUniformLocation(pr, 't');
      function tex(unit, image, name) {
        var tx = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tx);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.uniform1i(gl.getUniformLocation(pr, name), unit);
      }
      try { tex(0, a, 'img'); tex(1, b, 'msk'); } catch (e) { return false; }
      mode = 'WebGL';
      loop = function (now) { gl.uniform1f(tU, (now - t0) / 1000); gl.viewport(0, 0, cv.width, cv.height); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
      return true;
    }

    // ---------- Method 2: plain canvas (works where WebGL is unavailable) ----------
    function setup2D(a, b) {
      var W = cv.width, H = cv.height, ctx;
      try { ctx = cv.getContext('2d', { willReadFrequently: true }); } catch (e) {}
      if (!ctx) return false;
      ctx.drawImage(a, 0, 0, W, H);
      var mc = document.createElement('canvas'); mc.width = W; mc.height = H;
      var mx = mc.getContext('2d', { willReadFrequently: true }); mx.drawImage(b, 0, 0, W, H);
      var md, bx0 = W, by0 = H, bx1 = 0, by1 = 0, x, y, i;
      try { md = mx.getImageData(0, 0, W, H).data; } catch (e) { return false; }
      for (y = 0; y < H; y++) for (x = 0; x < W; x++) { i = (y * W + x) * 4; if (md[i] > 3 || md[i + 1] > 3 || md[i + 2] > 3) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; } }
      bx0 = Math.max(0, bx0 - 24); by0 = Math.max(0, by0 - 24); bx1 = Math.min(W - 1, bx1 + 24); by1 = Math.min(H - 1, by1 + 24);
      var bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
      var src = ctx.getImageData(bx0, by0, bw, bh), sd = src.data, out = ctx.createImageData(bw, bh), od = out.data;
      od.set(sd);
      var act = [], mr = [], mg = [], mb = [];
      for (y = 0; y < bh; y++) for (x = 0; x < bw; x++) {
        i = ((y + by0) * W + (x + bx0)) * 4;
        if (md[i] > 3 || md[i + 1] > 3 || md[i + 2] > 3) { act.push(y * bw + x); mr.push(md[i] / 255); mg.push(md[i + 1] / 255); mb.push(md[i + 2] / 255); }
      }
      md = null;
      var n = act.length, last = 0;
      mode = '2D';
      loop = function (now) {
        if (now - last < 40) return; last = now;
        var t = (now - t0) / 1000, k, p, px, py, u, v, o_x, o_y, sx, sy, x0, y0, fx, fy, q, c, gust = .65 + .35 * Math.sin(t * .23) + .2 * Math.sin(t * .61 + 1.3);
        var nod = Math.max(0, Math.sin(t * .17) + .3), hs = Math.sin(t * .42 + .8);
        for (k = 0; k < n; k++) {
          p = act[k]; px = p % bw; py = (p - px) / bw; u = (px + bx0) / W; v = (py + by0) / H;
          o_x = 0; o_y = 0;
          if (mr[k] > 0) {
            o_x = (Math.sin(t * .9 + u * 7 + v * 5) * .6 + Math.sin(t * 1.7 + u * 15 - v * 9) * .4) * .0090 * mr[k] * gust;
            o_y = Math.sin(t * 1.1 + u * 11 + v * 13) * .0032 * mr[k] * gust;
          }
          if (mg[k] > 0) { o_x += Math.sin(t * .35) * .0020 * mg[k]; o_y += Math.sin(t * 1.15) * .0016 * mg[k]; }
          if (mb[k] > 0) { o_x += hs * .0034 * nod * mb[k]; o_y += -Math.abs(hs) * .0022 * nod * mb[k]; }
          sx = px + o_x * W; sy = py + o_y * H;
          if (sx < 0) sx = 0; else if (sx > bw - 1.001) sx = bw - 1.001;
          if (sy < 0) sy = 0; else if (sy > bh - 1.001) sy = bh - 1.001;
          x0 = sx | 0; y0 = sy | 0; fx = sx - x0; fy = sy - y0; q = (y0 * bw + x0) * 4; c = p * 4;
          od[c]     = (sd[q] * (1 - fx) + sd[q + 4] * fx) * (1 - fy) + (sd[q + bw * 4] * (1 - fx) + sd[q + bw * 4 + 4] * fx) * fy;
          od[c + 1] = (sd[q + 1] * (1 - fx) + sd[q + 5] * fx) * (1 - fy) + (sd[q + bw * 4 + 1] * (1 - fx) + sd[q + bw * 4 + 5] * fx) * fy;
          od[c + 2] = (sd[q + 2] * (1 - fx) + sd[q + 6] * fx) * (1 - fy) + (sd[q + bw * 4 + 2] * (1 - fx) + sd[q + bw * 4 + 6] * fx) * fy;
        }
        ctx.putImageData(out, bx0, by0);
      };
      return true;
    }

    var a = new Image(), b = new Image(), loaded = 0;
    function ready() {
      if (++loaded < 2) return;
      var ok = false;
      try { ok = setupGL(a, b); } catch (e) { ok = false; }
      if (!ok) {
        // a failed WebGL attempt can leave the canvas unusable for 2D, so use a fresh canvas element
        var nc = cv.cloneNode(false); nc.id = 'aliveCanvas'; cv.parentNode.replaceChild(nc, cv); cv = nc;
        try { ok = setup2D(a, b); } catch (e) { ok = false; }
      }
      if (!ok) { dbg('motion OFF: neither WebGL nor canvas drawing worked.'); return; }
      kick();
    }
    a.onload = ready; b.onload = ready; a.onerror = b.onerror = function () { dbg('motion OFF: texture image failed to load.'); };
  a.src = imgUrl;
  b.src = maskUrl;
  return () => { stopped = true; try { cancelAnimationFrame(raf); } catch (e) {} };
}
