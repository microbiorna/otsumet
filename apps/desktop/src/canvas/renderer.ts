/**
 * GPU viewer. Raw planes are uploaded once as 32-bit floats; contrast, gamma, colour and
 * cell outlines are computed per screen pixel in the shader. Dragging a slider therefore
 * changes a uniform and nothing else, which is why it stays at the display's frame rate
 * and cannot alter the data.
 */

import type { Pixels, Plane } from "@/lib/engine";
import { LUT_IDS, lutTexture, type LutId } from "@/lib/luts";
import type { Size, View } from "./geometry";

export const MAX_CHANNELS = 6;

export interface ChannelStyle { min: number; max: number; gamma: number; lut: LutId }
export interface LabelStyle { show: boolean; selected: number | null }

const each = (f: (i: number) => string) => Array.from({ length: MAX_CHANNELS }, (_, i) => f(i)).join("\n");

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uResolution;   // device pixels
uniform vec2 uOrigin;       // image origin, device pixels
uniform float uScale;       // device pixels per image pixel
uniform vec2 uSize;         // image pixels
uniform float uTexel;       // texture pixels per image pixel, below 1 for images larger than the GPU allows
uniform vec3 uStage;
uniform int uCount;
uniform highp sampler2D uPlane[${MAX_CHANNELS}];
uniform vec4 uStyle[${MAX_CHANNELS}];  // min, 1/(max-min), gamma, LUT row
uniform sampler2D uLut;
uniform bool uHasLabels;
uniform highp sampler2D uLabels;
uniform sampler2D uClasses;
uniform float uSelected;
uniform float uDpr;
out vec4 color;

vec3 shade(float v, vec4 s) {
  float t = pow(clamp((v - s.x) * s.y, 0.0, 1.0), s.z);
  return texture(uLut, vec2((t * 255.0 + 0.5) / 256.0, (s.w + 0.5) / float(${LUT_IDS.length}))).rgb;
}
float label(vec2 p) {
  if (p.x < 0.0 || p.y < 0.0 || p.x >= uSize.x || p.y >= uSize.y) return 0.0;
  return texelFetch(uLabels, ivec2(p * uTexel), 0).r;
}
void main() {
  vec2 p = (vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y) - uOrigin) / uScale;
  if (p.x < 0.0 || p.y < 0.0 || p.x >= uSize.x || p.y >= uSize.y) { color = vec4(uStage, 1.0); return; }

  // Zoomed in, each pixel is a crisp square: no interpolation invents values between samples.
  // Zoomed out, several samples are averaged so fine structure does not alias.
  int taps = clamp(int(ceil(1.0 / uScale)), 1, 4);
  ivec2 limit = ivec2(uSize * uTexel) - 1;
  float v[${MAX_CHANNELS}];
${each((i) => `  v[${i}] = 0.0;`)}
  for (int y = 0; y < taps; y++) for (int x = 0; x < taps; x++) {
    vec2 o = (vec2(x, y) + 0.5) / float(taps) - 0.5;
    ivec2 q = clamp(ivec2((p + o * (taps > 1 ? 1.0 / uScale : 0.0)) * uTexel), ivec2(0), limit);
${each((i) => `    if (uCount > ${i}) v[${i}] += texelFetch(uPlane[${i}], q, 0).r;`)}
  }
  float n = float(taps * taps);
  vec3 rgb = vec3(0.0);
${each((i) => `  if (uCount > ${i}) rgb += shade(v[${i}] / n, uStyle[${i}]);`)}

  if (uHasLabels) {
    float here = label(p);
    float r = uDpr * 0.9 / uScale;
    bool edge = false;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      if (label(p + vec2(cos(a), sin(a)) * r) != here) edge = true;
    }
    float selected = step(0.5, uSelected) * step(abs(here - uSelected), 0.25);
    if (here > 0.5) {
      float kind = texelFetch(uClasses, ivec2(int(here) % 2048, int(here) / 2048), 0).r * 255.0;
      // Positive cells get a wash and a solid outline, negative ones a dim outline: shape, not hue, tells them apart.
      if (kind > 1.5) rgb = mix(rgb, vec3(1.0), 0.16);
      if (selected > 0.5) rgb = mix(rgb, vec3(1.0), 0.22);
      if (edge) rgb = mix(rgb, vec3(1.0), selected > 0.5 ? 1.0 : (kind > 0.5 && kind < 1.5 ? 0.45 : 0.9));
    }
  }
  color = vec4(min(rgb, 1.0), 1.0);
}`;

const toFloat = (d: Pixels) => (d instanceof Float32Array ? d : new Float32Array(d));

/** Reduces an image that exceeds the GPU's texture limit by whole-number decimation. Preview only. */
export function decimate(src: Float32Array, width: number, height: number, step: number): { data: Float32Array; width: number; height: number } {
  if (step === 1) return { data: src, width, height };
  const w = Math.floor(width / step);
  const h = Math.floor(height / step);
  const data = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = src[y * step * width + x * step]!;
  return { data, width: w, height: h };
}

export class Renderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private uniforms = new Map<string, WebGLUniformLocation | null>();
  private planes: { source: Plane; texture: WebGLTexture }[] = [];
  private lut: WebGLTexture;
  private labels: { source: Plane; texture: WebGLTexture } | null = null;
  private classes: WebGLTexture;
  private size: Size = { width: 1, height: 1 };
  private texel = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("This computer's graphics driver does not provide WebGL 2, which the viewer needs. Update the driver or the operating system.");
    this.gl = gl;
    this.program = this.link();
    gl.useProgram(this.program);
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (let i = 0; i < MAX_CHANNELS; i++) gl.uniform1i(this.at(`uPlane[${i}]`), i);
    gl.uniform1i(this.at("uLut"), MAX_CHANNELS);
    gl.uniform1i(this.at("uLabels"), MAX_CHANNELS + 1);
    gl.uniform1i(this.at("uClasses"), MAX_CHANNELS + 2);
    this.lut = this.texture(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, LUT_IDS.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, lutTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.classes = this.texture(gl.NEAREST);
    this.setClasses([]);
  }

  private link(): WebGLProgram {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Program: ${gl.getProgramInfoLog(program)}`);
    return program;
  }

  private at(name: string) {
    if (!this.uniforms.has(name)) this.uniforms.set(name, this.gl.getUniformLocation(this.program, name));
    return this.uniforms.get(name)!;
  }

  private texture(filter: number): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + 15);
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }

  private upload(plane: Plane): WebGLTexture {
    const { gl } = this;
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const step = Math.max(1, Math.ceil(Math.max(plane.width, plane.height) / limit));
    const small = decimate(toFloat(plane.data), plane.width, plane.height, step);
    const texture = this.texture(gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, small.width, small.height, 0, gl.RED, gl.FLOAT, small.data);
    this.texel = 1 / step;
    return texture;
  }

  /** Uploads only planes that changed, so stepping through Z re-sends one plane per channel. */
  setPlanes(planes: Plane[]) {
    const next = planes.slice(0, MAX_CHANNELS).map((source) => this.planes.find((p) => p.source === source) ?? { source, texture: this.upload(source) });
    for (const old of this.planes) if (!next.includes(old)) this.gl.deleteTexture(old.texture);
    this.planes = next;
    const first = planes[0];
    if (first) this.size = { width: first.width, height: first.height };
  }

  setLabels(labels: Plane | null) {
    if (labels === (this.labels?.source ?? null)) return;
    if (this.labels) this.gl.deleteTexture(this.labels.texture);
    this.labels = labels && { source: labels, texture: this.upload(labels) };
  }

  /** Per label: 0 plain, 1 negative, 2 positive. */
  setClasses(kinds: number[]) {
    const { gl } = this;
    const rows = Math.max(1, Math.ceil(kinds.length / 2048));
    const data = new Uint8Array(rows * 2048);
    data.set(kinds);
    gl.activeTexture(gl.TEXTURE0 + 15);
    gl.bindTexture(gl.TEXTURE_2D, this.classes);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 2048, rows, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  }

  draw(view: View, dpr: number, styles: ChannelStyle[], label: LabelStyle, stage: [number, number, number]) {
    const { gl, canvas } = this;
    gl.viewport(0, 0, canvas.width, canvas.height);
    const count = Math.min(this.planes.length, styles.length);
    gl.uniform2f(this.at("uResolution"), canvas.width, canvas.height);
    gl.uniform2f(this.at("uOrigin"), Math.round(view.x * dpr), Math.round(view.y * dpr));
    gl.uniform1f(this.at("uScale"), view.scale * dpr);
    gl.uniform2f(this.at("uSize"), this.planes.length ? this.size.width : 0, this.size.height);
    gl.uniform1f(this.at("uTexel"), this.texel);
    gl.uniform3f(this.at("uStage"), ...stage);
    gl.uniform1f(this.at("uDpr"), dpr);
    gl.uniform1i(this.at("uCount"), count);
    for (let i = 0; i < count; i++) {
      const s = styles[i]!;
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.planes[i]!.texture);
      gl.uniform4f(this.at(`uStyle[${i}]`), s.min, 1 / Math.max(s.max - s.min, 1e-9), s.gamma, LUT_IDS.indexOf(s.lut));
    }
    const bind = (unit: number, t: WebGLTexture) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
    };
    bind(MAX_CHANNELS, this.lut);
    bind(MAX_CHANNELS + 2, this.classes);
    const show = label.show && this.labels !== null;
    if (show) bind(MAX_CHANNELS + 1, this.labels!.texture);
    gl.uniform1i(this.at("uHasLabels"), show ? 1 : 0);
    gl.uniform1f(this.at("uSelected"), label.selected ?? 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
