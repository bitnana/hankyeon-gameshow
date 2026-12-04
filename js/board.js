// 그림판: 방장 TV와 그리는 사람 휴대폰이 같은 코드로 그린다.
// 좌표는 0~1000 정사각형 기준이라 화면 크기가 달라도 같은 그림이 나온다.

export const SIZE = 1000;
export const BG = '#FFFDF8';
export const COLORS = ['#2B2118', '#D8432E', '#F0A92B', '#3E8E5A', '#2F6FB5', '#8A5A3C'];
export const COLOR_NAMES = ['검정', '빨강', '노랑', '초록', '파랑', '갈색'];
export const WIDTHS = [9, 22];
export const ERASER_WIDTHS = [40, 80];
export const ERASER = -1;

export class Board {
  constructor(canvas) {
    this.canvas = canvas;
    canvas.width = SIZE;
    canvas.height = SIZE;
    this.ctx = canvas.getContext('2d');
    this.strokes = [];
    this._fill();
  }

  _fill() {
    this.ctx.fillStyle = BG;
    this.ctx.fillRect(0, 0, SIZE, SIZE);
  }

  _draw(s, from, pts) {
    const ctx = this.ctx;
    const color = s.c === ERASER ? BG : COLORS[s.c] || COLORS[0];
    const width = (s.c === ERASER ? ERASER_WIDTHS : WIDTHS)[s.w] || WIDTHS[0];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    let px = from >= 2 ? s.p[from - 2] : null;
    let py = from >= 2 ? s.p[from - 1] : null;
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const x = pts[i];
      const y = pts[i + 1];
      ctx.beginPath();
      if (px === null) {
        ctx.arc(x, y, width / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.moveTo(px, py);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      px = x;
      py = y;
    }
  }

  /** 획을 새로 시작하거나(처음 보는 id) 이어 그린다. */
  add(id, c, w, pts) {
    let s = this.strokes[this.strokes.length - 1];
    if (!s || s.id !== id) {
      s = { id, c, w, p: [] };
      this.strokes.push(s);
    }
    this._draw(s, s.p.length, pts);
    for (const v of pts) s.p.push(v);
  }

  undo() {
    this.strokes.pop();
    this.redraw();
  }

  clear() {
    this.strokes = [];
    this._fill();
  }

  redraw() {
    this._fill();
    for (const s of this.strokes) this._draw(s, 0, s.p);
  }

  load(list) {
    this.strokes = Array.isArray(list) ? list.map((s) => ({ id: s.id, c: s.c, w: s.w, p: [...s.p] })) : [];
    this.redraw();
  }
}
