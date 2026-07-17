/* ============================================================
   THROW DISTANCE CALCULATOR
   throw distance = throw ratio × screen width
   screen width (from diagonal) = diagonal × w / sqrt(w² + h²)
   ============================================================ */

const ASPECTS = {
  "16:9":   { w: 16,   h: 9   , label: "16:9 — movies, TV & streaming" },
  "2.35:1": { w: 2.35, h: 1   , label: "2.35:1 — cinemascope / \"scope\"" }
};

const SCREEN_SIZES = [
  { value: "100", label: '100" — small / cozy media room' },
  { value: "110", label: '110"' },
  { value: "120", label: '120" — most popular home cinema size' },
  { value: "135", label: '135"' },
  { value: "150", label: '150" — dedicated theater room' },
  { value: "165", label: '165"' },
  { value: "180", label: '180" — large dedicated theater' },
  { value: "200", label: '200"+ — very large / commercial-style room' },
  { value: "custom", label: "Custom size…" }
];

const THROW_PRESETS = {
  custom:  { min: null, max: null, label: "Custom (enter exact ratio)" },
  ultra:   { min: 0.25, max: 0.5,  label: "Ultra short throw — ratio 0.25:1–0.5:1" },
  short:   { min: 0.6,  max: 1.0,  label: "Short throw — ratio 0.6:1–1.0:1" },
  standard:{ min: 1.3,  max: 2.2,  label: "Standard throw — ratio 1.3:1–2.2:1" },
  long:    { min: 2.2,  max: 4.0,  label: "Long throw — ratio 2.2:1–4.0:1" }
};

let unit = "ft"; // ft | m
let aspectKey = "16:9"; // default aspect, switchable via the results-area toggle
let customPosIn = null; // set when the user drags the projector; cleared on any input change

// Cached geometry from the last draw, used to convert drag positions back to inches
let geo = null;

const $ = (id) => document.getElementById(id);

function populateSelects() {
  const sizeSel = $("screenSize");
  SCREEN_SIZES.forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s.value;
    opt.textContent = s.label;
    sizeSel.appendChild(opt);
  });

  const presetSel = $("preset");
  Object.entries(THROW_PRESETS).forEach(([key, val]) => {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = val.label;
    presetSel.appendChild(opt);
  });
  presetSel.value = "standard";
}

function setAspect(newAspect) {
  aspectKey = newAspect;
  $("aspect169").classList.toggle("active", aspectKey === "16:9");
  $("aspectScope").classList.toggle("active", aspectKey === "2.35:1");
  calculate();
}

function handleScreenSizeChange() {
  const val = $("screenSize").value;
  const customField = $("customSizeField");
  if (val === "custom") {
    customField.style.display = "block";
  } else {
    customField.style.display = "none";
    $("diagonal").value = val;
  }
  calculate();
}

function applyPreset() {
  const preset = THROW_PRESETS[$("preset").value];
  const customFields = $("customRatioFields");
  if ($("preset").value === "custom") {
    customFields.style.display = "grid";
  } else {
    customFields.style.display = "none";
    $("ratioMin").value = preset.min;
    $("ratioMax").value = preset.max;
  }
  calculate();
}

function setUnit(newUnit) {
  unit = newUnit;
  $("unitFt").classList.toggle("active", unit === "ft");
  $("unitM").classList.toggle("active", unit === "m");
  calculate(false);
}

function calculate(resetDrag = true) {
  if (resetDrag) customPosIn = null;

  const diagonalIn = parseFloat($("diagonal").value) || 0;
  const aspect = ASPECTS[aspectKey];
  const ratioMin = parseFloat($("ratioMin").value) || 0;
  const ratioMax = parseFloat($("ratioMax").value) || 0;

  const widthIn = diagonalIn * (aspect.w / Math.sqrt(aspect.w ** 2 + aspect.h ** 2));
  const heightIn = widthIn * (aspect.h / aspect.w);

  const throwMinIn = ratioMin * widthIn;
  const throwMaxIn = ratioMax * widthIn;
  const throwRecIn = (throwMinIn + throwMaxIn) / 2;
  const effectiveIn = customPosIn !== null ? customPosIn : throwRecIn;

  const convert = (inches) => unit === "ft" ? inches / 12 : inches * 0.0254;
  const unitLabel = unit === "ft" ? "ft" : "m";

  $("resWidth").textContent = `${convert(widthIn).toFixed(2)} ${unitLabel}`;
  $("resMin").textContent = `${convert(throwMinIn).toFixed(2)} ${unitLabel}`;
  $("resMax").textContent = `${convert(throwMaxIn).toFixed(2)} ${unitLabel}`;
  $("resRec").textContent = `${convert(effectiveIn).toFixed(2)} ${unitLabel}`;
  $("resHeight").textContent = `${convert(heightIn).toFixed(2)} ${unitLabel}`;
  $("recLabel").textContent = customPosIn !== null ? "Your position" : "Recommended";

  const presetHint = $("presetHint");
  if (presetHint) {
    presetHint.textContent =
      `Ratio ${ratioMin.toFixed(2)}:1–${ratioMax.toFixed(2)}:1 — a ratio, not a distance. ` +
      `On your ${diagonalIn}" screen that works out to ${convert(throwMinIn).toFixed(2)}–${convert(throwMaxIn).toFixed(2)} ${unitLabel} (see results →).`;
  }

  const roomWidthNote = $("roomNote");
  if (roomWidthNote) {
    roomWidthNote.textContent =
      `Screen: ${convert(widthIn).toFixed(2)}${unitLabel} wide × ${convert(heightIn).toFixed(2)}${unitLabel} high. ` +
      `Mount anywhere from ${convert(throwMinIn).toFixed(2)}${unitLabel} to ${convert(throwMaxIn).toFixed(2)}${unitLabel} back — drag the projector above to try a spot.`;
  }

  drawBeam(throwMinIn, throwMaxIn, effectiveIn, widthIn, heightIn, unitLabel, convert, $("preset").value);
}

function drawBeam(minIn, maxIn, recIn, widthIn, heightIn, unitLabel, convert, presetKey) {
  const svg = $("beamSvg");
  if (!svg) return;

  // Side-elevation schematic. The screen is fixed on the right.
  // Distance markers (MIN/MAX bracket) live along the TOP of the image;
  // the projector sits mid-frame on the beam, draggable between the two
  // bracket ends, with the bottom kept clear for the screen label/floor.
  const vbW = 640, vbH = 360;
  const padLeft = 60, padRight = 170;
  const screenX = vbW - padRight;
  const centerY = 205;

  // Fixed reference scale: calibrated to the longest realistic throw
  // (4.0x screen width, the top of our "long throw" preset) so every
  // projector type is plotted on the SAME ruler. Previously each preset
  // auto-stretched its own max to fill the canvas, which made an
  // ultra-short throw and a long throw look identically wide — this way
  // ultra-short genuinely renders close to the screen, and only a true
  // long-throw setup uses the full depth of the room.
  const REFERENCE_MAX_RATIO = 4.0;
  const referenceMaxIn = Math.max(maxIn, REFERENCE_MAX_RATIO * widthIn);
  const hScale = (screenX - padLeft) / referenceMaxIn;

  const minX = screenX - minIn * hScale;   // closer to the screen
  const maxX = screenX - maxIn * hScale;   // furthest from the screen
  const recX = screenX - recIn * hScale;   // current projector position

  const vScale = 2.2;
  let halfH = (heightIn * vScale) / 2;
  halfH = Math.max(28, Math.min(halfH, 85));

  const fmt = (inches) => `${convert(inches).toFixed(2)} ${unitLabel}`;

  // Top measurement zone
  const bracketY = 74;
  const valueY = 30;
  const nameY = 46;

  // Bottom zone
  const floorY = centerY + halfH + 40;
  const screenLabelY = floorY + 18;

  // Ultra-short throw projectors sit low on a console near the screen,
  // not at screen-center height like a ceiling/shelf mount used by the
  // other throw types.
  const projectorY = presetKey === "ultra" ? floorY - 14 : centerY;

  // Keep geometry available for drag-to-inches conversion
  geo = { minIn, maxIn, hScale, screenX, centerY, halfH, projectorY };

  // Always sync the viewBox to what we actually draw — a hardcoded
  // mismatch here was the cause of larger screens clipping at the bottom.
  svg.setAttribute("viewBox", `0 0 ${vbW} ${vbH}`);

  svg.innerHTML = `
    <defs>
      <linearGradient id="beamGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#e8a94c" stop-opacity="0.5"/>
        <stop offset="100%" stop-color="#e8a94c" stop-opacity="0.04"/>
      </linearGradient>
    </defs>

    <!-- floor line -->
    <line x1="${padLeft - 20}" y1="${floorY}" x2="${screenX + 20}" y2="${floorY}"
      stroke="#242938" stroke-width="1" />

    <!-- faint guide beams: image still fills the screen at min/max mount points -->
    <polygon points="${minX},${projectorY} ${screenX},${centerY - halfH} ${screenX},${centerY + halfH}"
      fill="none" stroke="#3a3f4d" stroke-width="1" stroke-dasharray="2 3" />
    <polygon points="${maxX},${projectorY} ${screenX},${centerY - halfH} ${screenX},${centerY + halfH}"
      fill="none" stroke="#3a3f4d" stroke-width="1" stroke-dasharray="2 3" />

    <!-- main beam, follows the current (draggable) projector position -->
    <polygon id="mainBeam" points="${recX},${projectorY} ${screenX},${centerY - halfH} ${screenX},${centerY + halfH}"
      fill="url(#beamGrad)" />

    <!-- screen -->
    <rect x="${screenX - 4}" y="${centerY - halfH}" width="8" height="${halfH * 2}" fill="#edeae3" rx="2" />
    <text x="${screenX}" y="${screenLabelY}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="11" text-anchor="middle">SCREEN</text>
    <text x="${screenX + 16}" y="${centerY - 6}" fill="#e8a94c" font-family="IBM Plex Mono, monospace" font-size="11" font-weight="600" text-anchor="start">${fmt(widthIn)}</text>
    <text x="${screenX + 16}" y="${centerY + 10}" fill="#e8a94c" font-family="IBM Plex Mono, monospace" font-size="11" font-weight="600" text-anchor="start">× ${fmt(heightIn)}</text>

    <!-- mounting-range bracket along the top -->
    <line x1="${maxX}" y1="${bracketY}" x2="${minX}" y2="${bracketY}" stroke="#5c6274" stroke-width="1.5" />
    <line x1="${maxX}" y1="${bracketY - 6}" x2="${maxX}" y2="${bracketY + 6}" stroke="#5c6274" stroke-width="1.5" />
    <line x1="${minX}" y1="${bracketY - 6}" x2="${minX}" y2="${bracketY + 6}" stroke="#5c6274" stroke-width="1.5" />

    ${(minX - maxX) < 90
      ? `<text x="${(minX + maxX) / 2}" y="${nameY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">MIN–MAX</text>
         <text x="${(minX + maxX) / 2}" y="${valueY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">${fmt(minIn)}–${fmt(maxIn)}</text>`
      : `<text x="${maxX}" y="${nameY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">MAX</text>
         <text x="${maxX}" y="${valueY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">${fmt(maxIn)}</text>
         <text x="${minX}" y="${nameY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">MIN</text>
         <text x="${minX}" y="${valueY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">${fmt(minIn)}</text>`
    }

    <!-- draggable projector group: everything below is in LOCAL coords,
         positioned via the group's transform so a drag only needs to
         update one attribute plus the beam polygon and a couple of labels -->
    <g id="projectorGroup" class="projector-handle" transform="translate(${recX},0)">
      <line x1="0" y1="${bracketY + 8}" x2="0" y2="${projectorY - 14}" stroke="#b23b48" stroke-width="1.5" />
      <text id="posName" x="0" y="${nameY + 28}" fill="#e2828d" font-family="IBM Plex Mono, monospace" font-size="10" font-weight="600" text-anchor="middle">${customPosLabel()}</text>
      <text id="posValue" x="0" y="${valueY + 28}" fill="#e2828d" font-family="IBM Plex Mono, monospace" font-size="10" font-weight="600" text-anchor="middle">${fmt(recIn)}</text>
      <circle cx="0" cy="${projectorY}" r="20" fill="transparent" />
      <rect class="proj-body" x="-12" y="${projectorY - 12}" width="24" height="24" rx="4" fill="#1c2029" stroke="#e8a94c" stroke-width="1.5"/>
      <circle cx="0" cy="${projectorY}" r="4" fill="#e8a94c" />
      <text x="0" y="${Math.min(projectorY + 34, floorY - 4)}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">DRAG ME</text>
    </g>
  `;

  attachDragHandlers(svg);
}

function customPosLabel() {
  return customPosIn !== null ? "YOU" : "REC";
}

// Convert a pointer event's clientX into the SVG's own user-space X,
// accounting for however the browser has scaled/positioned the element.
function clientXToSvgX(svg, clientX) {
  const pt = svg.createSVGPoint();
  pt.x = clientX;
  pt.y = 0;
  const ctm = svg.getScreenCTM();
  if (!ctm) return 0;
  return pt.matrixTransform(ctm.inverse()).x;
}

function updateProjectorPosition(newIn) {
  if (!geo) return;
  const { minIn, maxIn, hScale, screenX, centerY, halfH, projectorY } = geo;
  const clamped = Math.max(minIn, Math.min(maxIn, newIn));
  const x = screenX - clamped * hScale;

  const group = $("projectorGroup");
  const beam = $("mainBeam");
  if (!group || !beam) return;

  group.setAttribute("transform", `translate(${x},0)`);
  beam.setAttribute("points",
    `${x},${projectorY} ${screenX},${centerY - halfH} ${screenX},${centerY + halfH}`
  );

  const convert = unit === "ft" ? (inches) => inches / 12 : (inches) => inches * 0.0254;
  const unitLabel = unit === "ft" ? "ft" : "m";

  customPosIn = clamped;

  const posValue = $("posValue");
  if (posValue) posValue.textContent = `${convert(clamped).toFixed(2)} ${unitLabel}`;
  const posName = $("posName");
  if (posName) posName.textContent = "YOU";

  $("resRec").textContent = `${convert(clamped).toFixed(2)} ${unitLabel}`;
  $("recLabel").textContent = "Your position";
}

function attachDragHandlers(svg) {
  const group = $("projectorGroup");
  if (!group) return;

  let dragging = false;

  const onPointerMove = (e) => {
    if (!dragging || !geo) return;
    const localX = clientXToSvgX(svg, e.clientX);
    const newIn = (geo.screenX - localX) / geo.hScale;
    updateProjectorPosition(newIn);
  };

  const onPointerUp = () => {
    dragging = false;
    svg.classList.remove("dragging");
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
  };

  group.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    dragging = true;
    svg.classList.add("dragging");
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  populateSelects();
  $("screenSize").value = "120";
  handleScreenSizeChange();
  $("preset").value = "standard";
  applyPreset();

  ["diagonal", "ratioMin", "ratioMax"].forEach((id) => {
    $(id).addEventListener("input", calculate);
    $(id).addEventListener("change", calculate);
  });
  $("screenSize").addEventListener("change", handleScreenSizeChange);
  $("preset").addEventListener("change", applyPreset);
  $("unitFt").addEventListener("click", () => setUnit("ft"));
  $("unitM").addEventListener("click", () => setUnit("m"));
  $("aspect169").addEventListener("click", () => setAspect("16:9"));
  $("aspectScope").addEventListener("click", () => setAspect("2.35:1"));

  calculate();
});
