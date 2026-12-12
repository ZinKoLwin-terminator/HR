import { TreeNode, countLabel } from './reporting-trees';

/**
 * REPORTING STRUCTURE IMAGE: draws the chart as it is open on the screen (boxes joined by lines, top
 * down; people without reports stacked in one column) on a canvas and saves it as a PNG. Drawn from
 * the tree, not copied from the page, so it needs no library and looks the same in every browser.
 */

export const BOX_W = 240;
export const BOX_H = 78;
const H_GAP = 24;
const V_GAP = 48;
const STACK_GAP = 12;
const MARGIN = 40;
const HEADER = 64;

export interface PlacedBox {
  node: TreeNode;
  x: number;
  y: number;
}

export interface PlacedLine {
  points: [number, number][];
}

export interface ChartLayout {
  boxes: PlacedBox[];
  lines: PlacedLine[];
  width: number;
  height: number;
}

/** The children shown under a box: side by side (branches) and in one column (people without reports). */
export function splitChildren(children: readonly TreeNode[]): {
  branches: TreeNode[];
  column: TreeNode[];
} {
  const branches = children.filter((c) => c.children.length > 0);
  const leaves = children.filter((c) => c.children.length === 0);
  return leaves.length > 2 ? { branches, column: leaves } : { branches: [...children], column: [] };
}

/** Lays out the open part of the tree; `isOpen` says whether a box shows its children. */
export function layoutChart(
  roots: readonly TreeNode[],
  isOpen: (node: TreeNode) => boolean,
): ChartLayout {
  const kids = (n: TreeNode) => (n.children.length && isOpen(n) ? splitChildren(n.children) : null);
  const widths = new Map<TreeNode, number>();
  const width = (n: TreeNode): number => {
    const cached = widths.get(n);
    if (cached !== undefined) return cached;
    const k = kids(n);
    let w = BOX_W;
    if (k) {
      const parts = [...k.branches.map(width), ...(k.column.length ? [BOX_W] : [])];
      w = Math.max(BOX_W, parts.reduce((s, p) => s + p, 0) + H_GAP * (parts.length - 1));
    }
    widths.set(n, w);
    return w;
  };

  const boxes: PlacedBox[] = [];
  const lines: PlacedLine[] = [];
  let bottom = 0;

  const place = (n: TreeNode, left: number, top: number) => {
    const w = width(n);
    const cx = left + w / 2;
    boxes.push({ node: n, x: cx - BOX_W / 2, y: top });
    bottom = Math.max(bottom, top + BOX_H);
    const k = kids(n);
    if (!k) return;

    const childTop = top + BOX_H + V_GAP;
    const busY = top + BOX_H + V_GAP / 2;
    const slots: { width: number; draw: (left: number) => number }[] = k.branches.map((c) => ({
      width: width(c),
      draw: (l: number) => {
        place(c, l, childTop);
        return l + width(c) / 2;
      },
    }));
    if (k.column.length) {
      slots.push({
        width: BOX_W,
        draw: (l: number) => {
          const x = l + BOX_W / 2;
          k.column.forEach((c, i) => {
            const y = childTop + i * (BOX_H + STACK_GAP);
            boxes.push({ node: c, x: l, y });
            bottom = Math.max(bottom, y + BOX_H);
          });
          const last = childTop + (k.column.length - 1) * (BOX_H + STACK_GAP) + BOX_H / 2;
          lines.push({
            points: [
              [x, childTop],
              [x, last],
            ],
          });
          return x;
        },
      });
    }
    const total = slots.reduce((s, p) => s + p.width, 0) + H_GAP * (slots.length - 1);
    let l = cx - total / 2;
    const centres = slots.map((slot) => {
      const centre = slot.draw(l);
      l += slot.width + H_GAP;
      return centre;
    });
    lines.push({
      points: [
        [cx, top + BOX_H],
        [cx, busY],
      ],
    });
    if (centres.length > 1) {
      lines.push({
        points: [
          [Math.min(...centres), busY],
          [Math.max(...centres), busY],
        ],
      });
    }
    for (const c of centres)
      lines.push({
        points: [
          [c, busY],
          [c, childTop],
        ],
      });
  };

  let left = 0;
  for (const root of roots) {
    place(root, left, 0);
    left += width(root) + H_GAP * 2;
  }
  return { boxes, lines, width: Math.max(BOX_W, left - H_GAP * 2), height: bottom };
}

const ACCENT: Record<TreeNode['kind'], string> = {
  person: '#1565c0',
  company: '#1565c0',
  grade: '#1565c0',
  department: '#5e6a7d',
  section: '#7b3fbf',
  position: '#7b3fbf',
};
const AVATAR = ['#2e7d32', '#c2185b', '#1565c0', '#ef6c00', '#6a1b9a', '#00838f', '#5d4037'];
const FONT = 'Inter, Roboto, "Segoe UI", Arial, sans-serif';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')
  ).toUpperCase();
}

function colour(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR[h % AVATAR.length];
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBox(ctx: CanvasRenderingContext2D, { node, x, y }: PlacedBox) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.08)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  roundRect(ctx, x, y, BOX_W, BOX_H, 12);
  ctx.fillStyle = node.kind === 'person' ? '#ffffff' : '#f6f8fb';
  ctx.fill();
  ctx.restore();
  roundRect(ctx, x, y, BOX_W, BOX_H, 12);
  ctx.strokeStyle = '#d5dbe3';
  ctx.lineWidth = 1;
  ctx.stroke();
  // the coloured top edge
  ctx.save();
  roundRect(ctx, x, y, BOX_W, BOX_H, 12);
  ctx.clip();
  ctx.fillStyle = ACCENT[node.kind];
  ctx.fillRect(x, y, BOX_W, 4);
  ctx.restore();

  // avatar (people) or a square badge (groups)
  const ax = x + 14;
  const ay = y + 16;
  ctx.fillStyle = node.kind === 'person' ? colour(node.label) : '#e3e9f3';
  if (node.kind === 'person') {
    ctx.beginPath();
    ctx.arc(ax + 16, ay + 16, 16, 0, Math.PI * 2);
    ctx.fill();
  } else {
    roundRect(ctx, ax, ay, 32, 32, 8);
    ctx.fill();
  }
  ctx.fillStyle = node.kind === 'person' ? '#ffffff' : ACCENT[node.kind];
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initials(node.label), ax + 16, ay + 17);

  const tx = x + 58;
  const max = BOX_W - 58 - 12;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#1b1f24';
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText(fit(ctx, node.label, max), tx, y + 26);
  ctx.fillStyle = '#5b6573';
  ctx.font = `12px ${FONT}`;
  ctx.fillText(fit(ctx, node.meta, max), tx, y + 44);

  // code and count
  let cx = tx;
  if (node.code) {
    ctx.fillStyle = '#3b4450';
    ctx.font = `500 11px ${FONT}`;
    ctx.fillText(node.code, cx, y + 64);
    cx += ctx.measureText(node.code).width + 8;
  }
  const count = countLabel(node);
  if (count) {
    ctx.font = `500 10px ${FONT}`;
    const w = Math.min(ctx.measureText(count).width + 12, x + BOX_W - 10 - cx);
    if (w > 20) {
      roundRect(ctx, cx, y + 54, w, 15, 7.5);
      ctx.fillStyle = '#dce7fb';
      ctx.fill();
      ctx.fillStyle = '#16407f';
      ctx.fillText(fit(ctx, count, w - 10), cx + 6, y + 65);
    }
  }
}

/** Draws the chart on a new canvas: a title, the date and the boxes; null without canvas support. */
export function drawChart(
  roots: readonly TreeNode[],
  isOpen: (node: TreeNode) => boolean,
  title: string,
): HTMLCanvasElement | null {
  const layout = layoutChart(roots, isOpen);
  const w = layout.width + MARGIN * 2;
  const h = layout.height + MARGIN * 2 + HEADER;
  // Browsers refuse canvases much larger than 16k pixels a side: draw smaller when it is big.
  const scale = Math.max(0.25, Math.min(2, 16000 / w, 16000 / h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#dfe4ea';
  for (let gx = 12; gx < w; gx += 18) {
    for (let gy = HEADER + 12; gy < h; gy += 18) ctx.fillRect(gx, gy, 1.2, 1.2);
  }
  ctx.fillStyle = '#0d47a1';
  ctx.font = `700 22px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, MARGIN, 38);
  ctx.fillStyle = '#5b6573';
  ctx.font = `12px ${FONT}`;
  ctx.fillText(new Date().toLocaleString(), MARGIN, 56);

  ctx.translate(MARGIN, MARGIN + HEADER);
  ctx.strokeStyle = '#8a94a3';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  for (const line of layout.lines) {
    ctx.beginPath();
    line.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  layout.boxes.forEach((b) => drawBox(ctx, b));
  return canvas;
}

/** Saves the canvas as a PNG download. */
export function downloadCanvas(canvas: HTMLCanvasElement, fileName: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}
