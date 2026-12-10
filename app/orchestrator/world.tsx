"use client";

import Phaser from "phaser";
import { useEffect, useRef, type RefObject } from "react";
import type { TaskStatus } from "../../lib/orchestrator/model";
import { desks, deskIds, type Desk, type WorldControls } from "./world-config";

type Point = { x: number; y: number };
type Actor = { point: Point; sprite: Phaser.GameObjects.Container; walking: boolean; badge?: Phaser.GameObjects.Text };
type Props = {
  controls: RefObject<WorldControls | null>;
  status: Partial<Record<Desk, TaskStatus>>;
  onNear: (desk: Desk | null) => void;
  onOpen: (desk: Desk, inspect?: boolean) => void;
};

const cols = 10, rows = 7, tw = 68, th = 36;
const viewWidth = 760, viewHeight = 437;
const origin = { x: 330, y: 105 };
const start = { x: 4, y: 3 };
const moves: Record<string, Point> = {
  arrowup: { x: 0, y: -1 }, w: { x: 0, y: -1 }, arrowdown: { x: 0, y: 1 }, s: { x: 0, y: 1 },
  arrowleft: { x: -1, y: 0 }, a: { x: -1, y: 0 }, arrowright: { x: 1, y: 0 }, d: { x: 1, y: 0 },
};
const directions = [moves.w, moves.d, moves.s, moves.a];
const cargo = [{ x: 0, y: 5 }, { x: 4, y: 0 }, { x: 9, y: 5 }];
const project = ({ x, y }: Point) => ({ x: origin.x + (x - y) * tw / 2, y: origin.y + (x + y) * th / 2 });
const range = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function stand(point: Point) {
  return point.x >= 0 && point.x < cols && point.y >= 0 && point.y < rows &&
    [...Object.values(desks), ...cargo].every((block) => range(block, point) !== 0);
}

function route(from: Point, destination: (point: Point) => boolean): Point[] {
  const pending = [{ point: from, path: [] as Point[] }];
  const visited = new Set([from.x + "," + from.y]);
  for (let index = 0; index < pending.length; index++) {
    const { point, path } = pending[index];
    if (destination(point)) return path;
    for (const move of directions) {
      const next = { x: point.x + move.x, y: point.y + move.y };
      const key = next.x + "," + next.y;
      if (!stand(next) || visited.has(key)) continue;
      visited.add(key);
      pending.push({ point: next, path: [...path, next] });
    }
  }
  return [];
}

const taskLabel = (status: TaskStatus | undefined) => {
  switch (status) {
    case "queued": return "…";
    case "working": return "▶";
    case "needs_review": return "?";
    case "blocked": return "!";
    case "stale": return "↺";
    case "done": return "✓";
    default: return "";
  }
};

export default function OfficeWorld(props: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  useEffect(() => { live.current = props; }, [props]);

  useEffect(() => {
    if (!mount.current) return;
    const controls = props.controls;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let handleKey: ((event: KeyboardEvent) => void) | undefined;
    const cursors = () => (
      document.activeElement instanceof HTMLElement && document.activeElement.closest("input, textarea, select, [contenteditable=true]")
    );

    class Floor extends Phaser.Scene {
      private player!: Actor;
      private bots = new Map<Desk, Actor>();
      private destination: Desk | null = null;
      private path: Point[] = [];
      private previous: Desk | null = null;
      private tour = 0;

      private diamond(graphics: Phaser.GameObjects.Graphics, x: number, y: number, color: number) {
        graphics.fillStyle(color).fillPoints([
          new Phaser.Math.Vector2(x, y - th / 2), new Phaser.Math.Vector2(x + tw / 2, y),
          new Phaser.Math.Vector2(x, y + th / 2), new Phaser.Math.Vector2(x - tw / 2, y),
        ], true);
      }

      create() {
        const g = this.add.graphics();
        g.fillStyle(0x19192c).fillRect(0, 0, viewWidth, viewHeight);
        for (let x = 14; x < viewWidth; x += 14) for (let y = 14; y < viewHeight; y += 14) {
          g.fillStyle(0x3c3859).fillRect(x, y, 1, 1);
        }
        for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
          const p = project({ x, y });
          if (x === cols - 1 || y === rows - 1) this.diamond(g, p.x, p.y + 12, 0x322846);
        }
        for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
          const p = project({ x, y });
          const rug = x >= 3 && x <= 5 && y >= 2 && y <= 4;
          this.diamond(g, p.x, p.y, rug ? ((x+y)%2 ? 0x9c6e94 : 0x8a668f) : ((x+y)%2 ? 0x5c5379 : 0x695e86));
          g.lineStyle(1, rug ? 0xbc8cae : 0x84739a, 0.68).strokePoints([
            new Phaser.Math.Vector2(p.x, p.y - th/2), new Phaser.Math.Vector2(p.x+tw/2,p.y),
            new Phaser.Math.Vector2(p.x,p.y+th/2), new Phaser.Math.Vector2(p.x-tw/2,p.y),
          ], true);
        }
        for (let x = 0; x < cols; x++) {
          const p = project({ x, y: 0 });
          g.fillStyle(0x44405e).fillPoints([new Phaser.Math.Vector2(p.x, p.y - 18), new Phaser.Math.Vector2(p.x + 34, p.y),
            new Phaser.Math.Vector2(p.x + 34, p.y - 37), new Phaser.Math.Vector2(p.x, p.y - 55)], true);
          g.lineStyle(1, 0x706280).lineBetween(p.x, p.y-54, p.x+34, p.y-37);
          if (x % 2 === 0) g.fillStyle(0xb3a0db).fillRect(p.x + 13, p.y - 39, 9, 2);
        }
        for (let y = 0; y < rows; y++) {
          const p = project({ x: 0, y });
          g.fillStyle(0x51436a).fillPoints([new Phaser.Math.Vector2(p.x,p.y-18), new Phaser.Math.Vector2(p.x-34,p.y),
            new Phaser.Math.Vector2(p.x-34,p.y-36), new Phaser.Math.Vector2(p.x,p.y-54)], true);
          g.lineStyle(1, 0x8b719f).lineBetween(p.x,p.y-54,p.x-34,p.y-36);
        }
        cargo.forEach((point, i) => {
          const p = project(point);
          this.add.ellipse(p.x, p.y + 2, 31, 11, 0x211b34, 0.69).setDepth(8 + (point.x + point.y) * 10);
          this.add.rectangle(p.x, p.y - 9, 20, 22, i === 1 ? 0x9d88b6 : 0xb88b79).setDepth(9 + (point.x + point.y) * 10);
          this.add.rectangle(p.x, p.y - 13, 16, 3, 0xe4bfa6).setDepth(10 + (point.x + point.y) * 10);
        });
        for (const id of deskIds) this.addDesk(id);
        this.player = this.addActor(start, 0xffcf66, true);
        this.time.addEvent({ delay: 800, loop: true, callback: () => this.walkBot() });

        controls.current = { walk: (desk: Desk) => {
          this.destination = desk;
          this.path = route(this.player.point, (point) => range(point, desks[desk]) === 1);
          this.followPath();
        } };
        handleKey = (event) => {
          if (event.altKey || event.metaKey || event.ctrlKey || cursors() || document.querySelector("[data-office-intro]")) return;
          const key = event.key.toLowerCase();
          if (moves[key]) {
            event.preventDefault();
            this.destination = null;
            this.path = [];
            const next = { x: this.player.point.x + moves[key].x, y: this.player.point.y + moves[key].y };
            if (stand(next)) this.step(this.player, next, () => this.followPath());
          }
          if (key === "e" || key === "q") {
            const desk = this.nearest();
            if (desk) live.current.onOpen(desk, key === "q");
          }
        };
        window.addEventListener("keydown", handleKey);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
          if (handleKey) window.removeEventListener("keydown", handleKey);
        });
      }

      addDesk(id: Desk) {
        const item = desks[id];
        const p = project(item);
        const depth = (item.x + item.y) * 10 + 9;
        const desk = this.add.container(p.x, p.y).setDepth(depth);
        const furniture = this.add.graphics();
        furniture.fillStyle(0x181527, .65).fillEllipse(4, 3, 55, 21);
        furniture.fillStyle(0x473751).fillRect(-23, -8, 46, 19);
        furniture.fillStyle(item.color).fillPoints([new Phaser.Math.Vector2(-25,-15), new Phaser.Math.Vector2(0,-23),
          new Phaser.Math.Vector2(25,-15), new Phaser.Math.Vector2(0,-6)], true);
        furniture.fillStyle(0x252033).fillRoundedRect(-8,-40,24,21,3);
        furniture.fillStyle(item.color).fillRect(-4,-36,16,12);
        furniture.fillStyle(0x484060).fillRect(1,-20,7,4);
        desk.add(furniture);
        const target = this.add.zone(0, -14, 63, 56).setInteractive({ useHandCursor: true });
        target.on("pointerdown", () => {
          if (!document.querySelector("[data-office-intro]")) controls.current?.walk(id);
        });
        desk.add(target);
        const label = this.add.text(0, 13, item.label, {
          fontFamily: "monospace", fontSize: "10px", color: "#fff0df", backgroundColor: "#232035",
          padding: { x: 4, y: 2 },
        }).setOrigin(.5, 0);
        desk.add(label);
        if (id !== "master") {
          const home = directions.map((d) => ({ x: item.x+d.x, y: item.y+d.y })).find(stand);
          if (home) this.bots.set(id, this.addActor(home, item.color, false));
        } else {
          const seat = { x: item.x - 1, y: item.y };
          this.addActor(seat, 0xf3a16f, true, "OWNER");
        }
      }

      addActor(point: Point, color: number, human: boolean, label = human ? "YOU" : ""): Actor {
        const p = project(point);
        const sprite = this.add.container(p.x, p.y).setDepth((point.x + point.y) * 10 + 10);
        const figure = this.add.graphics();
        figure.fillStyle(0x211a2d, .7).fillEllipse(0, 2, 29, 11);
        figure.fillStyle(0x323048).fillRect(-8, -6, 6, 7).fillRect(2,-6,6,7);
        figure.fillStyle(color).fillRoundedRect(-11,-17,22,14,3);
        if (human) {
          figure.fillStyle(0xf4b68b).fillRoundedRect(-8,-32,17,16,4);
          figure.fillStyle(0x413044).fillRect(-8,-32,17,5);
          figure.fillRect(-4,-24,2,3).fillRect(4,-24,2,3);
        } else {
          figure.fillStyle(0x2e2943).fillRect(-1,-38,2,8);
          figure.fillStyle(color).fillRoundedRect(-11,-33,23,17,3);
          figure.fillStyle(0x1d3340).fillRoundedRect(-8,-30,17,11,2);
          figure.fillStyle(0xacffe2).fillRect(-5,-27,3,5).fillRect(3,-27,3,5);
        }
        sprite.add(figure);
        const badge = this.add.text(0, human ? 6 : -53, label, {
          fontFamily: "monospace", fontSize: "10px", color: "#292332", backgroundColor: "#ffdb78",
          padding: { x: 3, y: 2 },
        }).setOrigin(.5, 0);
        sprite.add(badge);
        return { point, sprite, walking: false, badge };
      }

      step(actor: Actor, next: Point, done: () => void) {
        if (actor.walking) return;
        actor.walking = true;
        const p = project(next);
        actor.point = next;
        actor.sprite.setDepth((next.x + next.y) * 10 + 10);
        this.tweens.add({ targets: actor.sprite, x: p.x, y: p.y, duration: reduced.matches ? 55 : 135,
          onComplete: () => { actor.walking = false; done(); } });
      }

      nearest() { return deskIds.find((id) => range(desks[id], this.player.point) === 1) ?? null; }

      followPath() {
        if (this.player.walking) return;
        const next = this.path.shift();
        if (next) this.step(this.player, next, () => this.followPath());
        else if (this.destination) {
          const chosen = this.destination;
          this.destination = null;
          if (range(this.player.point, desks[chosen]) === 1) live.current.onOpen(chosen);
        }
      }

      walkBot() {
        const ids = Array.from(this.bots.keys());
        const id = ids[this.tour++ % ids.length];
        const actor = this.bots.get(id);
        if (!actor || actor.walking || reduced.matches) return;
        const status = live.current.status[id];
        const target = status === "blocked" || status === "needs_review" ? this.player.point
          : this.tour % 3 === 0 ? { x: 4, y: 3 } : desks[id];
        const path = route(actor.point, (p) => range(p, target) === 1);
        if (path[0] && range(path[0], this.player.point) > 0) this.step(actor, path[0], () => {});
      }

      update() {
        if (!this.player) return;
        const near = this.nearest();
        if (near !== this.previous) { this.previous = near; live.current.onNear(near); }
        this.bots.forEach((actor, id) => {
          const label = taskLabel(live.current.status[id]);
          actor.badge?.setVisible(Boolean(label)).setText(label);
        });
      }
    }

    const game = new Phaser.Game({ parent: mount.current, type: Phaser.AUTO, backgroundColor: "#19192c",
      width: viewWidth, height: viewHeight, scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      render: { antialias: false, roundPixels: true }, scene: Floor, banner: false });

    return () => {
      controls.current = null;
      if (handleKey) window.removeEventListener("keydown", handleKey);
      game.destroy(true);
    };
  }, [props.controls]);

  return <div className="agency-world" ref={mount} data-office-world aria-label="Isometric office floor. Use the desk buttons or keyboard controls to walk and interact." />;
}
