/* Minimal WebGL 1 plumbing: one Panel = a GL canvas for the geometry plus a 2D canvas on top for text.
   Everything in a panel is drawn inside the plot rectangle (viewport + scissor); margins hold the labels. */
(function (root) {
  "use strict";
  const FLAT_V = "attribute vec2 aP;attribute vec4 aC;uniform vec2 uSz;varying vec4 vC;void main(){vC=aC;gl_Position=vec4(aP/uSz*2.0-1.0,0.0,1.0);}";
  const FLAT_F = "precision mediump float;varying vec4 vC;void main(){gl_FragColor=vec4(vC.rgb*vC.a,vC.a);}";
  // the price paths are positioned on the GPU from (time, price): resizing or rescaling never rebuilds the buffer
  const PATH_V = "attribute vec3 aP;uniform vec4 uBox;varying float vI;varying float vT;" +
    "void main(){vI=aP.z;vT=aP.x/uBox.x;gl_Position=vec4(vT*2.0-1.0,(aP.y-uBox.y)/(uBox.z-uBox.y)*2.0-1.0,0.0,1.0);}";
  const PATH_F = "precision mediump float;uniform float uReveal;uniform vec4 uA;uniform vec4 uB;varying float vI;varying float vT;" +
    "void main(){if(vT>uReveal)discard;vec4 c=mix(uB,uA,vI);float a=c.a*mix(0.45,1.0,vT);gl_FragColor=vec4(c.rgb*a,a);}";

  function program(gl, vs, fs) {
    const mk = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  function niceTicks(lo, hi, n) {
    const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw) || 10 * mag;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12));
    return out;
  }

  class Panel {
    constructor(host, m) {
      this.host = host; this.m = m;
      this.cv = document.createElement("canvas");
      this.tx = document.createElement("canvas");
      host.append(this.cv, this.tx);
      const gl = (this.gl = this.cv.getContext("webgl", { antialias: false, depth: false, stencil: false, alpha: true, premultipliedAlpha: true }));
      if (!gl) throw new Error("WebGL is not available");
      this.flat = program(gl, FLAT_V, FLAT_F);
      this.pathProg = program(gl, PATH_V, PATH_F);
      this.vbo = gl.createBuffer();
      this.pbo = gl.createBuffer();
      this.ctx = this.tx.getContext("2d");
      this.v = [];
      this.dirty = true;
      new ResizeObserver(() => this.resize()).observe(host);
      this.resize();
    }
    resize() {
      const d = (this.dpr = Math.min(window.devicePixelRatio || 1, 2)), m = this.m;
      const w = this.host.clientWidth, h = this.host.clientHeight;
      this.cssW = w; this.cssH = h;
      this.cv.width = this.tx.width = Math.max(1, Math.round(w * d));
      this.cv.height = this.tx.height = Math.max(1, Math.round(h * d));
      this.vx = Math.round(m.l * d); this.vy = Math.round(m.b * d);
      this.vw = Math.max(1, Math.round((w - m.l - m.r) * d)); this.vh = Math.max(1, Math.round((h - m.t - m.b) * d));
      this.dirty = true;
    }
    begin(box) {
      const gl = this.gl;
      this.box = box;
      gl.viewport(0, 0, this.cv.width, this.cv.height);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.viewport(this.vx, this.vy, this.vw, this.vh);
      gl.scissor(this.vx, this.vy, this.vw, this.vh); gl.enable(gl.SCISSOR_TEST);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const c = this.ctx;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, this.cssW, this.cssH);
      this.v.length = 0;
    }
    // data -> device pixels inside the plot, and data -> css pixels in the whole panel (for labels)
    X(x) { return (x - this.box.x0) / (this.box.x1 - this.box.x0) * this.vw; }
    Y(y) { return (y - this.box.y0) / (this.box.y1 - this.box.y0) * this.vh; }
    sx(x) { return this.m.l + (x - this.box.x0) / (this.box.x1 - this.box.x0) * (this.cssW - this.m.l - this.m.r); }
    sy(y) { return this.cssH - this.m.b - (y - this.box.y0) / (this.box.y1 - this.box.y0) * (this.cssH - this.m.t - this.m.b); }

    quad(x0, y0, x1, y1, c) {
      const v = this.v;
      v.push(x0, y0, ...c, x1, y0, ...c, x0, y1, ...c, x1, y0, ...c, x1, y1, ...c, x0, y1, ...c);
    }
    ribbon(pts, w, c) { // polyline in device px, w device px wide
      const h = w / 2;
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
        const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len * h, ny = dx / len * h, v = this.v;
        v.push(ax + nx, ay + ny, ...c, ax - nx, ay - ny, ...c, bx + nx, by + ny, ...c,
          bx + nx, by + ny, ...c, ax - nx, ay - ny, ...c, bx - nx, by - ny, ...c);
      }
    }
    dashed(x0, y0, x1, y1, w, c, dash = 7) { // dash in css px
      const d = dash * this.dpr, len = Math.hypot(x1 - x0, y1 - y0), n = Math.floor(len / d);
      for (let i = 0; i < n; i += 2) {
        const a = i * d / len, b = Math.min((i + 1) * d / len, 1);
        this.ribbon([[x0 + (x1 - x0) * a, y0 + (y1 - y0) * a], [x0 + (x1 - x0) * b, y0 + (y1 - y0) * b]], w, c);
      }
    }
    flush() {
      if (!this.v.length) return;
      const gl = this.gl, p = this.flat;
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.v), gl.DYNAMIC_DRAW);
      const a = gl.getAttribLocation(p, "aP"), b = gl.getAttribLocation(p, "aC");
      gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(b); gl.vertexAttribPointer(b, 4, gl.FLOAT, false, 24, 8);
      gl.uniform2f(gl.getUniformLocation(p, "uSz"), this.vw, this.vh);
      gl.drawArrays(gl.TRIANGLES, 0, this.v.length / 6);
      gl.disableVertexAttribArray(b);
      this.v.length = 0;
    }
    setPaths(data) { // Float32Array of (t, price, itm) per vertex
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    }
    drawPaths(vertices, tMax, pMin, pMax, reveal, itm, otm) {
      const gl = this.gl, p = this.pathProg;
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pbo);
      const a = gl.getAttribLocation(p, "aP");
      gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 12, 0);
      gl.uniform4f(gl.getUniformLocation(p, "uBox"), tMax, pMin, pMax, 0);
      gl.uniform1f(gl.getUniformLocation(p, "uReveal"), reveal);
      gl.uniform4fv(gl.getUniformLocation(p, "uA"), itm);
      gl.uniform4fv(gl.getUniformLocation(p, "uB"), otm);
      gl.drawArrays(gl.LINES, 0, vertices);
    }
    text(str, x, y, o = {}) { // css px
      const c = this.ctx;
      c.font = o.font || "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      c.fillStyle = o.color || "#7c8798";
      c.textAlign = o.align || "left"; c.textBaseline = o.base || "alphabetic";
      c.fillText(str, x, y);
    }
  }

  root.Gfx = { Panel, niceTicks };
})(window);
