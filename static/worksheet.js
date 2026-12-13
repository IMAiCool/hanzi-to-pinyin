"use strict";

const Worksheet = (() => {
  const $ = id => document.getElementById(id);
  const full = $("fullPinyin"), gridType = $("gridType"), copy = $("copyGridBtn"), print = $("printGridBtn");
  const dialog = $("printSettings"), form = $("worksheetForm");
  const mode = $("printMode"), direction = $("printDirection"), count = $("printLineSize"), paper = $("printPaper");
  const fontSize = $("printFontSize"), marginFields = ["Top","Right","Bottom","Left"].map(side => $("printMargin"+side));
  const selectToggle = $("bulkSelectToggle"), selectionBar = $("bulkActions"), selectedCount = $("bulkCount");
  const selected = new Set(), masks = new WeakMap();
  let selecting = false, printStyle;
  const strokes = $("printStrokes"), status = $("printStatus"), submit = $("printSubmit"), cancel = $("printCancel");
  const sheet = $("printSheet");
  const preview = $("printPreview"), previewPages = $("previewPages"), previewPrint = $("previewPrint");
  const columnsControl = $("fullColumns"), fontControl = $("fullFontSize");
  const sheetLimit = 1000, imageLimit = 400, strokeLimit = 120;
  const sampleData = new Map(), tileModels = new WeakMap();
  const gridLabels = {tian:"田字格", mi:"米字格", square:"方格"};
  let data = [], type = "tian", printJob, pageWidth = 210, worksheetWidth = 0, screenColumns = 0, activeMenu;
  try {
    const savedGrid = localStorage.getItem("pinyin.gridType");
    if (Object.hasOwn(gridLabels, savedGrid)) type = savedGrid;
    const savedColumns = Number(localStorage.getItem("pinyin.fullColumns"));
    if (Number.isInteger(savedColumns) && savedColumns >= 1 && savedColumns <= 20) columnsControl.value = String(savedColumns);
    const savedFont = localStorage.getItem("pinyin.fullFontSize");
    if (["75","100","125","140"].includes(savedFont)) fontControl.value = savedFont;
  } catch {}
  gridType.value = type;

  function fitColumns() {
    const requested = Number(columnsControl.value);
    const hint = $("fullColumnsHint");
    full.classList.toggle("fixed-grid-columns", Boolean(requested));
    hint.hidden = true;
    screenColumns = 0;
    if (!requested || !full.clientWidth) return;
    const style = getComputedStyle(full);
    const available = full.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const gap = parseFloat(style.getPropertyValue("--result-gap")) || 0;
    const fit = Math.max(1, Math.floor((available + gap) / (46 + gap)));
    screenColumns = Math.min(requested, fit);
    full.style.setProperty("--result-cols", screenColumns);
    full.style.setProperty("--result-col-width", "calc(" + (100/screenColumns) + "% - var(--result-gap) * " + ((screenColumns-1)/screenColumns) + ")");
    if (data.length && screenColumns < requested) {
      const notice = "当前宽度每行最多显示 " + screenColumns + " 字";
      if (hint.textContent !== notice) hint.textContent = notice;
      hint.hidden = false;
    }
  }

  function applyScreenLayout() {
    full.style.setProperty("--grid-font-scale", Number(fontControl.value) / 100);
    fitColumns();
    try {
      localStorage.setItem("pinyin.fullColumns", columnsControl.value);
      localStorage.setItem("pinyin.fullFontSize", fontControl.value);
    } catch {}
  }
  columnsControl.addEventListener("change", applyScreenLayout);
  fontControl.addEventListener("change", applyScreenLayout);
  if (window.ResizeObserver) new ResizeObserver(fitColumns).observe(full);
  window.addEventListener("resize", fitColumns);
  applyScreenLayout();

  function element(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const isSpace = value => /^[\s\u200B\u2060]$/u.test(value ?? "");
  const isBreak = value => /^[\r\n\u2028\u2029]$/u.test(value);
  const pinyinText = item => masks.get(item)?.pinyin ? "" : item.pinyin ?? "";
  const hanziText = item => masks.get(item)?.hanzi ? "" : item.char ?? "";
  const blank = {char:" "};
  function sourceLines(items) {
    const lines = [[]];
    for (let i=0; i<items.length; i++) {
      const item = items[i];
      if (isBreak(item.char)) {
        if (item.char === "\r" && items[i+1]?.char === "\n") i++;
        lines.push([]);
      } else lines.at(-1).push(item);
    }
    return lines;
  }
  function wrappedLines(items, cols) {
    return sourceLines(items).flatMap(line => line.length ? chunks(line, cols) : [[blank]]);
  }

  function strokeGraphic(paths) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "stroke-sample");
    svg.setAttribute("viewBox", "0 0 1024 1024");
    svg.setAttribute("aria-hidden", "true");
    const group = document.createElementNS(ns, "g");
    group.setAttribute("transform", "translate(0 900) scale(1 -1)");
    for (const path of paths) {
      const node = document.createElementNS(ns, "path");
      node.setAttribute("d", path);
      group.appendChild(node);
    }
    svg.appendChild(group);
    return svg;
  }

  function card(item = {}, paths, grid = type) {
    const space = isSpace(item.char);
    const tile = element("div", "writing-grid" + (space ? " blank-grid" : ""));
    const guide = element("div", "pinyin-guide");
    guide.appendChild(element("span", "", pinyinText(item)));
    const square = element("div", "hanzi-square" + (grid === "mi" ? " has-diagonals" : grid === "square" ? " plain-square" : ""));
    if (grid === "mi") {
      const diagonal = element("i", "grid-diagonals");
      diagonal.setAttribute("aria-hidden", "true");
      square.appendChild(diagonal);
    }
    square.appendChild(paths ? strokeGraphic(paths) : element("span", "", hanziText(item)));
    tile.append(guide, square);
    tileModels.set(tile, {space, pinyin:pinyinText(item), hanzi:hanziText(item), paths, grid});
    return tile;
  }

  const selectable = item => !isSpace(item.char) && Boolean(item.char);
  function updateSelection() {
    selectToggle.disabled = !data.some(selectable);
    selectToggle.setAttribute("aria-pressed", String(selecting));
    selectionBar.hidden = !selecting;
    selectedCount.textContent = "已选 " + selected.size + " 项";
    selectionBar.querySelectorAll("[data-mask]").forEach(button => button.disabled = !selected.size);
  }
  function render(items) {
    if (items !== data) { selecting = false; selected.clear(); }
    data = items;
    const fragment = document.createDocumentFragment();
    for (const sourceLine of sourceLines(data)) {
      const row = element("div", "result-line");
      for (const item of sourceLine.length ? sourceLine : [blank]) {
        const tile = card(item);
        if (selecting && selectable(item)) {
          const control = element("input", "grid-select-check");
          control.type = "checkbox";
          control.checked = selected.has(item);
          control.setAttribute("aria-label", "选择第 " + item.index + " 项");
          control.addEventListener("change", () => {
            if (control.checked) selected.add(item); else selected.delete(item);
            updateSelection();
          });
          const label = element("label", "selectable-grid");
          label.append(control,tile);
          row.appendChild(label);
        } else row.appendChild(tile);
      }
      fragment.appendChild(row);
    }
    full.replaceChildren(fragment);
    full.classList.remove("placeholder");
    copy.disabled = print.disabled = !data.length;
    fitColumns();
    updateSelection();
  }
  function clear() {
    data = [];
    selected.clear(); selecting = false;
    copy.disabled = print.disabled = true;
    fitColumns();
    updateSelection();
  }
  selectToggle.addEventListener("click", () => {
    selecting = !selecting;
    if (!selecting) selected.clear();
    render(data);
  });
  $("bulkAll").addEventListener("click", () => {
    const candidates = data.filter(selectable);
    if (selected.size === candidates.length) selected.clear();
    else candidates.forEach(item => selected.add(item));
    render(data);
  });
  selectionBar.addEventListener("click", event => {
    const mask = event.target.closest("[data-mask]")?.dataset.mask;
    if (!mask) return;
    for (const item of selected) {
      if (mask === "restore") masks.delete(item);
      else masks.set(item,{...masks.get(item),[mask]:true});
    }
    render(data);
  });
  function styledSelect(select) {
    const wrap = element("div", "uniform-select");
    const trigger = element("button", "uniform-select-trigger");
    const list = element("div", "uniform-select-menu");
    const label = () => select.getAttribute("aria-label") || select.labels?.[0]?.textContent || "";
    list.id = select.id + "-menu";
    list.hidden = true;
    list.setAttribute("role","listbox");
    trigger.type = "button";
    trigger.setAttribute("aria-haspopup","listbox");
    trigger.setAttribute("aria-controls",list.id);
    trigger.setAttribute("aria-expanded","false");
    select.after(wrap);
    wrap.append(select,trigger,list);
    select.hidden = true;
    const options = Array.from(select.options, option => {
      const item = element("button", "uniform-select-option", option.textContent);
      item.type = "button";
      item.tabIndex = -1;
      item.setAttribute("role","option");
      list.appendChild(item);
      item.addEventListener("click", () => {
        select.value = option.value;
        select.dispatchEvent(new Event("change",{bubbles:true}));
        close(true);
      });
      return item;
    });
    function sync() {
      const summary = select.selectedOptions[0]?.textContent || "";
      trigger.textContent = summary;
      const name = label();
      trigger.setAttribute("aria-label",name + "：" + summary);
      list.setAttribute("aria-label",name);
      options.forEach((item, index) => item.setAttribute("aria-selected", String(index === select.selectedIndex)));
    }
    function close(focus = false) {
      list.hidden = true;
      trigger.setAttribute("aria-expanded","false");
      if (activeMenu?.wrap === wrap) activeMenu = null;
      if (focus) trigger.focus();
    }
    function open() {
      activeMenu?.close();
      activeMenu = {wrap, close};
      list.hidden = false;
      const bounds = wrap.getBoundingClientRect();
      const modal = wrap.closest("dialog")?.getBoundingClientRect();
      const below = Math.min(innerHeight,modal?.bottom ?? innerHeight) - bounds.bottom - 9;
      const above = bounds.top - Math.max(0,modal?.top ?? 0) - 9;
      const opensUp = below < Math.min(205,list.scrollHeight) && above > below;
      wrap.classList.toggle("opens-up",opensUp);
      list.style.maxHeight = Math.min(205,Math.max(40,opensUp ? above : below)) + "px";
      trigger.setAttribute("aria-expanded","true");
      const current = options[Math.max(0,select.selectedIndex)];
      if (current) {
        list.scrollTop = current.offsetTop - (list.clientHeight - current.offsetHeight) / 2;
        current.focus({preventScroll:true});
      }
    }
    trigger.addEventListener("click", () => list.hidden ? open() : close());
    trigger.addEventListener("keydown", event => {
      if (["ArrowDown","ArrowUp"].includes(event.key)) { event.preventDefault(); open(); }
    });
    list.addEventListener("keydown", event => {
      const index = options.indexOf(document.activeElement);
      const last = options.length - 1;
      const positions = {ArrowDown:Math.min(index+1,last), ArrowUp:Math.max(0,index-1), Home:0, End:last};
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
      else if (Object.hasOwn(positions,event.key)) { event.preventDefault(); options[positions[event.key]]?.focus(); }
    });
    wrap.addEventListener("focusout", event => { if (!wrap.contains(event.relatedTarget)) close(); });
    select.addEventListener("change", sync);
    sync();
    return sync;
  }

  [gridType, columnsControl, fontControl, mode, direction, paper, fontSize].forEach(styledSelect);
  const syncCountSelect = styledSelect(count);
  document.addEventListener("pointerdown", event => { if (activeMenu && !activeMenu.wrap.contains(event.target)) activeMenu.close(); });
  gridType.addEventListener("change", () => {
    if (!Object.hasOwn(gridLabels,gridType.value)) return;
    type = gridType.value;
    try { localStorage.setItem("pinyin.gridType", type); } catch {}
    if (data.length) render(data);
  });

  function imageBlob(items, grid, columns, fontScale) {
    const rows = wrappedLines(items, columns || 8);
    const cols = rows.reduce((max, row) => Math.max(max,row.length),1);
    const width = 112, height = 150, gap = 8, padding = 9;
    const logicalWidth = cols * (width + gap) - gap + padding * 2;
    const logicalHeight = rows.length * (height + gap) - gap + padding * 2;
    const scale = Math.min(2, 8192 / Math.max(logicalWidth, logicalHeight), Math.sqrt(15000000 / (logicalWidth * logicalHeight)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(logicalWidth * scale);
    canvas.height = Math.floor(logicalHeight * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width / scale, canvas.height / scale);
    function line(x, y, endX, endY, color, dashed = false, thickness = 1) {
      ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = thickness;
      ctx.setLineDash(dashed ? [3, 3] : []);
      ctx.moveTo(x, y); ctx.lineTo(endX, endY); ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    rows.forEach((row,r) => row.forEach((item,n) => {
      if (isSpace(item.char)) return;
      const x = padding + (width + gap) * n;
      const y = padding + (height + gap) * r;
      const top = y + 38, centerX = x + width / 2, centerY = top + width / 2;
      const dash = "#a7afbc", edge = "#182132";
      line(x, y, x + width, y, "#8c95a5");
      for (const n of [1, 2]) line(x, y + 38 * n / 3, x + width, y + 38 * n / 3, dash, true);
      if (grid !== "square") {
        line(x, centerY, x + width, centerY, dash, true);
        line(centerX, top, centerX, top + width, dash, true);
      }
      if (grid === "mi") {
        line(x, top, x + width, top + width, dash, true);
        line(x + width, top, x, top + width, dash, true);
      }
      ctx.strokeStyle = edge; ctx.lineWidth = 2; ctx.setLineDash([]);
      ctx.strokeRect(x, top, width, width);
      ctx.fillStyle = edge; ctx.font = (25 * fontScale) + 'px Georgia, serif';
      ctx.fillText(pinyinText(item), centerX, y + 19, width - 4);
      ctx.font = (60 * fontScale) + 'px KaiTi, "Kaiti SC", STKaiti, "Noto Serif CJK SC", SimSun, serif';
      ctx.fillText(hanziText(item), centerX, centerY + 2, width - 4);
    }));
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("无法生成图片")), "image/png"));
  }
  function saveImage(blob) {
    const url = URL.createObjectURL(blob);
    const link = element("a");
    link.href = url; link.download = "拼音格.png";
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  copy.addEventListener("click", async () => {
    if (!data.length) return;
    if (data.length > imageLimit) return showMessage("复制图片每次最多 400 格，可以分段复制，或直接打印。", true);
    let png;
    try {
      png = imageBlob(data, type, screenColumns, Number(fontControl.value) / 100);
      if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error("clipboard unsupported");
      await navigator.clipboard.write([new ClipboardItem({"image/png": png})]);
      showMessage("已复制格子图片。");
    } catch {
      try {
        if (!png) throw new Error("no image");
        saveImage(await png);
        showMessage("浏览器没有允许复制图片，已改为下载 PNG。");
      } catch { showMessage("无法生成格子图片，请缩短内容重试。", true); }
    }
  });

  const STROKE_ROOTS = [
    "https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0.1/",
    "https://fastly.jsdelivr.net/npm/hanzi-writer-data@2.0.1/"
  ];
  const isHan = value => /^\p{Script=Han}$/u.test(value);
  async function lookup(char, signal) {
    if (sampleData.has(char)) return sampleData.get(char);
    for (const base of STROKE_ROOTS) {
      if (signal.aborted) return null;
      const attempt = new AbortController();
      const stop = () => attempt.abort();
      signal.addEventListener("abort", stop, {once:true});
      const timeout = setTimeout(stop, 2800);
      try {
        const response = await fetch(base + encodeURIComponent(char) + ".json",
          {signal:attempt.signal, credentials:"omit", referrerPolicy:"no-referrer"});
        if (response.status === 404) return null;
        if (!response.ok) continue;
        const payload = await response.json();
        if (Array.isArray(payload.strokes) && payload.strokes.length <= 90 && payload.strokes.length > 0 &&
            payload.strokes.every(path => typeof path === "string" && path.length < 12000 &&
              /^[Mm][MmZzLlHhVvCcSsQqTtAaEe0-9\s.,+\-]+$/.test(path))) {
          const medians = Array.isArray(payload.medians) && payload.medians.length === payload.strokes.length
            ? payload.medians.map(line => Array.isArray(line) && line.length >= 2 && line.length <= 250 &&
              line.every(point => Array.isArray(point) && point.length === 2 && point.every(n => Number.isInteger(n) && n >= -200 && n <= 1300))
              ? line : null) : [];
          const result = {strokes:payload.strokes, medians};
          sampleData.set(char, result);
          return result;
        }
      } catch {} finally {
        clearTimeout(timeout);
        signal.removeEventListener("abort", stop);
      }
    }
    return null;
  }
  async function loadStrokes(items, signal) {
    const unique = [...new Set(items.map(item => item.char).filter(isHan))];
    const paths = new Map();
    let next = 0, done = 0;
    await Promise.all(Array.from({length:Math.min(6, unique.length)}, async () => {
      while (!signal.aborted && next < unique.length) {
        const char = unique[next++];
        const result = await lookup(char, signal);
        if (result) paths.set(char, result.strokes);
        status.textContent = "正在准备笔顺 " + (++done) + "/" + unique.length + "…";
      }
    }));
    return paths;
  }

  const strokePanel = $("definitionStrokePanel"), strokeStatus = $("definitionStrokeStatus");
  const strokeContent = $("definitionStrokeContent"), playPause = $("strokePlayPause");
  let definitionJob, animations = [], animationId = 0, playing = false;
  const svgNS = "http://www.w3.org/2000/svg";

  function svgElement(tag, attributes = {}) {
    const node = document.createElementNS(svgNS, tag);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)));
    return node;
  }

  function animatedStrokes(sample) {
    const svg = svgElement("svg", {viewBox:"0 0 1024 1024", class:"animated-stroke-svg", role:"img", "aria-label":"循环笔顺动画"});
    const defs = svgElement("defs");
    const shadow = svgElement("g", {transform:"translate(0 900) scale(1 -1)", fill:"#d9dee7"});
    const active = svgElement("g", {transform:"translate(0 900) scale(1 -1)", fill:"#25324a"});
    const cycle = sample.strokes.length + 2.35;
    const duration = cycle * 440;
    const pending = [];
    sample.strokes.forEach((path, index) => {
      shadow.appendChild(svgElement("path", {d:path}));
      const ink = svgElement("path", {d:path});
      const line = sample.medians[index];
      const begin = (.5 + index) / cycle, end = (1.25 + index) / cycle;
      if (line) {
        const id = "stroke-mask-" + (++animationId);
        const mask = svgElement("mask", {id, maskUnits:"userSpaceOnUse", x:-250, y:-250, width:1550, height:1550});
        const median = svgElement("polyline", {points:line.map(point => point.join(",")).join(" "),
          fill:"none", stroke:"white", "stroke-width":220, "stroke-linecap":"round", "stroke-linejoin":"round",
          pathLength:1, "stroke-dasharray":"1 1", "stroke-dashoffset":1});
        mask.appendChild(median); defs.appendChild(mask);
        ink.setAttribute("mask", "url(#" + id + ")");
        pending.push([median, [{strokeDashoffset:1,offset:0},{strokeDashoffset:1,offset:begin},
          {strokeDashoffset:0,offset:end},{strokeDashoffset:0,offset:.98},{strokeDashoffset:1,offset:1}]]);
      } else {
        ink.style.opacity = "0";
        pending.push([ink, [{opacity:0,offset:0},{opacity:0,offset:begin},
          {opacity:1,offset:Math.min(begin+.006,end)},{opacity:1,offset:.98},{opacity:0,offset:1}]]);
      }
      active.appendChild(ink);
    });
    svg.append(defs, shadow, active);
    return {svg, pending, duration};
  }

  function closeDefinitionStrokes() {
    definitionJob?.abort();
    definitionJob = null;
    animations.forEach(animation => animation.cancel());
    animations = [];
    playing = false;
    playPause.hidden = true;
    strokeContent.replaceChildren();
    strokeStatus.textContent = "";
    strokePanel.hidden = true;
  }

  async function showDefinitionStrokes(char) {
    closeDefinitionStrokes();
    if (!isHan(char)) return;
    const job = new AbortController();
    definitionJob = job;
    strokePanel.hidden = false;
    strokeStatus.textContent = "正在加载笔顺…";
    const sample = await lookup(char, job.signal);
    if (job.signal.aborted) return;
    if (!sample) { strokeStatus.textContent = "这个字暂无可用笔顺。"; return; }
    strokeStatus.textContent = "共 " + sample.strokes.length + " 笔";
    const stage = element("div", "definition-animation");
    const {svg, pending, duration} = animatedStrokes(sample);
    stage.appendChild(svg);
    const steps = element("div", "definition-stroke-steps");
    sample.strokes.forEach((_, index) => {
      const step = element("div", "definition-stroke-step");
      step.setAttribute("aria-label", "第 " + (index + 1) + " 笔");
      step.append(strokeGraphic(sample.strokes.slice(0,index+1)), element("span", "", index+1));
      steps.appendChild(step);
    });
    strokeContent.append(stage, steps);
    if (!Element.prototype.animate) return;
    animations = pending.map(([node,keyframes]) => node.animate(keyframes, {duration,iterations:Infinity,easing:"linear"}));
    playing = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!playing) animations.forEach(animation => animation.pause());
    playPause.textContent = playing ? "暂停动画" : "播放动画";
    playPause.hidden = false;
  }

  playPause.addEventListener("click", () => {
    playing = !playing;
    animations.forEach(animation => playing ? animation.play() : animation.pause());
    playPause.textContent = playing ? "暂停动画" : "播放动画";
  });

  function updateOptions() {
    const vertical = direction.value === "vertical", practice = mode.value === "practice";
    $("printLineLabel").textContent = (vertical ? "每列" : "每行") + (practice ? "格数" : "字数");
    syncCountSelect();
    $("strokeOption").hidden = !practice;
    strokes.disabled = !practice;
    $("printHint").textContent = practice && strokes.checked
      ? "笔顺数据来自 Hanzi Writer Data；只按需查询单个汉字。笔画放不下会续行，缺少数据则保留空格。"
      : "打印时使用当前格型，支持保存为 PDF。";
  }
  [mode, direction, strokes].forEach(input => input.addEventListener("change", updateOptions));
  print.addEventListener("click", () => { status.textContent = ""; updateOptions(); dialog.showModal(); });
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => printJob?.abort());

  function chunks(items, size) {
    const result = [];
    for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
    return result;
  }

  function printLayout(items, options, paths) {
    const {vertical, practice, landscape, perLine, withStrokes, grid, margins, fontScale} = options;
    const [top,right,bottom,left] = margins;
    const size = landscape ? [297, 210] : [210, 297];
    const width = size[0] - left - right, height = size[1] - top - bottom;
    const cell = Math.floor(Math.min(19, (vertical ? height / 1.32 : width) / perLine) * 1000) / 1000;
    const groupSize = vertical ? cell : cell * 1.32;
    const groupsPerPage = Math.max(1, Math.floor(((vertical ? width : height) + 2) / (groupSize + 2)));
    const groups = [];
    if (practice) {
      for (const line of sourceLines(items)) {
        if (!line.length) { groups.push([{item:blank}]); continue; }
        let run = [];
        const flush = () => {
          for (const part of chunks(run,perLine)) groups.push(part);
          run = [];
        };
        for (const item of line) {
          if (!isHan(item.char)) { run.push({item}); continue; }
          // Keep leading indentation in the first practice row when it fits.
          if (run.some(model => !isSpace(model.item.char)) || run.length >= perLine) flush();
          const samples = [...run,{item}];
          run = [];
          const path = masks.get(item)?.hanzi ? [] : paths.get(item.char) ?? [];
          for (let i = 1; i <= path.length; i++) samples.push({paths:path.slice(0,i)});
          for (const part of chunks(samples, perLine)) {
            while (part.length < perLine) part.push({});
            groups.push(part);
          }
        }
        flush();
      }
    } else {
      for (const line of wrappedLines(items,perLine)) groups.push(line.map(item => ({item})));
    }
    if (Math.ceil(groups.length / groupsPerPage) > 150) throw new Error("此版式需要超过 150 页。请调大每行格数、缩小边距或分段打印。");
    const missing = withStrokes ? new Set(items.filter(item => !masks.get(item)?.hanzi).map(item => item.char).filter(char => isHan(char) && !paths.has(char))).size : 0;
    const pages = chunks(groups, groupsPerPage);
    if (vertical) {
      const maxColumns = Math.max(...pages.map(page => page.length));
      worksheetWidth = maxColumns*cell + (maxColumns-1)*2;
    } else {
      const maxCells = groups.reduce((max, line) => Math.max(max,line.length),0);
      worksheetWidth = maxCells*cell;
    }
    printStyle = {left,right,top,bottom,fontScale};
    sheet.style.setProperty("--worksheet-width", worksheetWidth + "mm");
    sheet.style.setProperty("--paper-padding", margins.map(value => value + "mm").join(" "));
    sheet.style.setProperty("--print-font-scale", fontScale);
    const documentPages = document.createDocumentFragment();
    pages.forEach(page => {
      const wrapper = element("section", "worksheet-page" + (vertical ? " vertical" : ""));
      wrapper.style.setProperty("--cell", cell.toFixed(3) + "mm");
      const lines = element("div", "worksheet-lines");
      page.forEach(cells => {
        const line = element("div", "worksheet-line");
        line.append(...cells.map(({item,paths}) => card(item,paths,grid))); lines.appendChild(line);
      });
      wrapper.appendChild(lines); documentPages.appendChild(wrapper);
    });
    sheet.replaceChildren(documentPages);
    pageWidth = size[0];
    sheet.style.setProperty("--sheet-width", size[0] + "mm");
    sheet.style.setProperty("--sheet-height", size[1] + "mm");
    $("previewSummary").textContent = "A4 " + (landscape ? "横向" : "纵向") + " · " + pages.length + " 页 · " + gridLabels[grid];
    const notice = $("previewNotice");
    notice.hidden = !withStrokes;
    notice.textContent = withStrokes ? "笔顺数据来自 Hanzi Writer Data" + (missing ? "；" + missing + " 个不同汉字暂无笔顺。" : "。") : "";
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const items = [...data], perLine = Number(count.value);
    if (printJob || !items.length || !Number.isInteger(perLine) || perLine < 1 || perLine > 20) return;
    if (items.length > sheetLimit) { status.textContent = "单次最多打印 1000 格，请分段转换后再打印。"; return; }
    const margins = marginFields.map(field => field.valueAsNumber), fontScale = Number(fontSize.value)/100;
    if (margins.some(value => !Number.isFinite(value) || value < 0 || value > 60)) return;
    const options = {vertical:direction.value === "vertical", practice:mode.value === "practice",
      landscape:paper.value === "landscape", perLine, grid:type, margins, fontScale,
      withStrokes:mode.value === "practice" && strokes.checked};
    const strokeItems = items.filter(item => !masks.get(item)?.hanzi);
    if (options.withStrokes && new Set(strokeItems.map(item => item.char).filter(isHan)).size > strokeLimit) {
      status.textContent = "笔顺每次最多查询 120 个不同汉字，请分段打印，或取消勾选笔顺。"; return;
    }
    const job = new AbortController();
    printJob = job; submit.disabled = true;
    try {
      const paths = options.withStrokes ? await loadStrokes(strokeItems, job.signal) : new Map();
      if (job.signal.aborted) return;
      printLayout(items, options, paths);
      if (job.signal.aborted) return;
      dialog.close();
      $("pdfStatus").textContent = "";
      preview.showModal();
      previewPages.scrollTop = 0;
      fitPreview();
    } catch (error) {
      status.textContent = error.message || "无法准备打印内容。";
      document.body.classList.remove("worksheet-print");
    } finally {
      printJob = null; submit.disabled = false;
    }
  });
  function fitPreview() {
    if (!preview.open) return;
    const fullWidth = pageWidth * 96 / 25.4;
    sheet.style.setProperty("--preview-scale", Math.min(1, Math.max(.2, (previewPages.clientWidth - 28) / fullWidth)));
  }
  if (window.ResizeObserver) new ResizeObserver(fitPreview).observe(previewPages);
  window.addEventListener("resize", fitPreview);
  $("previewClose").addEventListener("click", () => preview.close());
  $("previewBack").addEventListener("click", () => { preview.close(); dialog.showModal(); });

  function paintPdfTile(ctx, x, y, cell, model, fontScale) {
    const {space, pinyin, hanzi, paths, grid} = model;
    if (space) return;
    const guide = .32 * cell, top = y + guide, cx = x + cell/2, cy = top + cell/2;
    function line(x0,y0,x1,y1,weight,color,dash=[]) {
      ctx.beginPath(); ctx.lineWidth=weight; ctx.strokeStyle=color; ctx.setLineDash(dash);
      ctx.moveTo(x0,y0); ctx.lineTo(x1,y1); ctx.stroke();
    }
    const grey = "#8e96a3", dash = [.65,.65], dark = "#182132";
    line(x,y,x+cell,y,.18,grey);
    for (const n of [1,2]) line(x,y+guide*n/3,x+cell,y+guide*n/3,.18,grey,dash);
    if (grid !== "square") {
      line(x,cy,x+cell,cy,.18,grey,dash);
      line(cx,top,cx,top+cell,.18,grey,dash);
    }
    if (grid === "mi") {
      line(x,top,x+cell,top+cell,.18,grey,dash);
      line(x+cell,top,x,top+cell,.18,grey,dash);
    }
    ctx.strokeStyle=dark; ctx.lineWidth=.25; ctx.setLineDash([]);
    ctx.strokeRect(x,top,cell,cell);
    ctx.fillStyle=dark; ctx.textAlign="center"; ctx.textBaseline="middle";
    ctx.font=(cell*.23*fontScale)+'px Georgia,serif';
    ctx.fillText(pinyin,cx,y+guide/2,cell-.5);
    if (paths) {
      const span=cell*.9;
      ctx.save();
      ctx.translate(x+cell*.05,top+cell*.05+span*900/1024);
      ctx.scale(span/1024,-span/1024);
      ctx.fillStyle="#aaaaaa";
      paths.forEach(path=>ctx.fill(new Path2D(path)));
      ctx.restore();
    } else {
      ctx.font=(cell*.62*fontScale)+'px KaiTi,"Kaiti SC",STKaiti,"Noto Serif CJK SC","Songti SC",SimSun,serif';
      ctx.fillText(hanzi,cx,cy+.12,cell-.5);
    }
  }

  function snapshotPaper() {
    return Array.from(sheet.children,page=>({
      vertical:page.classList.contains("vertical"),
      cell:parseFloat(page.style.getPropertyValue("--cell")),
      lines:Array.from(page.querySelectorAll(".worksheet-line"),line=>Array.from(line.children,tile=>tileModels.get(tile)))
    }));
  }

  async function makeCleanPdf(report) {
    const pages = snapshotPaper(), wmm = pageWidth, hmm = pageWidth === 210 ? 297 : 210;
    const {left,right,top,fontScale} = printStyle;
    const startX = left + (wmm-left-right-worksheetWidth)/2;
    const endX = startX + worksheetWidth;
    const width=(wmm*72/25.4).toFixed(3), height=(hmm*72/25.4).toFixed(3);
    const dpi=180/25.4, canvas=document.createElement("canvas");
    canvas.width=Math.round(wmm*dpi); canvas.height=Math.round(hmm*dpi);
    const ctx=canvas.getContext("2d",{alpha:false});
    const offsets=[0], parts=[];
    const encoder = new TextEncoder();
    let length=0;
    function add(part) {
      const bytes=typeof part==="string" ? encoder.encode(part) : part;
      parts.push(bytes); length+=bytes.byteLength;
    }
    function object(id, content, bytes) {
      offsets[id]=length;
      add(id+" 0 obj\n"+content);
      if (bytes) { add("\nstream\n"); add(bytes); add("\nendstream"); }
      add("\nendobj\n");
    }
    add("%PDF-1.4\n");
    object(1,"<< /Type /Catalog /Pages 2 0 R >>");
    const kids=pages.map((_,i)=>(3+i*3)+" 0 R");
    object(2,"<< /Type /Pages /Count "+pages.length+" /Kids ["+kids.join(" ")+"] >>");
    for (let i=0;i<pages.length;i++) {
      report(i+1,pages.length);
      const {vertical,cell,lines}=pages[i];
      ctx.setTransform(dpi,0,0,dpi,0,0);
      ctx.fillStyle="#fff"; ctx.fillRect(0,0,wmm+.5,hmm+.5);
      const tileHeight = cell * 1.32;
      lines.forEach((line,l)=>line.forEach((model,n)=>{
        const x = vertical ? endX-cell-l*(cell+2) : startX+n*cell;
        const y = top + (vertical ? n*tileHeight : l*(tileHeight+2));
        paintPdfTile(ctx,x,y,cell,model,fontScale);
      }));
      const jpeg=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("无法生成 PDF 页面")),"image/jpeg",.94));
      const bytes=new Uint8Array(await jpeg.arrayBuffer());
      const id=3+i*3;
      const content=encoder.encode("q\n"+width+" 0 0 "+height+" 0 0 cm\n/Sheet Do\nQ");
      object(id,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+width+" "+height+"] /Resources << /XObject << /Sheet "+(id+2)+" 0 R >> >> /Contents "+(id+1)+" 0 R >>");
      object(id+1,"<< /Length "+content.length+" >>",content);
      object(id+2,"<< /Type /XObject /Subtype /Image /Width "+canvas.width+" /Height "+canvas.height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+bytes.length+" >>",bytes);
    }
    const start=length;
    add("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");
    offsets.slice(1).forEach(offset=>add(String(offset).padStart(10,"0")+" 00000 n \n"));
    add("trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n");
    canvas.width=0; canvas.height=0;
    return new Blob(parts,{type:"application/pdf"});
  }

  const downloadPdf = $("previewDownload"), pdfStatus = $("pdfStatus");
  async function presentPdf(openForPrint) {
    if (!preview.open || !sheet.childElementCount) return;
    const tab = openForPrint ? window.open("about:blank","_blank") : null;
    if (tab) tab.opener = null;
    previewPrint.disabled = downloadPdf.disabled = true;
    try {
      const pdf=await makeCleanPdf((page,total)=>{pdfStatus.textContent="正在生成 PDF "+page+"/"+total+"…";});
      const url=URL.createObjectURL(pdf);
      if (tab && !tab.closed) {
        tab.location.replace(url);
        pdfStatus.textContent="PDF 已打开，请用查看器的打印按钮。";
      } else {
        const link=element("a");
        link.href=url; link.download="拼音练习.pdf";
        document.body.appendChild(link); link.click(); link.remove();
        pdfStatus.textContent="已下载 PDF，可打开后打印。";
      }
      setTimeout(()=>URL.revokeObjectURL(url),300000);
    } catch {
      if (tab && !tab.closed) tab.close();
      pdfStatus.textContent="未能生成 PDF，请减少内容后重试。";
    } finally {
      previewPrint.disabled = downloadPdf.disabled = false;
    }
  }
  previewPrint.addEventListener("click", ()=>presentPdf(true));
  downloadPdf.addEventListener("click", ()=>presentPdf(false));
  return {render, clear, showDefinitionStrokes, closeDefinitionStrokes};
})();
