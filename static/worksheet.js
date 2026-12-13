"use strict";

const Worksheet = (() => {
  const $ = id => document.getElementById(id);
  const full = $("fullPinyin"), gridType = $("gridType"), copy = $("copyGridBtn"), print = $("printGridBtn");
  const dialog = $("printSettings"), form = $("worksheetForm");
  const mode = $("printMode"), direction = $("printDirection"), count = $("printLineSize"), paper = $("printPaper");
  const strokes = $("printStrokes"), status = $("printStatus"), submit = $("printSubmit"), cancel = $("printCancel");
  const sheet = $("printSheet"), pageStyle = $("worksheetPageStyle");
  const preview = $("printPreview"), previewPages = $("previewPages"), previewPrint = $("previewPrint");
  const columnsControl = $("fullColumns"), fontControl = $("fullFontSize");
  const sheetLimit = 1000, imageLimit = 400, strokeLimit = 120;
  const sampleData = new Map();
  const gridLabels = {tian:"田字格", mi:"米字格", square:"方格"};
  let data = [], type = "tian", printJob, pageWidth = 210, screenColumns = 0, activeMenu;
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
    const gap = parseFloat(style.columnGap) || 0;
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
  function displayChar(value) { return ({" ":"␠","\n":"↵","\r":"↵","\t":"⇥"})[value] ?? value; }
  function displayPinyin(value) { return value === " " ? "空格" : value; }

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
    const tile = element("div", "writing-grid");
    const guide = element("div", "pinyin-guide");
    guide.appendChild(element("span", "", displayPinyin(item.pinyin ?? "")));
    const square = element("div", "hanzi-square" + (grid === "mi" ? " has-diagonals" : grid === "square" ? " plain-square" : ""));
    if (grid === "mi") {
      const diagonal = element("i", "grid-diagonals");
      diagonal.setAttribute("aria-hidden", "true");
      square.appendChild(diagonal);
    }
    square.appendChild(paths ? strokeGraphic(paths) : element("span", "", displayChar(item.char ?? "")));
    tile.append(guide, square);
    return tile;
  }

  function render(items) {
    data = items;
    const fragment = document.createDocumentFragment();
    for (const item of data) fragment.appendChild(card(item));
    full.replaceChildren(fragment);
    full.classList.remove("placeholder");
    copy.disabled = print.disabled = !data.length;
    fitColumns();
  }
  function clear() {
    data = [];
    copy.disabled = print.disabled = true;
    fitColumns();
  }
  function styledSelect(select) {
    const wrap = element("div", "uniform-select");
    const trigger = element("button", "uniform-select-trigger");
    const list = element("div", "uniform-select-menu");
    const label = select.getAttribute("aria-label") || select.labels?.[0]?.textContent || "";
    list.id = select.id + "-menu";
    list.hidden = true;
    list.setAttribute("role","listbox");
    list.setAttribute("aria-label",label);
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
      trigger.setAttribute("aria-label",label + "：" + summary);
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
      trigger.setAttribute("aria-expanded","true");
      options[Math.max(0,select.selectedIndex)]?.focus({preventScroll:true});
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
  }

  [gridType, mode, direction, paper].forEach(styledSelect);
  document.addEventListener("pointerdown", event => { if (activeMenu && !activeMenu.wrap.contains(event.target)) activeMenu.close(); });
  gridType.addEventListener("change", () => {
    if (!Object.hasOwn(gridLabels,gridType.value)) return;
    type = gridType.value;
    try { localStorage.setItem("pinyin.gridType", type); } catch {}
    if (data.length) render(data);
  });

  function imageBlob(items, grid, columns, fontScale) {
    const cols = Math.min(columns || 8, items.length);
    const width = 112, height = 150, gap = 8, padding = 9;
    const logicalWidth = cols * (width + gap) - gap + padding * 2;
    const logicalHeight = Math.ceil(items.length / cols) * (height + gap) - gap + padding * 2;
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
    items.forEach((item, index) => {
      const x = padding + (width + gap) * (index % cols);
      const y = padding + (height + gap) * Math.floor(index / cols);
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
      ctx.fillText(displayPinyin(item.pinyin), centerX, y + 19, width - 4);
      ctx.font = (60 * fontScale) + 'px KaiTi, "Kaiti SC", STKaiti, "Noto Serif CJK SC", SimSun, serif';
      ctx.fillText(displayChar(item.char), centerX, centerY + 2, width - 4);
    });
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
    const {vertical, practice, landscape, perLine, withStrokes, grid} = options;
    const size = landscape ? [297, 210] : [210, 297];
    const width = size[0] - 25, height = size[1] - 35;
    const cell = Math.min(19, (vertical ? height / 1.32 : width) / perLine);
    const groupSize = vertical ? cell : cell * 1.32;
    const groupsPerPage = Math.max(1, Math.floor(((vertical ? width : height) + 2) / (groupSize + 2)));
    const lineTotal = practice
      ? items.reduce((sum, item) => sum + Math.ceil((1 + (paths.get(item.char)?.length ?? 0)) / perLine), 0)
      : Math.ceil(items.length / perLine);
    if (Math.ceil(lineTotal / groupsPerPage) > 150) throw new Error("此版式需要超过 150 页。请调大每行格数，或分段打印。");
    const groups = [];
    if (practice) {
      for (const item of items) {
        const samples = [card(item, null, grid)];
        const path = paths.get(item.char) ?? [];
        for (let i = 1; i <= path.length; i++) samples.push(card({}, path.slice(0, i), grid));
        for (const line of chunks(samples, perLine)) {
          while (line.length < perLine) line.push(card({}, null, grid));
          groups.push(line);
        }
      }
    } else {
      for (const line of chunks(items, perLine)) groups.push(line.map(item => card(item, null, grid)));
    }
    const missing = withStrokes ? new Set(items.map(item => item.char).filter(char => isHan(char) && !paths.has(char))).size : 0;
    const pages = chunks(groups, groupsPerPage);
    const documentPages = document.createDocumentFragment();
    pages.forEach((page, index) => {
      const wrapper = element("section", "worksheet-page" + (vertical ? " vertical" : ""));
      wrapper.style.setProperty("--cell", cell.toFixed(3) + "mm");
      const title = "拼音练字纸 · " + (index + 1) + "/" + pages.length +
        (withStrokes ? " · 笔顺：Hanzi Writer Data" + (missing ? "（" + missing + " 个不同汉字暂无笔顺）" : "") : "");
      wrapper.appendChild(element("header", "worksheet-page-header", title));
      const lines = element("div", "worksheet-lines");
      page.forEach(cells => {
        const line = element("div", "worksheet-line");
        line.append(...cells); lines.appendChild(line);
      });
      wrapper.appendChild(lines); documentPages.appendChild(wrapper);
    });
    sheet.replaceChildren(documentPages);
    pageWidth = size[0];
    sheet.style.setProperty("--sheet-width", size[0] + "mm");
    sheet.style.setProperty("--sheet-height", size[1] + "mm");
    $("previewSummary").textContent = "A4 " + (landscape ? "横向" : "纵向") + " · " + pages.length + " 页 · " + gridLabels[grid];
    pageStyle.textContent = "@page { size:A4 " + (landscape ? "landscape" : "portrait") + "; margin:12mm; }";
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const items = [...data], perLine = Number(count.value);
    if (printJob || !items.length || !Number.isInteger(perLine) || perLine < 1 || perLine > 20) return;
    if (items.length > sheetLimit) { status.textContent = "单次最多打印 1000 格，请分段转换后再打印。"; return; }
    const options = {vertical:direction.value === "vertical", practice:mode.value === "practice",
      landscape:paper.value === "landscape", perLine, grid:type,
      withStrokes:mode.value === "practice" && strokes.checked};
    if (options.withStrokes && new Set(items.map(item => item.char).filter(isHan)).size > strokeLimit) {
      status.textContent = "笔顺每次最多查询 120 个不同汉字，请分段打印，或取消勾选笔顺。"; return;
    }
    const job = new AbortController();
    printJob = job; submit.disabled = true;
    try {
      const paths = options.withStrokes ? await loadStrokes(items, job.signal) : new Map();
      if (job.signal.aborted) return;
      printLayout(items, options, paths);
      if (job.signal.aborted) return;
      dialog.close();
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

  function restorePreview() {
    document.body.classList.remove("worksheet-print");
    if (sheet.parentNode !== previewPages) previewPages.appendChild(sheet);
    previewPrint.disabled = false;
  }
  previewPrint.addEventListener("click", async () => {
    if (!preview.open || !sheet.childElementCount) return;
    previewPrint.disabled = true;
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      if (!preview.open) return;
      document.body.appendChild(sheet);
      document.body.classList.add("worksheet-print");
      window.print();
    } catch {
      restorePreview();
      showMessage("无法打开打印窗口，请检查浏览器设置。", true);
    } finally {
      if (!document.body.classList.contains("worksheet-print")) previewPrint.disabled = false;
    }
  });
  window.addEventListener("afterprint", restorePreview);
  return {render, clear, showDefinitionStrokes, closeDefinitionStrokes};
})();
