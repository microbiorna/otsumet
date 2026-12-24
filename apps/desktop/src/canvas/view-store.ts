import { clamp } from "@/lib/utils";
import { fitView, keepVisible, zoomAt, type Size, type Vec, type View } from "./geometry";

/**
 * The camera. Kept outside React: it changes every frame, and only the canvases and the
 * zoom readout care. Moves ease towards a target so that wheel steps feel continuous.
 */
export class Camera {
  view: View = { x: 0, y: 0, scale: 1 };
  private target: View = this.view;
  private image: Size = { width: 1, height: 1 };
  private stage: Size = { width: 1, height: 1 };
  private frame = 0;
  private last = 0;
  private fitted = true;
  onChange: () => void = () => {};

  setStage(stage: Size) {
    this.stage = stage;
    if (this.fitted) this.fit(false);
    else this.go(this.target, false);
  }

  setImage(image: Size) {
    this.image = image;
    this.fit(false);
  }

  fit(smooth = true) {
    this.fitted = true;
    this.go(fitView(this.image, this.stage), smooth);
  }

  actualSize() {
    this.zoomTo(1);
  }

  zoomTo(scale: number, anchor: Vec = [this.stage.width / 2, this.stage.height / 2]) {
    this.fitted = false;
    this.go(zoomAt(this.target, anchor, scale / this.target.scale), true);
  }

  zoomBy(factor: number, anchor: Vec = [this.stage.width / 2, this.stage.height / 2], smooth = true) {
    this.fitted = false;
    this.go(zoomAt(this.target, anchor, factor), smooth);
  }

  panBy(dx: number, dy: number) {
    this.fitted = false;
    this.go({ ...this.target, x: this.target.x + dx, y: this.target.y + dy }, false);
  }

  private go(next: View, smooth: boolean) {
    this.target = this.fitted ? next : keepVisible(next, this.image, this.stage);
    if (!smooth || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.view = this.target;
      this.onChange();
    } else if (!this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.step);
    }
  }

  private step = (now: number) => {
    // Exponential easing on elapsed time, so the speed is the same at 60 and 120 Hz.
    const k = 1 - Math.exp(-clamp(now - this.last, 1, 64) / 45);
    this.last = now;
    const { view: v, target: t } = this;
    const scale = v.scale * (t.scale / v.scale) ** k;
    this.view = { scale, x: v.x + (t.x - v.x) * k, y: v.y + (t.y - v.y) * k };
    const done = Math.abs(t.scale / scale - 1) < 5e-4 && Math.hypot(t.x - this.view.x, t.y - this.view.y) < 0.15;
    if (done) this.view = t;
    this.frame = done ? 0 : requestAnimationFrame(this.step);
    this.onChange();
  };

  dispose() {
    cancelAnimationFrame(this.frame);
    this.onChange = () => {};
  }
}

export const camera = new Camera();
