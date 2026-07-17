/* ============================================================
   ROOM FIT FINDER
   Given the screen wall's width, the room's depth, and ceiling
   height, works out which screen-size x aspect x throw-type
   combinations are actually installable — checking two hard
   constraints:
     - WIDTH: the screen's full physical footprint (image + bezel)
              physically fits on the wall, and isn't so small it
              wastes the room. How much space is left on each side
              is shown, not enforced — the person can judge for
              themselves whether that's enough room for speakers.
     - DEPTH: the projector's minimum throw distance fits within
              the room's usable depth (with clearance at the back)
   Floor, ceiling, and side position are all shown as reference
   information rather than hard gates — real rooms vary too much
   (raised seating, soffits, speaker size) for a fixed minimum to
   always be right, so we flag it visually instead of failing it.
   ============================================================ */

const ASPECTS = {
  "16:9":   { w: 16,   h: 9,  label: "16:9" },
  "2.35:1": { w: 2.35, h: 1,  label: "2.35:1" }
};
const ASPECT_PREFERENCE = ["16:9", "2.35:1"]; // 16:9 wins ties, per default assumption

const SCREEN_SIZES_IN = [100, 110, 120, 135, 150, 165, 180, 200];

const THROW_PRESETS = {
  ultra:    { min: 0.25, max: 0.5, label: "Ultra short throw", short: "Ultra short" },
  short:    { min: 0.6,  max: 1.0, label: "Short throw",       short: "Short" },
  standard: { min: 1.3,  max: 2.2, label: "Standard throw",    short: "Standard" },
  long:     { min: 2.2,  max: 4.0, label: "Long throw",        short: "Long" }
};

// Prefer more common/affordable projector types when several throw
// types are viable for the same screen size.
const PRESET_PREFERENCE = ["standard", "short", "long", "ultra"];

// Assumptions not exposed as inputs (kept simple for v1).
const MIN_WIDTH_FRACTION = 0.45;  // screen should be at least 45% of the wall width
const BACK_CLEARANCE_IN = 12;     // 1ft between projector/seating and the back wall

// There's no single "correct" mounting height — recommendations vary with
// chair/seating type — so this is shown as a range band on the diagrams
// rather than a single number the person has to get exactly right. The
// screen defaults to the middle of it, but can be dragged anywhere.
const EYE_LEVEL_LOW_IN = 1.00 / 0.0254;   // 1.00m
const EYE_LEVEL_HIGH_IN = 1.20 / 0.0254;  // 1.20m
const EYE_LEVEL_DEFAULT_IN = (EYE_LEVEL_LOW_IN + EYE_LEVEL_HIGH_IN) / 2;

// A hidden buffer used only when picking the auto-recommended size, so the
// suggested screen isn't one that merely squeaks onto the wall by a
// centimetre — it doesn't affect which sizes show as viable in the table.
const RECOMMENDED_SIDE_MARGIN_IN = 0.15 / 0.0254; // 15cm

let unit = "m";
let selected = null;              // { diagonalIn, aspectKey, presetKey }
let wallGeo = null;                // cached wall-view geometry, for drag conversion
let customScreenPos = null;        // { leftIn, bottomIn } once the user drags the screen
let depthGeo = null;                // cached depth-view geometry, for projector drag
let customProjectorPosIn = null;   // set when the user drags the projector

const $ = (id) => document.getElementById(id);
const toDisplay = (inches) => unit === "ft" ? inches / 12 : inches * 0.0254;
const unitLabel = () => unit === "ft" ? "ft" : "m";
const fmt = (inches) => `${toDisplay(inches).toFixed(2)} ${unitLabel()}`;

const CONVERTIBLE_FIELD_IDS = [
  "roomWidth", "roomDepth", "roomHeight",
  "floorMargin", "ceilingMargin", "screenBorder"
];

function setUnit(newUnit) {
  if (newUnit === unit) return;
  const oldUnit = unit;

  CONVERTIBLE_FIELD_IDS.forEach((id) => {
    const val = parseFloat($(id).value);
    if (isNaN(val)) return;
    const meters = oldUnit === "ft" ? val * 0.3048 : val;
    const converted = newUnit === "ft" ? meters / 0.3048 : meters;
    $(id).value = Math.round(converted * 1000) / 1000;
  });

  unit = newUnit;
  $("unitFt").classList.toggle("active", unit === "ft");
  $("unitM").classList.toggle("active", unit === "m");

  const u = unit === "ft" ? "ft" : "m";
  $("roomWidthLabel").textContent = `Screen wall width (${u})`;
  $("roomDepthLabel").textContent = `Room depth (${u})`;
  $("roomHeightLabel").textContent = `Ceiling height (${u})`;
  $("screenBorderLabel").textContent = `Screen border / bezel, each side (${u})`;

  render();
}

// Evaluate a single screen-size x aspect x throw-type combination.
function evaluateCombo(diagonalIn, aspectKey, presetKey, roomWallIn, roomDepthIn, roomHeightIn, clearances) {
  const aspect = ASPECTS[aspectKey];
  const preset = THROW_PRESETS[presetKey];
  const { floorMarginIn, ceilingMarginIn, borderIn } = clearances;

  const imageWidthIn = diagonalIn * (aspect.w / Math.sqrt(aspect.w ** 2 + aspect.h ** 2));
  const imageHeightIn = imageWidthIn * (aspect.h / aspect.w);

  // The bezel adds to the screen's physical footprint on the wall, even
  // though the projected image itself — and the throw ratio math — only
  // cares about the image size.
  const frameWidthIn = imageWidthIn + 2 * borderIn;
  const frameHeightIn = imageHeightIn + 2 * borderIn;

  const throwMinIn = preset.min * imageWidthIn;
  const throwMaxIn = preset.max * imageWidthIn;

  const usableDepthIn = roomDepthIn - BACK_CLEARANCE_IN;

  // Only a hard physical fit matters here — how much space is left over
  // for speakers is shown on the diagram, not enforced as a minimum.
  const widthOk = frameWidthIn <= roomWallIn;
  const notTooSmall = frameWidthIn >= MIN_WIDTH_FRACTION * roomWallIn;
  const depthOk = throwMinIn <= usableDepthIn;

  // Default position: center the screen at the recommended eye level if
  // that fits without dipping below the recommended floor margin — that's
  // the more natural, ergonomic default for most screen sizes. Only for
  // screens tall enough that centering would push the bottom below the
  // floor margin do we fall back to anchoring the bottom at the margin
  // itself instead (letting the extra height grow upward rather than
  // violating the floor line).
  const centeredBottomIn = EYE_LEVEL_DEFAULT_IN - frameHeightIn / 2;
  const frameBottomIn = centeredBottomIn >= floorMarginIn ? centeredBottomIn : floorMarginIn;
  const frameTopIn = frameBottomIn + frameHeightIn;
  const eyeHeightIn = frameBottomIn + frameHeightIn / 2; // resulting screen center
  const ceilingGapActualIn = roomHeightIn - frameTopIn;
  const floorGapActualIn = frameBottomIn;
  const ceilingWarn = ceilingGapActualIn < ceilingMarginIn;
  const floorWarn = floorGapActualIn < floorMarginIn;

  const reasons = [];
  if (!widthOk) reasons.push("too wide for the wall");
  if (widthOk && !notTooSmall) reasons.push("too small for this room");
  if (!depthOk) reasons.push("needs more room depth");

  const warnings = [];
  if (ceilingWarn) warnings.push("less than recommended ceiling margin");
  if (floorWarn) warnings.push("less than recommended floor margin");

  const achievableMaxIn = Math.min(throwMaxIn, Math.max(usableDepthIn, throwMinIn));
  const recIn = (throwMinIn + achievableMaxIn) / 2;

  return {
    diagonalIn, aspectKey, presetKey,
    widthIn: imageWidthIn, heightIn: imageHeightIn,
    frameWidthIn, frameHeightIn, frameTopIn, frameBottomIn,
    throwMinIn, throwMaxIn, achievableMaxIn, recIn,
    eyeHeightIn, ceilingWarn, floorWarn,
    widthOk, notTooSmall, depthOk,
    viable: widthOk && notTooSmall && depthOk,
    reasons, warnings,
    widthClearanceIn: roomWallIn - frameWidthIn
  };
}

function buildAllCombos(roomWallIn, roomDepthIn, roomHeightIn, clearances) {
  const combos = {};
  SCREEN_SIZES_IN.forEach((diagonalIn) => {
    combos[diagonalIn] = {};
    Object.keys(ASPECTS).forEach((aspectKey) => {
      combos[diagonalIn][aspectKey] = {};
      Object.keys(THROW_PRESETS).forEach((presetKey) => {
        combos[diagonalIn][aspectKey][presetKey] = evaluateCombo(
          diagonalIn, aspectKey, presetKey, roomWallIn, roomDepthIn, roomHeightIn, clearances
        );
      });
    });
  });
  return combos;
}

// Recommends the biggest 16:9 screen that fits comfortably — using a
// hidden side margin so the suggestion isn't one that only just squeaks
// onto the wall. Falls back in stages if nothing clears that bar: first
// dropping the hidden margin (pure physical fit), then trying 2.35:1,
// so there's always a sensible recommendation whenever the table has
// any viable option at all.
function pickBest(combos, roomWallIn) {
  const sizesDesc = [...SCREEN_SIZES_IN].sort((a, b) => b - a);

  function findLargest(aspectKey, extraMarginIn) {
    for (const size of sizesDesc) {
      const atCell = combos[size][aspectKey];
      const viableKeys = Object.keys(atCell).filter((k) =>
        atCell[k].viable && atCell[k].frameWidthIn <= (roomWallIn - 2 * extraMarginIn)
      );
      if (viableKeys.length === 0) continue;
      for (const pref of PRESET_PREFERENCE) {
        if (viableKeys.includes(pref)) return atCell[pref];
      }
      return atCell[viableKeys[0]];
    }
    return null;
  }

  return findLargest("16:9", RECOMMENDED_SIDE_MARGIN_IN)
      || findLargest("16:9", 0)
      || findLargest("2.35:1", RECOMMENDED_SIDE_MARGIN_IN)
      || findLargest("2.35:1", 0)
      || null;
}

function getInputsIn() {
  const inchesPerUnit = unit === "ft" ? 12 : (1 / 0.0254);
  const num = (id) => (parseFloat($(id).value) || 0) * inchesPerUnit;

  return {
    roomWallIn: num("roomWidth"),
    roomDepthIn: num("roomDepth"),
    roomHeightIn: num("roomHeight"),
    clearances: {
      floorMarginIn: num("floorMargin"),
      ceilingMarginIn: num("ceilingMargin"),
      borderIn: num("screenBorder")
    }
  };
}

function render() {
  const { roomWallIn, roomDepthIn, roomHeightIn, clearances } = getInputsIn();

  if (roomWallIn <= 0 || roomDepthIn <= 0 || roomHeightIn <= 0) {
    $("bestCard").innerHTML = `<p class="empty-note">Enter your room's width, depth, and height to see viable combinations.</p>`;
    $("comboTableWrap").innerHTML = "";
    $("beamSvg").innerHTML = "";
    $("wallSvg").innerHTML = "";
    return;
  }

  const combos = buildAllCombos(roomWallIn, roomDepthIn, roomHeightIn, clearances);

  let combo = null;
  if (selected) {
    combo = combos[selected.diagonalIn]
      && combos[selected.diagonalIn][selected.aspectKey]
      && combos[selected.diagonalIn][selected.aspectKey][selected.presetKey];
  }
  if (!combo) {
    combo = pickBest(combos, roomWallIn);
    selected = combo ? { diagonalIn: combo.diagonalIn, aspectKey: combo.aspectKey, presetKey: combo.presetKey } : null;
    customScreenPos = null;
    customProjectorPosIn = null;
  }

  renderBestCard(combo);
  renderComboTable(combos);
  renderDiagram(combo, roomDepthIn, roomHeightIn, clearances);
  renderWallDiagram(combo, roomWallIn, roomHeightIn, clearances);
}

function renderBestCard(combo) {
  const card = $("bestCard");
  if (!combo) {
    card.innerHTML = `
      <p class="empty-note">No screen size in our list fits every constraint for this room.
      Try a deeper room, a wider room, or reduce a clearance value.</p>`;
    return;
  }

  const preset = THROW_PRESETS[combo.presetKey];
  const aspect = ASPECTS[combo.aspectKey];
  const warningNote = combo.warnings.length
    ? `<p class="warn-note">Note: ${combo.warnings.join(", ")}. Still installable — just outside the recommended margin.</p>`
    : "";
  card.innerHTML = `
    <div class="best-fit-header">
      <div class="label">${combo.viable ? "Best fit for this room" : "Closest option (not fully viable)"}</div>
      <div class="best-fit-title">${combo.diagonalIn}" ${aspect.label} &middot; ${preset.label}</div>
    </div>
    <div class="results-row">
      <div class="result-card">
        <div class="label">Screen size</div>
        <div class="value">${fmt(combo.widthIn)} <span class="mono" style="font-size:0.9rem;color:var(--text-faint);">wide</span></div>
      </div>
      <div class="result-card">
        <div class="label">Mount distance</div>
        <div class="value">${fmt(combo.recIn)}</div>
      </div>
      <div class="result-card ${combo.viable ? 'highlight' : ''}">
        <div class="label">Status</div>
        <div class="value ${combo.viable ? '' : 'warn'}" style="font-size:1.1rem;">${combo.viable ? "Fits" : combo.reasons.join(", ")}</div>
      </div>
    </div>
    ${warningNote}
  `;
}

function renderComboTable(combos) {
  const presetKeys = Object.keys(THROW_PRESETS);
  let rows = "";
  [...SCREEN_SIZES_IN].sort((a, b) => a - b).forEach((size) => {
    Object.keys(ASPECTS).forEach((aspectKey, aspectIdx) => {
      let cells = "";
      presetKeys.forEach((presetKey) => {
        const c = combos[size][aspectKey][presetKey];
        const isSelected = selected && selected.diagonalIn === size
          && selected.aspectKey === aspectKey && selected.presetKey === presetKey;
        const cellClass = [
          "combo-cell",
          c.viable ? "viable" : "not-viable",
          c.viable && c.warnings.length ? "has-warning" : "",
          isSelected ? "selected" : ""
        ].join(" ").trim();
        const title = c.viable
          ? (c.warnings.length ? `${fmt(c.recIn)} mount distance — ${c.warnings.join(", ")}` : `${fmt(c.recIn)} mount distance`)
          : c.reasons.join(", ");
        cells += `<td><button type="button" class="${cellClass}" data-size="${size}" data-aspect="${aspectKey}" data-preset="${presetKey}" title="${title}">
          ${c.viable ? "&#10003;" : "&#10005;"}
        </button></td>`;
      });
      const sizeLabel = aspectIdx === 0
        ? `<th scope="row" rowspan="2" class="size-cell">${size}"</th>`
        : "";
      rows += `<tr class="${aspectIdx === 1 ? 'aspect-row-last' : ''}">${sizeLabel}<td class="aspect-cell">${ASPECTS[aspectKey].label}</td>${cells}</tr>`;
    });
  });

  const headerCells = presetKeys.map((k) => `<th scope="col">${THROW_PRESETS[k].short}</th>`).join("");

  $("comboTableWrap").innerHTML = `
    <table class="combo-table">
      <thead><tr><th scope="col">Screen</th><th scope="col">Aspect</th>${headerCells}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;

  $("comboTableWrap").querySelectorAll(".combo-cell.viable").forEach((btn) => {
    btn.addEventListener("click", () => {
      selected = {
        diagonalIn: Number(btn.dataset.size),
        aspectKey: btn.dataset.aspect,
        presetKey: btn.dataset.preset
      };
      customScreenPos = null;
      customProjectorPosIn = null;
      render();
    });
  });
}

// ------------------------------------------------------------------
// Depth view: side elevation, screen fixed on the right, projector
// draggable between the min/max throw bracket — same interaction as
// the throw distance calculator.
// ------------------------------------------------------------------
function renderDiagram(combo, roomDepthIn, roomHeightIn, clearances) {
  const svg = $("beamSvg");
  if (!svg || !combo) { if (svg) svg.innerHTML = ""; return; }

  const vbW = 640, vbH = 420;
  const padLeft = 60, padRight = 170;
  const padTop = 100, padBottom = 60;
  const screenX = vbW - padRight;

  const hScale = (screenX - padLeft) / roomDepthIn;

  const floorY = vbH - padBottom;
  const ceilingY = padTop;
  const vScale = (floorY - ceilingY) / roomHeightIn;
  const yFromFloor = (inchesUp) => floorY - inchesUp * vScale;

  const throwMinIn = combo.throwMinIn, throwMaxIn = combo.achievableMaxIn;
  const effectiveRecIn = customProjectorPosIn !== null
    ? Math.max(throwMinIn, Math.min(throwMaxIn, customProjectorPosIn))
    : combo.recIn;

  const minX = screenX - throwMinIn * hScale;
  const maxX = screenX - throwMaxIn * hScale;
  const recX = screenX - effectiveRecIn * hScale;
  const backWallX = screenX - roomDepthIn * hScale;

  // Use the FRAME (image + bezel) for the on-screen box, since that's the
  // physical object — but the beam itself still targets the image area.
  const screenTopY = yFromFloor(combo.frameTopIn);
  const screenBottomY = yFromFloor(combo.frameBottomIn);
  const imageTopY = yFromFloor(combo.eyeHeightIn + combo.heightIn / 2);
  const imageBottomY = yFromFloor(combo.eyeHeightIn - combo.heightIn / 2);
  const screenCenterY = yFromFloor(combo.eyeHeightIn);

  const projectorY = combo.presetKey === "ultra" ? floorY - 14 : screenCenterY;

  const floorMarginY = yFromFloor(clearances.floorMarginIn);
  const ceilingMarginY = yFromFloor(roomHeightIn - clearances.ceilingMarginIn);
  const warnColor = (combo.ceilingWarn || combo.floorWarn) ? "#b23b48" : "#e8a94c";

  const bracketY = 34;
  const nameY = bracketY + 15;
  const valueY = bracketY + 32;
  const screenLabelY = floorY + 18;

  depthGeo = { throwMinIn, throwMaxIn, hScale, screenX, screenCenterY, projectorY, screenTopY, screenBottomY };

  svg.setAttribute("viewBox", `0 0 ${vbW} ${vbH}`);

  const bracketLabel = (minX - maxX) < 90
    ? `<text x="${(minX + maxX) / 2}" y="${nameY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">MIN-MAX</text>
       <text x="${(minX + maxX) / 2}" y="${valueY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">${fmt(throwMinIn)}-${fmt(throwMaxIn)}</text>`
    : `<text x="${maxX}" y="${nameY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">MAX</text>
       <text x="${maxX}" y="${valueY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">${fmt(throwMaxIn)}</text>
       <text x="${minX}" y="${nameY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">MIN</text>
       <text x="${minX}" y="${valueY}" fill="#9aa0b2" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">${fmt(throwMinIn)}</text>`;

  svg.innerHTML = `
    <defs>
      <linearGradient id="beamGrad2" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#e8a94c" stop-opacity="0.5"/>
        <stop offset="100%" stop-color="#e8a94c" stop-opacity="0.04"/>
      </linearGradient>
    </defs>

    <line x1="${backWallX}" y1="${floorY}" x2="${screenX + 20}" y2="${floorY}" stroke="#3a3f4d" stroke-width="1.5" />
    <line x1="${backWallX}" y1="${ceilingY}" x2="${screenX + 20}" y2="${ceilingY}" stroke="#242938" stroke-width="1" stroke-dasharray="3 4" />

    <line x1="${backWallX}" y1="${floorMarginY}" x2="${screenX + 20}" y2="${floorMarginY}" stroke="#5c6274" stroke-width="1" stroke-dasharray="1 4" />
    <text x="${backWallX}" y="${floorMarginY + 14}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="9" text-anchor="start">REC. FLOOR</text>
    <line x1="${backWallX}" y1="${ceilingMarginY}" x2="${screenX + 20}" y2="${ceilingMarginY}" stroke="#5c6274" stroke-width="1" stroke-dasharray="1 4" />
    <text x="${backWallX}" y="${ceilingMarginY - 6}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="9" text-anchor="start">REC. CEILING</text>

    <line x1="${backWallX}" y1="${ceilingY}" x2="${backWallX}" y2="${floorY}" stroke="#3a3f4d" stroke-width="1.5" stroke-dasharray="4 3" />
    <text x="${backWallX}" y="${screenLabelY}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">BACK WALL</text>

    <rect x="${padLeft - 20}" y="${yFromFloor(EYE_LEVEL_HIGH_IN)}" width="${backWallX - (padLeft - 20)}" height="${yFromFloor(EYE_LEVEL_LOW_IN) - yFromFloor(EYE_LEVEL_HIGH_IN)}" fill="#e8a94c" fill-opacity="0.07" />
    <line x1="${padLeft - 20}" y1="${screenCenterY}" x2="${backWallX}" y2="${screenCenterY}" stroke="#3a3f4d" stroke-width="1" stroke-dasharray="1 4" />
    <text x="${padLeft - 20}" y="${yFromFloor(EYE_LEVEL_HIGH_IN) - 6}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="9" text-anchor="start">REC. EYE LEVEL</text>

    <polygon points="${minX},${projectorY} ${screenX},${imageTopY} ${screenX},${imageBottomY}" fill="none" stroke="#3a3f4d" stroke-width="1" stroke-dasharray="2 3" />
    <polygon points="${maxX},${projectorY} ${screenX},${imageTopY} ${screenX},${imageBottomY}" fill="none" stroke="#3a3f4d" stroke-width="1" stroke-dasharray="2 3" />

    <polygon id="mainBeam" points="${recX},${projectorY} ${screenX},${imageTopY} ${screenX},${imageBottomY}" fill="url(#beamGrad2)" />

    <rect x="${screenX - 5}" y="${screenTopY}" width="10" height="${screenBottomY - screenTopY}" fill="#1c2029" stroke="${warnColor}" stroke-width="1.5" rx="2" />
    <rect x="${screenX - 3}" y="${imageTopY}" width="6" height="${imageBottomY - imageTopY}" fill="#edeae3" rx="1" />
    <text x="${screenX}" y="${screenLabelY}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="11" text-anchor="middle">SCREEN</text>
    <text x="${screenX + 16}" y="${screenCenterY - 6}" fill="#e8a94c" font-family="IBM Plex Mono, monospace" font-size="11" font-weight="600" text-anchor="start">${fmt(combo.widthIn)}</text>
    <text x="${screenX + 16}" y="${screenCenterY + 10}" fill="#e8a94c" font-family="IBM Plex Mono, monospace" font-size="11" font-weight="600" text-anchor="start">&times; ${fmt(combo.heightIn)}</text>

    <line x1="${maxX}" y1="${bracketY}" x2="${minX}" y2="${bracketY}" stroke="#5c6274" stroke-width="1.5" />
    <line x1="${maxX}" y1="${bracketY - 6}" x2="${maxX}" y2="${bracketY + 6}" stroke="#5c6274" stroke-width="1.5" />
    <line x1="${minX}" y1="${bracketY - 6}" x2="${minX}" y2="${bracketY + 6}" stroke="#5c6274" stroke-width="1.5" />
    ${bracketLabel}

    <g id="projectorGroupRF" class="projector-handle" transform="translate(${recX},0)">
      <line x1="0" y1="${bracketY + 8}" x2="0" y2="${projectorY - 14}" stroke="#b23b48" stroke-width="1.5" />
      <text id="posNameRF" x="0" y="${nameY + 28}" fill="#e2828d" font-family="IBM Plex Mono, monospace" font-size="10" font-weight="600" text-anchor="middle">${customProjectorPosIn !== null ? "YOU" : "REC"}</text>
      <text id="posValueRF" x="0" y="${valueY + 28}" fill="#e2828d" font-family="IBM Plex Mono, monospace" font-size="10" font-weight="600" text-anchor="middle">${fmt(effectiveRecIn)}</text>
      <circle cx="0" cy="${projectorY}" r="20" fill="transparent" />
      <rect class="proj-body" x="-12" y="${projectorY - 12}" width="24" height="24" rx="4" fill="#1c2029" stroke="#e8a94c" stroke-width="1.5"/>
      <circle cx="0" cy="${projectorY}" r="4" fill="#e8a94c" />
      <text x="0" y="${Math.min(projectorY + 34, floorY - 4)}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">DRAG ME</text>
    </g>
  `;

  attachProjectorDragHandlers(svg);
}

function clientToSvgPoint(svg, clientX, clientY) {
  const pt = svg.createSVGPoint();
  pt.x = clientX; pt.y = clientY;
  const ctm = svg.getScreenCTM();
  if (!ctm) return { x: 0, y: 0 };
  return pt.matrixTransform(ctm.inverse());
}

function updateProjectorPositionRF(newIn) {
  if (!depthGeo) return;
  const { throwMinIn, throwMaxIn, hScale, screenX, screenTopY, screenBottomY, projectorY } = depthGeo;
  const clamped = Math.max(throwMinIn, Math.min(throwMaxIn, newIn));
  const x = screenX - clamped * hScale;

  const group = $("projectorGroupRF");
  const beam = $("mainBeam");
  if (!group || !beam) return;

  group.setAttribute("transform", `translate(${x},0)`);
  beam.setAttribute("points", `${x},${projectorY} ${screenX},${screenTopY} ${screenX},${screenBottomY}`);

  customProjectorPosIn = clamped;
  const posValue = $("posValueRF");
  if (posValue) posValue.textContent = fmt(clamped);
  const posName = $("posNameRF");
  if (posName) posName.textContent = "YOU";
  const mountCard = $("bestCard").querySelectorAll(".result-card")[1];
  if (mountCard) mountCard.querySelector(".value").textContent = fmt(clamped);
}

function attachProjectorDragHandlers(svg) {
  const group = $("projectorGroupRF");
  if (!group) return;
  let dragging = false;

  const onMove = (e) => {
    if (!dragging || !depthGeo) return;
    const p = clientToSvgPoint(svg, e.clientX, e.clientY);
    const newIn = (depthGeo.screenX - p.x) / depthGeo.hScale;
    updateProjectorPositionRF(newIn);
  };
  const onUp = () => {
    dragging = false;
    svg.classList.remove("dragging");
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
  group.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    dragging = true;
    svg.classList.add("dragging");
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });
}

// ------------------------------------------------------------------
// Wall view: front elevation of the screen wall, with the screen
// (frame + inset image) positioned within it, live gap measurements,
// recommended floor/ceiling reference lines, and full 2D drag.
// ------------------------------------------------------------------
function renderWallDiagram(combo, roomWallIn, roomHeightIn, clearances) {
  const svg = $("wallSvg");
  if (!svg || !combo) { if (svg) svg.innerHTML = ""; return; }

  const vbW = 640, vbH = 420;
  const pad = 74;
  const usableW = vbW - pad * 2;
  const usableH = vbH - pad * 2;

  const scale = Math.min(usableW / roomWallIn, usableH / roomHeightIn);
  const wallPxW = roomWallIn * scale;
  const wallPxH = roomHeightIn * scale;
  const wallX0 = (vbW - wallPxW) / 2;
  const wallY0 = (vbH - wallPxH) / 2;

  const frameWPx = combo.frameWidthIn * scale;
  const frameHPx = combo.frameHeightIn * scale;
  const borderPx = clearances.borderIn * scale;

  const defaultLeftIn = (roomWallIn - combo.frameWidthIn) / 2;
  const defaultBottomIn = combo.frameBottomIn;

  // Dragging is allowed to overhang past the wall's physical edge (up to
  // half the screen's own size) so the person can see exactly how far
  // over it goes, rather than being invisibly snapped back to the edge.
  const overhangW = combo.frameWidthIn / 2;
  const overhangH = combo.frameHeightIn / 2;
  const minLeftIn = -overhangW;
  const maxLeftIn = Math.max(minLeftIn, roomWallIn - combo.frameWidthIn + overhangW);
  const minBottomIn = -overhangH;
  const maxBottomIn = Math.max(minBottomIn, roomHeightIn - combo.frameHeightIn + overhangH);
  const leftIn = customScreenPos
    ? Math.max(minLeftIn, Math.min(maxLeftIn, customScreenPos.leftIn))
    : Math.max(minLeftIn, Math.min(maxLeftIn, defaultLeftIn));
  const bottomIn = customScreenPos
    ? Math.max(minBottomIn, Math.min(maxBottomIn, customScreenPos.bottomIn))
    : Math.max(minBottomIn, Math.min(maxBottomIn, defaultBottomIn));

  const frameX = wallX0 + leftIn * scale;
  const frameYTop = wallY0 + (roomHeightIn - bottomIn - combo.frameHeightIn) * scale;

  const gapLeftIn = leftIn;
  const gapRightIn = roomWallIn - leftIn - combo.frameWidthIn;
  const gapTopIn = roomHeightIn - bottomIn - combo.frameHeightIn;
  const gapBottomIn = bottomIn;

  const floorMarginY = wallY0 + wallPxH - clearances.floorMarginIn * scale;
  const ceilingMarginY = wallY0 + clearances.ceilingMarginIn * scale;
  const overEdge = gapLeftIn < 0 || gapRightIn < 0 || gapTopIn < 0 || gapBottomIn < 0;
  const warnColor = (overEdge || combo.ceilingWarn || combo.floorWarn) ? "#b23b48" : "#e8a94c";
  const gapColor = (v) => v < 0 ? "#e2828d" : "#9aa0b2";

  const wallYFromFloor = (heightIn) => wallY0 + (roomHeightIn - heightIn) * scale;
  const eyeLevelTopY = wallYFromFloor(EYE_LEVEL_HIGH_IN);
  const eyeLevelBottomY = wallYFromFloor(EYE_LEVEL_LOW_IN);

  wallGeo = { roomWallIn, roomHeightIn, scale, wallX0, wallY0, wallPxW, wallPxH, combo };

  svg.setAttribute("viewBox", `0 0 ${vbW} ${vbH}`);

  svg.innerHTML = `
    <rect x="${wallX0}" y="${wallY0}" width="${wallPxW}" height="${wallPxH}" fill="none" stroke="#3a3f4d" stroke-width="1.5" />
    <text x="${wallX0}" y="${wallY0 - 14}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="start">SCREEN WALL — ${fmt(roomWallIn)} &times; ${fmt(roomHeightIn)}</text>

    <rect x="${wallX0}" y="${eyeLevelTopY}" width="${wallPxW}" height="${eyeLevelBottomY - eyeLevelTopY}" fill="#e8a94c" fill-opacity="0.07" />
    <text x="${wallX0 + wallPxW + 6}" y="${(eyeLevelTopY + eyeLevelBottomY) / 2 + 3}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="9" text-anchor="start">REC. EYE LEVEL</text>

    <line x1="${wallX0}" y1="${floorMarginY}" x2="${wallX0 + wallPxW}" y2="${floorMarginY}" stroke="#5c6274" stroke-width="1" stroke-dasharray="1 4" />
    <text x="${wallX0 + wallPxW + 6}" y="${floorMarginY + 3}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="9" text-anchor="start">REC. FLOOR</text>
    <line x1="${wallX0}" y1="${ceilingMarginY}" x2="${wallX0 + wallPxW}" y2="${ceilingMarginY}" stroke="#5c6274" stroke-width="1" stroke-dasharray="1 4" />
    <text x="${wallX0 + wallPxW + 6}" y="${ceilingMarginY + 3}" fill="#5c6274" font-family="IBM Plex Mono, monospace" font-size="9" text-anchor="start">REC. CEILING</text>

    <line x1="${wallX0}" y1="${frameYTop + frameHPx / 2}" x2="${frameX}" y2="${frameYTop + frameHPx / 2}" stroke="#5c6274" stroke-width="1" stroke-dasharray="2 3" />
    <text x="${(wallX0 + frameX) / 2}" y="${frameYTop + frameHPx / 2 - 8}" fill="${gapColor(gapLeftIn)}" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">${fmt(gapLeftIn)}</text>

    <line x1="${frameX + frameWPx}" y1="${frameYTop + frameHPx / 2}" x2="${wallX0 + wallPxW}" y2="${frameYTop + frameHPx / 2}" stroke="#5c6274" stroke-width="1" stroke-dasharray="2 3" />
    <text x="${(frameX + frameWPx + wallX0 + wallPxW) / 2}" y="${frameYTop + frameHPx / 2 - 8}" fill="${gapColor(gapRightIn)}" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="middle">${fmt(gapRightIn)}</text>

    <line x1="${frameX + frameWPx / 2}" y1="${wallY0}" x2="${frameX + frameWPx / 2}" y2="${frameYTop}" stroke="#5c6274" stroke-width="1" stroke-dasharray="2 3" />
    <text x="${frameX + frameWPx / 2 + 8}" y="${(wallY0 + frameYTop) / 2}" fill="${gapColor(gapTopIn)}" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="start">${fmt(gapTopIn)}</text>

    <line x1="${frameX + frameWPx / 2}" y1="${frameYTop + frameHPx}" x2="${frameX + frameWPx / 2}" y2="${wallY0 + wallPxH}" stroke="#5c6274" stroke-width="1" stroke-dasharray="2 3" />
    <text x="${frameX + frameWPx / 2 + 8}" y="${(frameYTop + frameHPx + wallY0 + wallPxH) / 2}" fill="${gapColor(gapBottomIn)}" font-family="IBM Plex Mono, monospace" font-size="10" text-anchor="start">${fmt(gapBottomIn)}</text>

    <g id="wallScreenGroup" class="wall-screen-handle">
      <rect x="${frameX}" y="${frameYTop}" width="${frameWPx}" height="${frameHPx}" fill="#1c2029" stroke="${warnColor}" stroke-width="2" rx="3" />
      <rect x="${frameX + borderPx}" y="${frameYTop + borderPx}" width="${Math.max(0, frameWPx - borderPx * 2)}" height="${Math.max(0, frameHPx - borderPx * 2)}" fill="#edeae3" rx="1" />
      <text x="${frameX + frameWPx / 2}" y="${frameYTop + frameHPx / 2 + 4}" fill="#1a1305" font-family="IBM Plex Mono, monospace" font-size="11" font-weight="600" text-anchor="middle">${combo.diagonalIn}&quot;</text>
    </g>
  `;

  attachWallDragHandlers(svg);
}

function attachWallDragHandlers(svg) {
  const group = $("wallScreenGroup");
  if (!group) return;

  let dragging = false;
  let grabDxIn = 0, grabDyIn = 0;

  const onPointerMove = (e) => {
    if (!dragging || !wallGeo) return;
    const p = clientToSvgPoint(svg, e.clientX, e.clientY);
    const { roomWallIn, roomHeightIn, scale, wallX0, wallY0, combo } = wallGeo;
    const leftIn = (p.x - grabDxIn - wallX0) / scale;
    const topPx = p.y - grabDyIn - wallY0;
    const bottomIn = roomHeightIn - (topPx / scale) - combo.frameHeightIn;

    const overhangW = combo.frameWidthIn / 2;
    const overhangH = combo.frameHeightIn / 2;
    const minLeftIn = -overhangW;
    const maxLeftIn = Math.max(minLeftIn, roomWallIn - combo.frameWidthIn + overhangW);
    const minBottomIn = -overhangH;
    const maxBottomIn = Math.max(minBottomIn, roomHeightIn - combo.frameHeightIn + overhangH);
    customScreenPos = {
      leftIn: Math.max(minLeftIn, Math.min(maxLeftIn, leftIn)),
      bottomIn: Math.max(minBottomIn, Math.min(maxBottomIn, bottomIn))
    };
    renderWallDiagram(combo, roomWallIn, roomHeightIn, getInputsIn().clearances);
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
    const p = clientToSvgPoint(svg, e.clientX, e.clientY);
    const rect = group.querySelector("rect");
    grabDxIn = p.x - Number(rect.getAttribute("x"));
    grabDyIn = p.y - Number(rect.getAttribute("y"));
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  const inputIds = [
    "roomWidth", "roomDepth", "roomHeight",
    "floorMargin", "ceilingMargin", "screenBorder"
  ];
  inputIds.forEach((id) => {
    $(id).addEventListener("input", () => { selected = null; customScreenPos = null; customProjectorPosIn = null; render(); });
    $(id).addEventListener("change", () => { selected = null; customScreenPos = null; customProjectorPosIn = null; render(); });
  });

  $("unitFt").addEventListener("click", () => setUnit("ft"));
  $("unitM").addEventListener("click", () => setUnit("m"));

  render();
});
