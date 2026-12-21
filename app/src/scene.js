// The animated background scene, drawn on the graphics card (WebGL).
//
// "clawd-snow-day" is a translation of the live scene in the Clawd Snow Day theme for the Claude
// Code desktop app (shader.ts), by ClaudeFolio, used under its MIT licence:
//   Copyright (c) 2026 ClaudeFolio. Permission is hereby granted, free of charge, to any person
//   obtaining a copy of this software ... (full text in the theme's LICENSE file).
// Clawd is Anthropic's mascot; this is an unofficial fan theme, not made by or affiliated with Anthropic.
//
// Three Clawds in knit hats on a winter night: one sleds down a hill, one waves beside a snowman,
// one skates on a frozen pond. A log cabin with firelit windows, roof lights and chimney smoke,
// snowy pines, hills, a moon, twinkling stars and falling snow. Moving the mouse stirs up snow and
// warms the windows; a click makes the Clawd by the snowman throw a snowball while all three jump.
//
// Kept light: at most 30 frames a second, and the browser pauses it when the window is hidden.

const SCENES = {};

SCENES['clawd-snow-day'] = `#version 300 es
precision highp float;

uniform vec2 uSize;
uniform float uTime;
uniform vec2 uPointer;
uniform float uHere;
uniform float uDown;
uniform float uAge;
out vec4 outColor;

const float ROWS = 160.0;
const float GROUND = 40.0;
const float HILL_AT = 0.2;
const float MOON_AT = 0.3;
const float POND_AT = 0.52;
const float SNOWMAN_AT = 0.655;
const float BUDDY_AT = 0.757;
const float CABIN_AT = 0.875;

float gx;
float gy;
float cols;
float hill;
vec3 col;

float hash(float x, float y) {
  float a = fract(x * 0.1031);
  float b = fract(y * 0.1031);
  float d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
  return fract((a + b + 2.0 * d) * (a + d));
}

float rise(float at, float h) {
  return GROUND + floor(2.0 * sin(at / 17.0) + 1.5 * sin(at / 7.0 + 2.0) + 30.0 * exp(-((at - h) * (at - h)) / 1150.0));
}

float sq(float v) { return v * v; }

void put(bool on, vec3 c) { if (on) col = c; }

bool box(float x0, float y0, float x1, float y1) {
  return gx >= x0 && gx < x1 && gy >= y0 && gy < y1;
}

void pine(float at, float tall, float halfW) {
  float foot = rise(at, hill);
  float up = gy - foot - 3.0;
  float tier = fract(up / 7.0);
  float wide = halfW * (1.0 - up / (tall - 3.0)) + (tier < 0.5 ? 1.6 : 0.0);
  float off = abs(gx - at + 0.5);
  put(box(at - 1.0, foot - 1.0, at + 1.0, foot + 3.0), vec3(0.3, 0.19, 0.13));
  put(up >= 0.0 && up < tall - 3.0 && off < wide, vec3(0.07, 0.24, 0.19));
  put(up >= 0.0 && up < tall - 3.0 && off < wide && tier >= 0.58 && off > wide - 3.2 - halfW * 0.25, vec3(0.92, 0.95, 1.0));
  put(up >= tall - 5.0 && up < tall - 3.0 && off < 1.2, vec3(0.92, 0.95, 1.0));
}

// Everything that holds still.
vec3 yard() {
  float mx = floor(cols * MOON_AT);

  float band = floor((gy - 60.0) / 13.0);
  col = vec3(0.035 + 0.011 * (8.0 - band), 0.055 + 0.019 * (8.0 - band), 0.16 + 0.03 * (8.0 - band));
  float moon = sq(gx - mx) + sq(gy - 132.0);
  put(moon < 104.0, vec3(0.96, 0.96, 0.86));
  put(moon < 104.0 && (sq(gx - mx + 3.0) + sq(gy - 135.0) < 6.0 || sq(gx - mx - 4.0) + sq(gy - 128.0) < 4.0 || sq(gx - mx - 1.0) + sq(gy - 137.0) < 2.0), vec3(0.8, 0.82, 0.78));

  float far = 100.0 - 42.0 * abs(fract(gx / 170.0 + 0.2) - 0.5) - 10.0 * abs(fract(gx / 47.0 + 0.4) - 0.5);
  put(gy < far, vec3(0.3, 0.38, 0.58));
  put(gy < far && gy > far - 3.0, vec3(0.5, 0.58, 0.78));
  float ridge = 84.0 - 34.0 * abs(fract(gx / 120.0 + 0.7) - 0.5) - 6.0 * abs(fract(gx / 29.0) - 0.5);
  put(gy < ridge, vec3(0.44, 0.52, 0.72));
  put(gy < ridge && gy > ridge - 3.0, vec3(0.68, 0.75, 0.9));
  float plot = floor(gx / 11.0);
  float tip = 54.0 + 9.0 + floor(13.0 * hash(plot, 21.0));
  float firWide = tip - gy + (fract((gy - 54.0) / 4.0) < 0.5 ? 1.5 : 0.0);
  float firOff = abs(fract(gx / 11.0) * 11.0 - 5.0) * 2.2;
  bool isFir = gy >= 50.0 && gy < tip && firOff < firWide;
  put(isFir, vec3(0.06, 0.15, 0.19));
  put(isFir && fract((gy - 54.0) / 4.0) >= 0.5 && firOff > firWide - 2.6, vec3(0.72, 0.8, 0.93));

  float top = rise(gx, hill);
  put(gy < top, vec3(0.8, 0.86, 0.96));
  put(gy < top && gy >= top - 2.0, vec3(0.97, 0.98, 1.0));
  put(gy < top - 12.0, vec3(0.7, 0.77, 0.92));
  put(gy < top - 3.0 && hash(gx + 3.0, gy + 9.0) > 0.94, vec3(0.66, 0.74, 0.9));

  float pond = floor(cols * POND_AT);
  float px2 = (gx - pond) / 30.0;
  float py2 = (gy - 18.0) / 6.0;
  float ice = px2 * px2 + py2 * py2;
  put(ice < 1.0, vec3(0.5, 0.68, 0.86));
  put(ice < 0.78, vec3(0.62, 0.79, 0.93));
  put(ice < 0.7 && fract((gx + gy * 3.0) / 13.0) < 0.16 && hash(floor(gx / 5.0), gy) > 0.5, vec3(0.8, 0.91, 0.98));

  pine(floor(cols * 0.065), 62.0, 15.0);
  pine(floor(cols * 0.385), 40.0, 10.0);
  pine(floor(cols * 0.975), 70.0, 16.0);

  float sm = floor(cols * SNOWMAN_AT);
  float sf = rise(sm, hill);
  float dx = gx - sm + 0.5;
  bool snowman = dx * dx + sq(gy - sf - 6.0) < 56.0 || dx * dx + sq(gy - sf - 16.0) < 31.0 || dx * dx + sq(gy - sf - 24.0) < 15.0;
  put(abs(gy - sf - 19.0 - abs(dx) * 0.55) < 0.7 && abs(dx) > 4.0 && abs(dx) < 13.0, vec3(0.36, 0.24, 0.16));
  put(snowman, vec3(0.95, 0.97, 1.0));
  put(snowman && dx > 2.0 + (gy - sf) * 0.02, vec3(0.78, 0.84, 0.95));
  put(box(sm - 4.0, sf + 20.0, sm + 4.0, sf + 22.0) || box(sm + 2.0, sf + 16.0, sm + 4.0, sf + 20.0), vec3(0.84, 0.2, 0.22));
  put(box(sm - 2.0, sf + 25.0, sm - 1.0, sf + 26.0) || box(sm + 1.0, sf + 25.0, sm + 2.0, sf + 26.0) || box(sm - 1.0, sf + 16.0, sm, sf + 17.0) || box(sm - 1.0, sf + 12.0, sm, sf + 13.0), vec3(0.08, 0.07, 0.1));
  put(box(sm, sf + 23.0, sm + 4.0, sf + 24.0), vec3(0.95, 0.52, 0.16));
  put(box(sm - 5.0, sf + 27.0, sm + 5.0, sf + 28.0) || box(sm - 3.0, sf + 28.0, sm + 3.0, sf + 33.0), vec3(0.1, 0.09, 0.14));
  put(box(sm - 3.0, sf + 28.0, sm + 3.0, sf + 29.0), vec3(0.84, 0.2, 0.22));

  float cab = floor(cols * CABIN_AT);
  float cf = rise(cab, hill) - 1.0;
  float cu = gy - cf;
  float roofWide = 22.0 - (cu - 20.0) * 1.5;
  float cOff = abs(gx - cab + 0.5);
  put(box(cab + 8.0, cf + 26.0, cab + 13.0, cf + 38.0), vec3(0.46, 0.24, 0.2));
  put(box(cab + 7.0, cf + 37.0, cab + 14.0, cf + 39.0), vec3(0.95, 0.97, 1.0));
  put(box(cab - 17.0, cf, cab + 17.0, cf + 20.0), vec3(0.38, 0.24, 0.16));
  put(box(cab - 17.0, cf, cab + 17.0, cf + 20.0) && fract(cu / 4.0) < 0.26, vec3(0.28, 0.17, 0.12));
  put(cu >= 20.0 && cu < 34.0 && cOff < roofWide, vec3(0.3, 0.17, 0.15));
  put(cu >= 20.0 && cu < 35.0 && cOff < roofWide + 1.0 && cOff > roofWide - 4.5, vec3(0.95, 0.97, 1.0));
  put(box(cab - 3.0, cf, cab + 3.0, cf + 12.0), vec3(0.2, 0.12, 0.09));
  put(box(cab - 2.0, cf + 7.0, cab + 2.0, cf + 11.0), vec3(0.1, 0.36, 0.2));
  put(box(cab - 1.0, cf + 8.0, cab + 1.0, cf + 10.0), vec3(0.84, 0.2, 0.22));
  put(box(cab - 14.0, cf + 7.0, cab - 7.0, cf + 15.0) || box(cab + 7.0, cf + 7.0, cab + 14.0, cf + 15.0), vec3(0.2, 0.12, 0.09));
  bool pane = box(cab - 13.0, cf + 8.0, cab - 8.0, cf + 14.0) || box(cab + 8.0, cf + 8.0, cab + 13.0, cf + 14.0);
  put(pane, vec3(1.0, 0.8, 0.4));
  put(pane && (cOff == 10.5 || cu == 11.0), vec3(0.2, 0.12, 0.09));
  put(box(cab - 19.0, cf - 1.0, cab + 19.0, cf + 1.0) && hash(gx, 4.0) > 0.3, vec3(0.97, 0.98, 1.0));

  return col;
}

// One Clawd, drawn around the middle of its feet at twice the size of the grid.
void clawd(float ox, float oy, vec3 hat, float wave, float scarf) {
  float cx = floor(ox / 2.0);
  float cy = floor(oy / 2.0);
  if (cx >= -8.0 && cx < 8.0 && cy >= 0.0 && cy < 13.0) {
    bool isBody = cy >= 2.0 && cy < 8.0 && cx >= -5.0 && cx < 5.0;
    float armAt = wave > 0.5 ? 6.0 : 4.0;
    bool isArm = (cy == armAt || cy == armAt + 1.0) && cx >= -7.0 && cx < 7.0;
    put(cy < 2.0 && (cx == -4.0 || cx == -2.0 || cx == 1.0 || cx == 3.0), vec3(0.77, 0.39, 0.25));
    put(isBody || isArm, vec3(0.85, 0.47, 0.34));
    put(isBody && (cy == 5.0 || cy == 6.0) && (cx == -3.0 || cx == 2.0), vec3(0.08, 0.06, 0.12));
    put(scarf > 0.5 && ((cy == 3.0 && cx >= -5.0 && cx < 5.0) || (cx >= 2.0 && cx < 4.0 && cy >= 1.0 && cy < 3.0)), vec3(0.86, 0.2, 0.24));
    put(cy >= 8.0 && cy < 11.0 && cx >= -5.0 && cx < 5.0 && (cy < 10.0 || abs(cx + 0.5) < 4.0), hat);
    put(cy == 8.0 && cx >= -5.0 && cx < 5.0, hat * 0.72);
    put(cy >= 11.0 && cx >= -1.0 && cx < 1.0, vec3(0.96, 0.97, 1.0));
  }
}

void main() {
  vec2 point = gl_FragCoord.xy;
  float px = uSize.y / ROWS;
  gx = floor(point.x / px);
  gy = floor(point.y / px);
  cols = uSize.x / px;
  hill = floor(cols * HILL_AT);
  float time = uTime;
  float mx = floor(cols * MOON_AT);
  float cab = floor(cols * CABIN_AT);
  float cf = rise(cab, hill) - 1.0;

  vec3 still = yard();
  col = still;

  // The mouse: stirs up a flurry and warms the windows; a click throws a snowball and everyone jumps.
  float buddy = floor(cols * BUDDY_AT);
  float bf = rise(buddy, hill);
  float pdx = (point.x - uPointer.x) / px;
  float pdy = (point.y - uPointer.y) / px;
  float near = uHere * max(1.0 - (pdx * pdx + pdy * pdy) / 1600.0, 0.0);
  float cheer = uDown * max(1.0 - uAge / 1.4, 0.0);
  float flown = uAge;
  float ballX = buddy - 17.0 - floor(110.0 * flown);
  float ballY = bf + 16.0 + floor(70.0 * flown - 80.0 * flown * flown);
  bool isBall = uDown > 0.5 && flown < 1.05 && gx >= ballX && gx < ballX + 3.0 && gy >= ballY && gy < ballY + 3.0;

  // Stars twinkle, high in the sky and clear of the moon.
  float star = hash(gx + 11.0, gy + 5.0);
  float mdx = gx - mx;
  float mdy = gy - 132.0;
  float twinkle = 0.55 + 0.45 * sin(time * (1.0 + 3.0 * fract(star * 61.0)) + star * 900.0);
  if (star > 0.9938 && gy > 104.0 && mdx * mdx + mdy * mdy > 150.0) col += vec3(0.75, 0.78, 0.8) * twinkle;

  // The windows flicker like firelight, and coloured lights along the roof take turns.
  float flicker = 0.84 + 0.1 * sin(time * 7.3) + 0.06 * sin(time * 13.1) + 0.3 * near;
  if (still.x > 0.98 && still.z < 0.5 && gy < cf + 15.0) col = vec3(min(flicker, 1.0), 0.8 * flicker, 0.4 * flicker);
  float cu = gy - cf;
  float edge = 22.0 - (cu - 20.0) * 1.5;
  float bulb = floor((cu - 20.0) / 3.0) + (gx < cab ? 0.0 : 7.0);
  bool isBulb = cu >= 20.0 && cu < 34.0 && fract((cu - 20.0) / 3.0) < 0.34 && abs(abs(gx - cab + 0.5) - edge) < 1.1;
  float hue = floor(fract(bulb * 0.37 + floor(time * 0.8) * 0.25) * 4.0);
  vec3 bulbColour = hue < 1.0 ? vec3(1.0, 0.28, 0.3) : hue < 2.0 ? vec3(0.3, 0.95, 0.4) : hue < 3.0 ? vec3(0.35, 0.6, 1.0) : vec3(1.0, 0.85, 0.3);
  put(isBulb, bulbColour);

  // Smoke from the chimney: three puffs, rising and growing.
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float puff = fract(time * 0.11 + fk / 3.0);
    float sx = gx - cab - 10.0 - floor(9.0 * puff * puff + 1.5 * sin(puff * 8.0 + fk));
    float sy = gy - cf - 40.0 - floor(puff * 34.0);
    float big = 2.5 + 16.0 * puff;
    if (sx * sx + sy * sy < big && (puff < 0.6 || fract((gx + gy) / 2.0) < 0.5)) col += (vec3(0.62, 0.66, 0.76) - col) * 0.55;
  }

  float hop = cheer > 0.05 ? floor(3.0 * abs(sin(time * 9.0))) : 0.0;

  // The skater, up and down the pond.
  float pond = floor(cols * POND_AT);
  float skater = pond + floor(20.0 * sin(time * 0.55));
  put(box(skater - 9.0, 19.0 + hop, skater - 3.0, 20.0 + hop) || box(skater + 1.0, 19.0 + hop, skater + 9.0, 20.0 + hop), vec3(0.75, 0.8, 0.88));
  clawd(gx - skater, gy - 20.0 - hop, vec3(0.62, 0.42, 0.9), 0.0, 0.0);

  // The Clawd by the snowman: waves every few seconds, and throws when you click.
  float waving = fract(time / 5.0) < 0.36 && fract(time * 2.4) < 0.5 ? 1.0 : 0.0;
  clawd(gx - buddy, gy - bf - hop, vec3(0.16, 0.7, 0.68), max(waving, cheer > 0.5 ? 1.0 : 0.0), 1.0);
  put(isBall, vec3(0.97, 0.98, 1.0));

  // The sledder: down the hill and across the yard, a rest, then back at the top.
  float run = fract(time / 10.0);
  float t = run / 0.72;
  float gone = run < 0.72 ? t * t * (0.4 + 0.6 * t) * 128.0 : run < 0.86 ? 128.0 : 0.0;
  float sled = hill + 2.0 + floor(gone);
  float seat = rise(sled, hill) + hop;
  put(box(sled - 15.0, seat, sled + 15.0, seat + 1.0) || box(sled + 14.0, seat, sled + 17.0, seat + 3.0), vec3(0.55, 0.36, 0.22));
  put(box(sled - 14.0, seat + 1.0, sled + 14.0, seat + 4.0), vec3(0.86, 0.2, 0.22));
  clawd(gx - sled, gy - seat - 3.0, vec3(0.95, 0.75, 0.2), run < 0.72 && run > 0.04 ? 1.0 : 0.0, 1.0);
  bool spray = run < 0.72 && run > 0.05 && gx < sled - 15.0 && gx > sled - 32.0 && gy >= seat && gy < seat + 8.0 && hash(gx + floor(time * 20.0), gy) > 0.72 - (gx - sled + 32.0) * 0.016;
  put(spray, vec3(0.97, 0.98, 1.0));

  // Falling snow: a far layer, small and slow, and a near one, with more of it round the mouse.
  float farFall = gy + time * 9.0;
  float farRow = floor(farFall / 13.0);
  float farShift = gx + 2.0 * sin(time * 0.5 + farRow);
  float farCol = floor(farShift / 9.0);
  float farFlake = hash(farCol + 31.0, farRow + 7.0);
  bool isFar = farFlake > 0.58 - 0.4 * near && floor(fract(farFlake * 17.1) * 9.0) == floor(farShift) - farCol * 9.0 && floor(fract(farFlake * 53.7) * 13.0) == floor(farFall) - farRow * 13.0;
  if (isFar) col += (vec3(0.86, 0.9, 1.0) - col) * 0.6;
  float nearFall = gy + time * 17.0;
  float nearRow = floor(nearFall / 19.0);
  float sway = 3.0 * sin(time * 0.7 + nearRow * 1.3);
  float nearCol = floor((gx + sway) / 15.0);
  float nearFlake = hash(nearCol + 5.0, nearRow + 61.0);
  float fx = floor(gx + sway) - nearCol * 15.0 - floor(fract(nearFlake * 29.3) * 13.0);
  float fy = floor(nearFall) - nearRow * 19.0 - floor(fract(nearFlake * 71.9) * 17.0);
  put(nearFlake > 0.6 - 0.45 * near && fx >= 0.0 && fx < 2.0 && fy >= 0.0 && fy < 2.0, vec3(0.97, 0.98, 1.0));

  // Window light on the snow, the moon's halo, and the corners fall away a little.
  float wx = gx - cab;
  float wy = gy - cf - 6.0;
  float warm = still.z > 0.9 && still.x > 0.6 ? 0.2 * flicker * max(1.0 - (wx * wx + wy * wy * 3.0) / 1100.0, 0.0) : 0.0;
  float halo = 0.14 / (1.0 + (mdx * mdx + mdy * mdy) / 300.0);
  float ex = point.x / uSize.x - 0.5;
  float ey = point.y / uSize.y - 0.5;
  float frame = 1.0 - 0.5 * (ex * ex + ey * ey);
  outColor = vec4(
    min(col.r + halo * 0.8 + warm * 0.3, 1.0) * frame,
    min(col.g + halo * 0.85 - warm * 0.05, 1.0) * frame,
    min(col.b + halo - warm * 0.5, 1.0) * frame,
    1.0);
}
`;

// Starts the scene. Returns false if this scene or the graphics card isn't available,
// so the caller can fall back to plain snow.
window.startScene = function startScene(name) {
  const source = SCENES[name];
  const canvas = document.getElementById('scene');
  const gl = source && canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) return false;

  function compile(type, text) {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('BAJEN scene:', gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  }
  const vs = compile(gl.VERTEX_SHADER, `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`);
  const fs = compile(gl.FRAGMENT_SHADER, source);
  if (!vs || !fs) return false;

  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error('BAJEN scene:', gl.getProgramInfoLog(program));
    return false;
  }
  gl.useProgram(program);

  // One rectangle that covers the whole window.
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const u = {};
  for (const n of ['uSize', 'uTime', 'uPointer', 'uHere', 'uDown', 'uAge']) u[n] = gl.getUniformLocation(program, n);

  function resize() {
    // Drawn at normal screen pixels: it's pixel art, so extra sharpness would only cost power.
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  resize();
  window.addEventListener('resize', resize);

  // The mouse, in the scene's own coordinates (bottom-left is 0,0).
  const pointer = { x: -9999, y: -9999, inside: false, hereSince: 0, leftAt: 0, clickAt: -99 };
  const now = () => performance.now() / 1000;
  window.addEventListener('mousemove', (e) => {
    pointer.x = e.clientX;
    pointer.y = window.innerHeight - e.clientY;
    if (!pointer.inside) {
      pointer.inside = true;
      pointer.hereSince = now();
    }
  });
  document.addEventListener('mouseleave', () => {
    pointer.inside = false;
    pointer.leftAt = now();
  });
  window.addEventListener('mousedown', () => { pointer.clickAt = now(); });

  const start = now();
  let last = 0;
  function frame(ms) {
    requestAnimationFrame(frame);
    if (ms - last < 33) return; // about 30 frames a second
    last = ms;
    const t = now();
    const here = pointer.inside
      ? Math.min((t - pointer.hereSince) / 0.3, 1)
      : Math.max(1 - (t - pointer.leftAt), 0);
    const age = t - pointer.clickAt;
    gl.uniform2f(u.uSize, canvas.width, canvas.height);
    gl.uniform1f(u.uTime, t - start);
    gl.uniform2f(u.uPointer, pointer.x, pointer.y);
    gl.uniform1f(u.uHere, here);
    gl.uniform1f(u.uDown, age < 1.4 ? 1 : 0);
    gl.uniform1f(u.uAge, age);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  requestAnimationFrame(frame);
  return true;
};
