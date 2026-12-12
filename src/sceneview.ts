// The scene view: a 16:9 stage, a scrubber, and one timeline lane per cast member.
import type { ToonData } from "./data";
import { H, W, beatEnd, renderScene, shotEnd, type Scene } from "./scene";
import type { Skin, Theme } from "./skins";

export type Host = {
  data(): ToonData;
  skin(): Skin;
  theme(): Theme;
  useRig(rig: string): void;
  inScene(): boolean;
  mono(): boolean;
  /** Start playback at normal speed (used when recording). */
  playFromStart(): void;
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (s: number) => s.toFixed(1);

export function createSceneView(host: Host) {
  const canvas = $<HTMLCanvasElement>("stage");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const scrub = $<HTMLInputElement>("scene-scrub");
  let scene: Scene | null = null;
  let t = 0;
  let recorder: MediaRecorder | null = null;

  const acts = () => host.data().actions.filter((a) => a.rig === scene?.rig);

  function apply() {
    const { scenes, dev } = host.data();
    scene = scenes.find((s) => s.id === scene?.id) ?? scenes[0] ?? null;
    $("scene-empty").hidden = !!scene;
    $("scene-body").hidden = !scene;
    const sel = $<HTMLSelectElement>("scene-select");
    sel.replaceChildren();
    for (const s of scenes) {
      const o = document.createElement("option");
      o.value = o.textContent = s.id;
      o.selected = s === scene;
      sel.appendChild(o);
    }
    sel.hidden = scenes.length < 2;
    $("export").hidden = !dev || typeof MediaRecorder === "undefined";
    if (scene) t = Math.min(t, scene.duration);
    if (scene && host.inScene()) host.useRig(scene.rig);
    lanes();
    draw();
  }

  // One lane per cast member: a block per beat. One more lane for the camera's keys.
  function lanes() {
    const box = $("lanes");
    box.replaceChildren();
    if (!scene) return;
    const sc = scene;
    const actionIds = acts().map((a) => a.id);
    const row = (label: string, title: string) => {
      const who = document.createElement("span");
      who.className = "who";
      who.textContent = label;
      who.title = title;
      const lane = document.createElement("div");
      lane.className = "lane";
      const seek = (e: PointerEvent) => {
        const r = lane.getBoundingClientRect();
        t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * sc.duration;
        draw();
      };
      lane.addEventListener("pointerdown", (e) => {
        lane.setPointerCapture(e.pointerId);
        seek(e);
      });
      lane.addEventListener("pointermove", (e) => {
        if (e.buttons) seek(e);
      });
      box.append(who, lane);
      return lane;
    };
    for (const who of Object.keys(sc.cast)) {
      const lane = row(who, `${who}: seed ${sc.cast[who].character.seed}`);
      for (const b of sc.beats.filter((x) => x.who === who)) {
        const end = Math.min(beatEnd(sc, b), sc.duration);
        const el = document.createElement("i");
        el.className = b.say ? "beat say" : "beat";
        el.style.left = `${(b.at / sc.duration) * 100}%`;
        el.style.width = `${((end - b.at) / sc.duration) * 100}%`;
        el.style.setProperty("--h", String((actionIds.indexOf(b.do) * 67 + 200) % 360));
        el.title =
          `${who}: ${b.do}, ${fmt(b.at)}s to ${fmt(end)}s` + (b.to !== undefined ? `, moves to x ${b.to}` : "") + (b.say ? `\n"${b.say}"` : "");
        lane.appendChild(el);
      }
    }
    const cam = row("cam", sc.shots.length ? "Shots: each block is one framing; each boundary is a cut" : "Camera keys");
    sc.shots.forEach((sh, i) => {
      const end = shotEnd(sc, sh);
      const el = document.createElement("i");
      el.className = "shot";
      el.style.left = `${(sh.at / sc.duration) * 100}%`;
      el.style.width = `${((end - sh.at) / sc.duration) * 100}%`;
      el.style.setProperty("--a", String(0.28 + (i % 2) * 0.22));
      el.title =
        `shot ${i + 1}: ${sh.size} on ${sh.on.join(" and ")}, ${fmt(sh.at)}s to ${fmt(end)}s, subject ${sh.place}` +
        (sh.push ? `, push in ${Math.round(sh.push * 100)}%` : "") +
        (sh.via === "fade" ? ", arrives by fade" : "");
      cam.appendChild(el);
    });
    if (!sc.shots.length)
      for (const k of sc.camera) {
        const el = document.createElement("i");
        el.className = "key";
        el.style.left = `${(k.at / sc.duration) * 100}%`;
        el.title = `camera at ${fmt(k.at)}s: x ${k.x}, y ${k.y}, zoom ${k.zoom}`;
        cam.appendChild(el);
      }
  }

  function draw() {
    if (!scene) return;
    renderScene(ctx, scene, t, acts(), host.skin(), host.theme(), { mono: host.mono() });
    const f = t / scene.duration;
    scrub.value = String(Math.round(f * 1000));
    $("lanes").style.setProperty("--t", String(f));
    $("scene-time").textContent = `${fmt(t)} / ${fmt(scene.duration)}`;
  }

  function tick(dt: number) {
    if (!scene) return;
    t += dt;
    if (t >= scene.duration) {
      if (recorder) {
        t = scene.duration;
        recorder.stop();
      } else t %= scene.duration;
    }
  }

  function record() {
    if (!scene || recorder) return;
    const name = scene.id;
    const btn = $("export");
    const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 6_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      recorder = null;
      btn.setAttribute("aria-pressed", "false");
      try {
        const res = await fetch(`/__toon/export?name=${encodeURIComponent(name)}`, { method: "POST", body: new Blob(chunks, { type: "video/webm" }) });
        btn.title = res.ok ? `Saved ${await res.text()}. Click to record again` : `Could not save the clip: ${await res.text()}`;
      } catch {
        btn.title = "Could not reach the dev server to save the clip";
      }
    };
    t = 0;
    draw();
    recorder = rec;
    btn.setAttribute("aria-pressed", "true");
    btn.title = "Recording…";
    host.playFromStart();
    rec.start();
  }

  scrub.addEventListener("input", () => {
    if (!scene) return;
    t = (Number(scrub.value) / 1000) * scene.duration;
    draw();
  });
  $("scene-select").addEventListener("change", () => {
    scene = host.data().scenes.find((s) => s.id === $<HTMLSelectElement>("scene-select").value) ?? scene;
    t = 0;
    if (scene) host.useRig(scene.rig);
    lanes();
    draw();
  });
  $("export").addEventListener("click", record);

  return { apply, draw, tick, recording: () => !!recorder };
}
