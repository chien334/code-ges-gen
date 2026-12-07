/// <reference lib="dom" />

const SVG_NS = "http://www.w3.org/2000/svg";

export type IconName =
  | "plus"
  | "chevronDown"
  | "chevronRight"
  | "panelRight"
  | "moreVertical"
  | "send"
  | "stop"
  | "paperclip"
  | "file"
  | "folder"
  | "terminal"
  | "diagnostics"
  | "gitDiff"
  | "image"
  | "check"
  | "x"
  | "spinner"
  | "copy"
  | "insert"
  | "diff"
  | "fork"
  | "revert"
  | "play"
  | "pause"
  | "trash"
  | "refresh"
  | "settings"
  | "shield"
  | "sparkles"
  | "bot"
  | "cpu"
  | "globe"
  | "clock"
  | "search"
  | "externalLink"
  | "warning"
  | "info"
  | "lock"
  | "logOut"
  | "user"
  | "key";

type SvgShape =
  | { readonly tag: "path"; readonly d: string; readonly fill?: string }
  | { readonly tag: "circle"; readonly cx: string; readonly cy: string; readonly r: string }
  | { readonly tag: "rect"; readonly x: string; readonly y: string; readonly width: string; readonly height: string; readonly rx?: string }
  | { readonly tag: "polyline"; readonly points: string }
  | { readonly tag: "line"; readonly x1: string; readonly y1: string; readonly x2: string; readonly y2: string };

const ICON_SHAPES: Readonly<Record<IconName, readonly SvgShape[]>> = {
  plus: [{ tag: "path", d: "M8 3.25v9.5M3.25 8h9.5" }],
  chevronDown: [{ tag: "polyline", points: "4 6 8 10 12 6" }],
  chevronRight: [{ tag: "polyline", points: "6 4 10 8 6 12" }],
  panelRight: [
    { tag: "rect", x: "2", y: "2.5", width: "12", height: "11", rx: "2" },
    { tag: "line", x1: "10", y1: "2.5", x2: "10", y2: "13.5" },
  ],
  moreVertical: [
    { tag: "circle", cx: "8", cy: "3.5", r: "1" },
    { tag: "circle", cx: "8", cy: "8", r: "1" },
    { tag: "circle", cx: "8", cy: "12.5", r: "1" },
  ],
  send: [{ tag: "path", d: "M8 12.5V3.5M4.25 7.25 8 3.5l3.75 3.75" }],
  stop: [{ tag: "rect", x: "4.5", y: "4.5", width: "7", height: "7", rx: "1.25" }],
  paperclip: [
    { tag: "path", d: "M10.75 5.25 6.5 9.5a1.5 1.5 0 0 0 2.12 2.12l4.6-4.6a2.75 2.75 0 0 0-3.89-3.89L4.4 8.06a4 4 0 0 0 5.66 5.66l3.94-3.94" },
  ],
  file: [
    { tag: "path", d: "M4 2.5h5.25L12.5 5.75V13.5H4V2.5Z" },
    { tag: "polyline", points: "9 2.5 9 6 12.5 6" },
  ],
  folder: [
    { tag: "path", d: "M2.5 4.25A1.25 1.25 0 0 1 3.75 3h2.6l1.3 1.5h4.6a1.25 1.25 0 0 1 1.25 1.25v6a1.25 1.25 0 0 1-1.25 1.25h-8.5A1.25 1.25 0 0 1 2.5 11.75v-7.5Z" },
  ],
  terminal: [
    { tag: "rect", x: "2", y: "3", width: "12", height: "10", rx: "1.75" },
    { tag: "polyline", points: "5 6.5 7 8 5 9.5" },
    { tag: "line", x1: "8.25", y1: "9.75", x2: "11", y2: "9.75" },
  ],
  diagnostics: [
    { tag: "circle", cx: "8", cy: "8", r: "5.75" },
    { tag: "line", x1: "8", y1: "5", x2: "8", y2: "8.25" },
    { tag: "circle", cx: "8", cy: "10.75", r: "0.75" },
  ],
  gitDiff: [
    { tag: "circle", cx: "4.5", cy: "4", r: "1.5" },
    { tag: "circle", cx: "11.5", cy: "12", r: "1.5" },
    { tag: "path", d: "M4.5 5.5v6.5M11.5 10.5V6a2 2 0 0 0-2-2H8" },
    { tag: "polyline", points: "9.5 2.5 8 4 9.5 5.5" },
  ],
  image: [
    { tag: "rect", x: "2.25", y: "3", width: "11.5", height: "10", rx: "1.75" },
    { tag: "circle", cx: "5.75", cy: "6.25", r: "1" },
    { tag: "polyline", points: "3 11.5 6.5 8.5 9 10.75 11 9.25 13.25 11.5" },
  ],
  check: [{ tag: "polyline", points: "3.5 8.25 6.5 11.25 12.5 4.75" }],
  x: [{ tag: "path", d: "M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" }],
  spinner: [{ tag: "path", d: "M8 2.25A5.75 5.75 0 1 1 2.25 8" }],
  copy: [
    { tag: "rect", x: "5.5", y: "5.5", width: "7.5", height: "7.5", rx: "1.25" },
    { tag: "path", d: "M3.5 10.5H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5" },
  ],
  insert: [
    { tag: "path", d: "M8 2.5v8.5M4.75 7.75 8 11l3.25-3.25M3 13.5h10" },
  ],
  diff: [
    { tag: "rect", x: "2", y: "2.75", width: "5.25", height: "10.5", rx: "1" },
    { tag: "rect", x: "8.75", y: "2.75", width: "5.25", height: "10.5", rx: "1" },
    { tag: "line", x1: "3.75", y1: "6.5", x2: "5.5", y2: "6.5" },
    { tag: "path", d: "M10.5 6.5h2M11.5 5.5v2" },
  ],
  fork: [
    { tag: "circle", cx: "4.5", cy: "4", r: "1.5" },
    { tag: "circle", cx: "11.5", cy: "4", r: "1.5" },
    { tag: "circle", cx: "8", cy: "12", r: "1.5" },
    { tag: "path", d: "M4.5 5.5v1a2 2 0 0 0 2 2h3a2 2 0 0 0 2-2v-1M8 8.5v2" },
  ],
  revert: [
    { tag: "polyline", points: "5 4 2.5 6.5 5 9" },
    { tag: "path", d: "M2.75 6.5H9.5a3.5 3.5 0 1 1 0 7H6" },
  ],
  play: [{ tag: "path", d: "M5 3.5 12.5 8 5 12.5V3.5Z" }],
  pause: [
    { tag: "line", x1: "5.75", y1: "3.75", x2: "5.75", y2: "12.25" },
    { tag: "line", x1: "10.25", y1: "3.75", x2: "10.25", y2: "12.25" },
  ],
  trash: [
    { tag: "path", d: "M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.75 8.5h5.5l.75-8.5" },
  ],
  refresh: [
    { tag: "path", d: "M13 8a5 5 0 1 1-1.35-3.42" },
    { tag: "polyline", points: "13 2.75 13 5.5 10.25 5.5" },
  ],
  settings: [
    { tag: "circle", cx: "8", cy: "8", r: "2.25" },
    { tag: "path", d: "M8 2.25v1.5M8 12.25v1.5M3.93 3.93l1.06 1.06M11.01 11.01l1.06 1.06M2.25 8h1.5M12.25 8h1.5M3.93 12.07l1.06-1.06M11.01 4.99l1.06-1.06" },
  ],
  shield: [{ tag: "path", d: "M8 2.25 13 4.25v3.5c0 3.1-2.1 5.15-5 6-2.9-.85-5-2.9-5-6v-3.5l5-2Z" }],
  sparkles: [
    { tag: "path", d: "M8 2.25 9.2 5.8 12.75 7 9.2 8.2 8 11.75 6.8 8.2 3.25 7 6.8 5.8 8 2.25Z" },
    { tag: "path", d: "M12.25 10.75v2.5M11 12h2.5" },
  ],
  bot: [
    { tag: "rect", x: "2.75", y: "4.75", width: "10.5", height: "8", rx: "2" },
    { tag: "line", x1: "8", y1: "2.25", x2: "8", y2: "4.75" },
    { tag: "circle", cx: "6", cy: "8.5", r: "0.75" },
    { tag: "circle", cx: "10", cy: "8.5", r: "0.75" },
  ],
  cpu: [
    { tag: "rect", x: "4.25", y: "4.25", width: "7.5", height: "7.5", rx: "1.25" },
    { tag: "path", d: "M6.25 2v2.25M9.75 2v2.25M6.25 11.75V14M9.75 11.75V14M2 6.25h2.25M2 9.75h2.25M11.75 6.25H14M11.75 9.75H14" },
  ],
  globe: [
    { tag: "circle", cx: "8", cy: "8", r: "5.75" },
    { tag: "path", d: "M2.5 8h11M8 2.25c1.6 1.6 2.25 3.6 2.25 5.75S9.6 12.15 8 13.75C6.4 12.15 5.75 10.15 5.75 8S6.4 3.85 8 2.25Z" },
  ],
  clock: [
    { tag: "circle", cx: "8", cy: "8", r: "5.75" },
    { tag: "polyline", points: "8 4.75 8 8 10.5 9.5" },
  ],
  search: [
    { tag: "circle", cx: "7", cy: "7", r: "4.25" },
    { tag: "line", x1: "10.25", y1: "10.25", x2: "13.5", y2: "13.5" },
  ],
  externalLink: [
    { tag: "path", d: "M9.5 2.5h4v4M7.5 8.5l6-6M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" },
  ],
  warning: [
    { tag: "path", d: "M8 2.5 14 13H2L8 2.5Z" },
    { tag: "line", x1: "8", y1: "6.25", x2: "8", y2: "9.25" },
    { tag: "circle", cx: "8", cy: "11.1", r: "0.65" },
  ],
  info: [
    { tag: "circle", cx: "8", cy: "8", r: "5.75" },
    { tag: "line", x1: "8", y1: "7.25", x2: "8", y2: "11" },
    { tag: "circle", cx: "8", cy: "5", r: "0.7" },
  ],
  lock: [
    { tag: "rect", x: "3", y: "7.25", width: "10", height: "6.5", rx: "1.5" },
    { tag: "path", d: "M5.25 7.25V5.25a2.75 2.75 0 0 1 5.5 0v2" },
  ],
  logOut: [
    { tag: "path", d: "M6 13.5H3.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1H6" },
    { tag: "polyline", points: "10 11 13.5 8 10 5" },
    { tag: "line", x1: "6", y1: "8", x2: "13.5", y2: "8" },
  ],
  user: [
    { tag: "circle", cx: "8", cy: "5.25", r: "2.5" },
    { tag: "path", d: "M3 13.5a5 5 0 0 1 10 0" },
  ],
  key: [
    { tag: "circle", cx: "5.5", cy: "8", r: "2.5" },
    { tag: "path", d: "M8 8h5.5M11.5 8v2.25M13.5 8v1.75" },
  ],
};

function appendShape(svg: SVGSVGElement, shape: SvgShape): void {
  const el = document.createElementNS(SVG_NS, shape.tag);
  if (shape.tag === "path") {
    el.setAttribute("d", shape.d);
    if (shape.fill) {
      el.setAttribute("fill", shape.fill);
    }
  } else if (shape.tag === "circle") {
    el.setAttribute("cx", shape.cx);
    el.setAttribute("cy", shape.cy);
    el.setAttribute("r", shape.r);
  } else if (shape.tag === "rect") {
    el.setAttribute("x", shape.x);
    el.setAttribute("y", shape.y);
    el.setAttribute("width", shape.width);
    el.setAttribute("height", shape.height);
    if (shape.rx) {
      el.setAttribute("rx", shape.rx);
    }
  } else if (shape.tag === "polyline") {
    el.setAttribute("points", shape.points);
  } else if (shape.tag === "line") {
    el.setAttribute("x1", shape.x1);
    el.setAttribute("y1", shape.y1);
    el.setAttribute("x2", shape.x2);
    el.setAttribute("y2", shape.y2);
  }
  svg.appendChild(el);
}

export function createIcon(name: IconName, size = 14, className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (className) {
    svg.setAttribute("class", className);
  } else if (name === "spinner") {
    svg.setAttribute("class", "cv-spin");
  }
  for (const shape of ICON_SHAPES[name]) {
    appendShape(svg, shape);
  }
  return svg;
}

export function createLogoSvg(size = 28): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const outer = document.createElementNS(SVG_NS, "rect");
  outer.setAttribute("x", "3");
  outer.setAttribute("y", "3");
  outer.setAttribute("width", "18");
  outer.setAttribute("height", "18");
  outer.setAttribute("rx", "5");
  svg.appendChild(outer);

  const leftChevron = document.createElementNS(SVG_NS, "polyline");
  leftChevron.setAttribute("points", "10 8.5 7 12 10 15.5");
  svg.appendChild(leftChevron);

  const rightChevron = document.createElementNS(SVG_NS, "polyline");
  rightChevron.setAttribute("points", "14 8.5 17 12 14 15.5");
  svg.appendChild(rightChevron);

  return svg;
}
