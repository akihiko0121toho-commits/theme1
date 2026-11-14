import type { CombatConfig } from '../config/combat.ts';
export type Point = { x: number; y: number };
export type Rect = Point & { width: number; height: number };
export type LanceShape = { base: Point; left: Point; right: Point; tip: Point; heading: number; range: number; radius: number };
export function lanceShape(x: number, y: number, heading: number, h: number, c: CombatConfig['lance']): LanceShape {
  const dx = Math.cos(heading), dy = Math.sin(heading);
  const base = { x: x + dx * h * c.baseOffsetH, y: y + dy * h * c.baseOffsetH };
  const half = h * c.baseH / 2, range = h * c.rangeH;
  return { base, left: { x: base.x - dy * half, y: base.y + dx * half },
    right: { x: base.x + dy * half, y: base.y - dx * half },
    tip: { x: base.x + dx * range, y: base.y + dy * range }, heading, range, radius: h * c.criticalRadiusH };
}
export function rectEdges(r: Rect): [Point, Point][] {
  const x = r.x - r.width / 2, y = r.y - r.height / 2;
  const a = { x, y }, b = { x: x + r.width, y }, c = { x: x + r.width, y: y + r.height }, d = { x, y: y + r.height };
  return [[a,b], [b,c], [c,d], [d,a]];
}
const cross = (a: Point, b: Point, p: Point) => (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
// 対象の外周線分を三角形でクリップ。中心包含だけの誤判定を避ける。
export function lanceContact(shape: LanceShape, r: Rect): { progress: number; critical: boolean; point: Point } | null {
  let best: { progress: number; critical: boolean; point: Point } | null = null;
  const vertices = [shape.right, shape.left, shape.tip];
  const orientation = Math.sign(cross(vertices[0], vertices[1], vertices[2]));
  for (const [a,b] of rectEdges(r)) {
    const dx = b.x-a.x, dy = b.y-a.y;
    const t = Math.max(0, Math.min(1, ((shape.tip.x-a.x)*dx+(shape.tip.y-a.y)*dy)/(dx*dx+dy*dy)));
    const near = { x: a.x+dx*t, y: a.y+dy*t };
    if (Math.hypot(near.x-shape.tip.x,near.y-shape.tip.y) <= shape.radius + 1e-9) return { progress: 1, critical: true, point: near };
    let lo = 0, hi = 1;
    for (let j=0;j<3;j++) {
      const v = vertices[j], w = vertices[(j+1)%3];
      const f0 = orientation*cross(v,w,a), f1 = orientation*cross(v,w,b), delta=f1-f0;
      if (Math.abs(delta)<1e-12) { if(f0 < -1e-9) { hi=-1; break; } }
      else if(delta>0) lo=Math.max(lo,-f0/delta); else hi=Math.min(hi,-f0/delta);
    }
    if(lo>hi+1e-9) continue;
    for(const u of [lo,hi]) {
      const point={x:a.x+dx*u,y:a.y+dy*u};
      const progress=Math.max(0,Math.min(1,((point.x-shape.base.x)*Math.cos(shape.heading)+(point.y-shape.base.y)*Math.sin(shape.heading))/shape.range));
      if(!best || progress>best.progress) best={progress,critical:false,point};
    }
  }
  return best;
}
// 回転楕円を単位円へ変換し、門の各外周線分との最近距離で接触を判定。
export function ellipseContact(x: number,y: number,heading: number,rx: number,ry: number,r: Rect) {
  const angle=heading-Math.PI/2, c=Math.cos(angle),s=Math.sin(angle);
  const local=(p:Point)=>({x:((p.x-x)*c+(p.y-y)*s)/rx,y:(-(p.x-x)*s+(p.y-y)*c)/ry});
  if(Math.abs(x-r.x)<=r.width/2 && Math.abs(y-r.y)<=r.height/2) return true;
  return rectEdges(r).some(([a,b])=>{
    a=local(a); b=local(b); const dx=b.x-a.x,dy=b.y-a.y;
    const t=Math.max(0,Math.min(1,-(a.x*dx+a.y*dy)/(dx*dx+dy*dy)));
    return Math.hypot(a.x+dx*t,a.y+dy*t)<=1+1e-9;
  });
}
