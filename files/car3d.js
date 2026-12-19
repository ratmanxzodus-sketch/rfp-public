/* RoadFusion Pulse 4.1 — véhicule 3D sur la carte (couche WebGL personnalisée de MapLibre, sans dépendance).
 * Un SUV compact stylisé (silhouette générique, ni logo ni design de marque) est dessiné à la position GPS, orienté selon
 * le cap, avec ombrage directionnel. Il partage le tampon de profondeur de la carte (bâtiments, relief) et garde une taille
 * lisible à l'écran quel que soit le zoom.
 */
(function (root) {
  'use strict';

  /* ---------- géométrie (mètres ; repère : x = droite, y = arrière, z = haut ; l'avant pointe vers −y) ---------- */
  function hex(c) { const n = parseInt(c.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
  function build(bodyColor) {
    const P = [], N = [], C = [];
    const tri = (a, b, c, col) => {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map((x) => x / l);
      for (const p of [a, b, c]) { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); C.push(col[0], col[1], col[2]); }
    };
    const quad = (a, b, c, d, col) => { tri(a, b, c, col); tri(a, c, d, col); };
    /** Prisme : base rectangulaire (x0..x1, y0..y1) à z0, sommet rétréci de (tf avant, tr arrière, ts côtés) à z1. */
    const prism = (x0, x1, y0, y1, z0, z1, col, tf, tr, ts, topCol) => {
      tf = tf || 0; tr = tr || 0; ts = ts || 0;
      const b = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]];
      const t = [[x0 + ts, y0 + tf, z1], [x1 - ts, y0 + tf, z1], [x1 - ts, y1 - tr, z1], [x0 + ts, y1 - tr, z1]];
      quad(t[0], t[1], t[2], t[3], topCol || col);              // dessus
      quad(b[0], b[3], b[2], b[1], col);                        // dessous
      quad(b[0], b[1], t[1], t[0], col);                        // avant (y0)
      quad(b[2], b[3], t[3], t[2], col);                        // arrière (y1)
      quad(b[1], b[2], t[2], t[1], col);                        // droite
      quad(b[3], b[0], t[0], t[3], col);                        // gauche
    };
    const body = hex(bodyColor || '#2f7cf6'), dark = [0.07, 0.08, 0.1], glass = [0.13, 0.18, 0.26], tyre = [0.05, 0.05, 0.06];
    const L = 4.3, W = 1.8, y0 = -L / 2, y1 = L / 2;
    // carrosserie : bas de caisse, caisse, capot plongeant
    prism(-W / 2, W / 2, y0 + 0.05, y1, 0.28, 0.55, dark);
    prism(-W / 2, W / 2, y0, y1, 0.55, 1.05, body, 0.35, 0.08, 0.03);
    // habitacle (vitres) et pavillon
    prism(-W / 2 + 0.1, W / 2 - 0.1, y0 + 1.25, y1 - 0.35, 1.05, 1.5, glass, 0.55, 0.3, 0.12);
    prism(-W / 2 + 0.24, W / 2 - 0.24, y0 + 1.82, y1 - 0.67, 1.5, 1.58, body);
    // barres de toit
    prism(-W / 2 + 0.26, -W / 2 + 0.34, y0 + 1.9, y1 - 0.75, 1.58, 1.64, dark);
    prism(W / 2 - 0.34, W / 2 - 0.26, y0 + 1.9, y1 - 0.75, 1.58, 1.64, dark);
    // feux avant (blancs) et arrière (rouges)
    prism(-W / 2 + 0.08, -0.25, y0 - 0.01, y0 + 0.05, 0.82, 0.92, [1, 1, 0.92]);
    prism(0.25, W / 2 - 0.08, y0 - 0.01, y0 + 0.05, 0.82, 0.92, [1, 1, 0.92]);
    prism(-W / 2 + 0.05, W / 2 - 0.05, y1 - 0.05, y1 + 0.01, 0.86, 0.95, [0.85, 0.05, 0.08]);
    // roues (octogones extrudés)
    const wheel = (cx, cy) => {
      const r = 0.36, hw = 0.24, n = 8, pts = [];
      for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; pts.push([cy + Math.cos(a) * r, 0.36 + Math.sin(a) * r]); }
      const xa = cx - hw / 2, xb = cx + hw / 2;
      for (let k = 0; k < n; k++) {
        const p = pts[k], q = pts[(k + 1) % n];
        quad([xa, p[0], p[1]], [xa, q[0], q[1]], [xb, q[0], q[1]], [xb, p[0], p[1]], tyre);
        tri([xb, cy, 0.36], [xb, p[0], p[1]], [xb, q[0], q[1]], [0.55, 0.57, 0.6]);
        tri([xa, cy, 0.36], [xa, q[0], q[1]], [xa, p[0], p[1]], [0.55, 0.57, 0.6]);
      }
    };
    wheel(-W / 2 + 0.1, y0 + 0.85); wheel(W / 2 - 0.1, y0 + 0.85); wheel(-W / 2 + 0.1, y1 - 0.75); wheel(W / 2 - 0.1, y1 - 0.75);
    return { pos: new Float32Array(P), nrm: new Float32Array(N), col: new Float32Array(C), n: P.length / 3 };
  }

  /* ---------- matrices 4×4 (colonne majeure) ---------- */
  function mul(a, b) {
    const o = new Float64Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
    return o;
  }
  function model(x, y, z, scale, headingRad) {
    const c = Math.cos(headingRad), s = Math.sin(headingRad);
    // translation · échelle · rotation autour de z (cap horaire depuis le nord ; repère mercator : y vers le sud)
    return new Float64Array([c * scale, s * scale, 0, 0, -s * scale, c * scale, 0, 0, 0, 0, scale, 0, x, y, z, 1]);
  }

  const VS = `attribute vec3 a_pos; attribute vec3 a_nrm; attribute vec3 a_col;
    uniform mat4 u_matrix; uniform float u_rot; varying vec3 v_col;
    void main(){
      float c = cos(u_rot), s = sin(u_rot);
      vec3 n = vec3(c*a_nrm.x - s*a_nrm.y, s*a_nrm.x + c*a_nrm.y, a_nrm.z);
      vec3 L = normalize(vec3(-0.35, 0.45, 0.82));
      float d = abs(dot(n, L));
      v_col = a_col * (0.42 + 0.62 * d);
      gl_Position = u_matrix * vec4(a_pos, 1.0);
    }`;
  const FS = `precision mediump float; varying vec3 v_col; void main(){ gl_FragColor = vec4(v_col, 1.0); }`;

  const Car3D = {
    id: 'rf-car3d', visible: false, color: '#2f7cf6', pos: null,
    layer(mapView) {
      const self = this;
      return {
        id: self.id, type: 'custom', renderingMode: '3d',
        onAdd(map, gl) {
          self.map = map; self.gl = gl;
          const sh = (t, src) => { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); return x; };
          const p = self.prog = gl.createProgram();
          gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
          self.loc = { pos: gl.getAttribLocation(p, 'a_pos'), nrm: gl.getAttribLocation(p, 'a_nrm'), col: gl.getAttribLocation(p, 'a_col'), m: gl.getUniformLocation(p, 'u_matrix'), rot: gl.getUniformLocation(p, 'u_rot') };
          self.upload();
        },
        onRemove() { self.prog = null; },
        render(gl, args) {
          const d = mapView._disp;
          if (!self.visible || !self.prog || !d) return;
          const mainMatrix = args && args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args;
          let elev = 0;
          try { if (map().getTerrain && map().getTerrain()) elev = map().queryTerrainElevation([d.lon, d.lat]) || 0; } catch (e) { /* sans relief */ }
          const mc = root.maplibregl.MercatorCoordinate.fromLngLat([d.lon, d.lat], elev);
          const z = map().getZoom();
          const k = Math.max(1.5, Math.min(40, Math.pow(2, 17 - z) * 4.2));          // taille constante à l'écran (~50 px de long)
          const rot = (d.heading || 0) * Math.PI / 180;
          const mvp = mul(Float64Array.from(mainMatrix), model(mc.x, mc.y, mc.z, mc.meterInMercatorCoordinateUnits() * k, rot));
          gl.useProgram(self.prog);
          gl.uniformMatrix4fv(self.loc.m, false, new Float32Array(mvp));
          gl.uniform1f(self.loc.rot, rot);
          const bind = (buf, loc) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0); };
          bind(self.bPos, self.loc.pos); bind(self.bNrm, self.loc.nrm); bind(self.bCol, self.loc.col);
          gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
          gl.disable(gl.BLEND);
          gl.drawArrays(gl.TRIANGLES, 0, self.geo.n);
          [self.loc.pos, self.loc.nrm, self.loc.col].forEach((l) => gl.disableVertexAttribArray(l));
        },
      };
      function map() { return self.map; }
    },
    upload() {
      const gl = this.gl; if (!gl) return;
      this.geo = build(this.color);
      const mk = (arr) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW); return b; };
      this.bPos = mk(this.geo.pos); this.bNrm = mk(this.geo.nrm); this.bCol = mk(this.geo.col);
    },
    setColor(c) { this.color = c; this.upload(); if (this.map) this.map.triggerRepaint(); },
    show(on) { this.visible = !!on; if (this.map) this.map.triggerRepaint(); },
    build,
  };
  root.Car3D = Car3D;
  if (typeof module !== 'undefined' && module.exports) module.exports = Car3D;
})(typeof window !== 'undefined' ? window : globalThis);
