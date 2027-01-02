// Lucide's 24-unit viewBox. Stop strokes at the hollow handles so the
// background shows through in dark, hovered and inverted buttons alike.
function glyph(d, ...handles) {
  return [['path', { d }], ...handles.map(([cx, cy, r = 1.75]) => ['circle', { cx, cy, r }])]
}

// Keep the letter upright in the larger (target) zone for either side.
function position(long) {
  const entry = long ? 14.5 : 9.5
  const side = long ? 'M11 5.5V11.5H15.5' : 'M15 12.5H12a1.5 1.5 0 0 0 0 3h1.5a1.5 1.5 0 0 1 0 3h-3'
  return glyph(
    `M5.5 2.5H22.5M5.5 ${entry}H22.5M5.5 21.5H22.5${side}`,
    [3.5, 2.5],
    [3.5, entry],
    [3.5, 21.5],
  )
}

export const drawingIcons = {
  Crosshair: glyph('M12.5 1V9M12.5 15V23M1 12.5H9M15 12.5H23'),
  Slash: glyph('M4.8 19.2L19.2 4.8', [3.5, 20.5, 2], [20.5, 3.5, 2]),
  GalleryVerticalEnd: glyph(
    'M3.9 12.5L17.1 3.5M6.9 20.5L20.1 11.5M5 16L8 14M10 12.7L13 10.7M15 9.3L18 7.3',
    [2.5, 13.5],
    [18.5, 2.5],
    [5.5, 21.5],
    [21.5, 10.5],
  ),
  MoveRight: glyph('M5.5 12.5H22.5', [3.5, 12.5, 2]),
  Minus: glyph('M1.5 12.5H10.5M14.5 12.5H22.5', [12.5, 12.5, 2]),
  MoveUpRight: glyph('M4.9 18.3L13.1 11.7M15.9 9.3L22.5 4', [3.5, 19.5], [14.5, 10.5]),
  MoveDiagonal: glyph('M1.5 22.5L6 18M8.8 15.2L15.2 8.8M18 6L22.5 1.5', [7.4, 16.6], [16.6, 7.4]),
  ArrowUpRight: glyph('M4.8 19.2L21.5 2.5M13 2.5H21.5V11', [3.5, 20.5]),
  SeparatorVertical: glyph('M12.5 1.5V10.5M12.5 14.5V22.5', [12.5, 12.5, 2]),
  CrossLine: glyph('M1.5 12.5H10.5M14.5 12.5H22.5M12.5 1.5V10.5M12.5 14.5V22.5', [12.5, 12.5, 2]),

  Brush: glyph(
    'M1 21.5c4-1.6 3.8-8.7 9-8.7a4 4 0 0 1 3.7 5.6C12.3 22 8 21.5 1 21.5ZM15.5 6.5c-5.8 3.9-1 8.9 3.4 3.2L23 4',
  ),
  Highlighter: glyph('M13.5 2.5L6 10l8 8 7.5-7.5M7 11l-4.5 5.5 5 5L13 17M2 21.5H7.5'),
  Rectangle: glyph(
    'M5.3 3.5H18.7M20.5 5.3V18.7M18.7 20.5H5.3M3.5 18.7V5.3',
    [3.5, 3.5],
    [20.5, 3.5],
    [20.5, 20.5],
    [3.5, 20.5],
  ),
  RectangleHorizontal: glyph(
    'M3.9 13.2L14.2 3.8M16.8 3.8L20.2 7.2M20.2 9.8L9.8 19.2M7.2 19.2L3.8 15.8',
    [2.5, 14.5],
    [15.5, 2.5],
    [21.5, 8.5],
    [8.5, 20.5],
  ),
  Circle: glyph('M19.2 7.4A9.5 9.5 0 1 1 16.6 4.8M12.8 11.2L16.8 7.2', [11.5, 12.5], [18.1, 5.9]),
  Ellipse: glyph(
    'M3.2 15.2A10.7 5.7 -28 0 1 19 5.8M20.8 8.8A10.7 5.7 -28 0 1 5 18.2',
    [4, 16.8],
    [20, 7.2],
  ),
  Waypoints: glyph(
    'M4.5 16L8.7 6.9M11.5 6.6L16.9 12.4M19 11.8L21.1 4.9',
    [3.5, 17.5],
    [9.5, 5.5],
    [18, 13.5],
    [21.5, 3.2],
  ),
  TrendingUp: glyph('M4.6 17.3L10.5 10.5 15.5 15.5 22 5.5M16 6.5L22 5.5 23 11.5', [3.5, 18.5]),
  Triangle: glyph(
    'M4.3 18.9L11.2 4.9M12.8 4.9L19.7 18.9M5.3 20.5H18.7',
    [3.5, 20.5],
    [12, 3.5],
    [20.5, 20.5],
  ),
  Spline: glyph(
    'M2.5 16.5C2.5 10 5 5.5 10.2 5.5M13.8 5.5C19 5.5 21.5 10 21.5 16.5',
    [2.5, 18.3],
    [12, 5.5],
    [21.5, 18.3],
  ),

  ChartNoAxesGantt: glyph(
    'M1.5 2.5H22.5M1.5 8.5H18.7M1.5 13.5H22.5M5.3 20.5H22.5',
    [20.5, 8.5],
    [3.5, 20.5],
  ),
  ChartNoAxesCombined: glyph(
    'M4.5 19L10 9M12.6 8.8L16 12.3M13 2.5H22.5M16 7.5H22.5M1.5 16.5H22.5M6.5 21.5H22.5',
    [3.5, 20.5],
    [11, 7.5],
    [17.2, 13.5],
  ),
  ChartNoAxesColumn: glyph('M3.5 2V18.7M6.5 2V22M11.5 2V22M20.5 5.3V22', [3.5, 20.5], [20.5, 3.5]),
  Orbit: glyph('M13.5 10.5L18.9 5.1', [12, 12, 2], [12, 12, 6], [12, 12, 10.5]),
  Fan: glyph('M3.5 18.7V2M4.4 18.8L13 2M4.8 19.2L22 2M5.2 19.6L22 11M5.3 20.5H22', [3.5, 20.5]),
  SquareSlash: glyph(
    'M4.3 21.5H21.5V4.3M2.5 19.7V2.5H19.7M2.5 9.5H21.5M2.5 15.5H21.5M9.5 2.5V21.5M15.5 2.5V21.5',
    [2.5, 21.5],
    [21.5, 2.5],
  ),

  LongPosition: position(true),
  ShortPosition: position(false),
  ChartBar: glyph(
    'M4.5 4.3V22M4.5 5.5H15.5V9.5H20.5V13.5H16.5V17.5H11.5V21.5H4.5M4.5 9.5H15.5M4.5 13.5H16.5M4.5 17.5H11.5',
    [4.5, 2.5],
  ),
  ChartBarBig: glyph(
    'M2.5 2V22M5.5 3.5H14.5V7.5H5.5ZM5.5 9.5H20.5V13.5H5.5ZM5.5 15.5H12.5V19.5H5.5Z',
  ),
  AlignStartVertical: glyph(
    'M5.5 4.3V21.5H9.5V17.5H13.5V13.5H17.5V9.5H13.5V5.5H5.5M9.5 5.5V17.5M5.5 9.5H13.5V13.5H5.5M5.5 17.5H9.5',
    [5.5, 2.5],
  ),
  Grid2x2: glyph(
    'M3.5 2.5H11.5V6.5H15.5V10.5H19.5V14.5H15.5V18.5H11.5V21.5H3.5ZM7.5 2.5V21.5M11.5 6.5V18.5M15.5 10.5V14.5M3.5 6.5H11.5M3.5 10.5H15.5M3.5 14.5H15.5M3.5 18.5H11.5',
  ),
  AnchoredVwap: glyph(
    'M5.1 17.1C11 15 9.5 6 14 9S19.2 10.5 22 3M5.5 19.5C14 17 13 11.5 21.5 14.5',
    [3.5, 18.2],
  ),

  Type: glyph('M4.5 5.5V3.5H19.5V5.5M12.5 3.5V20.5M9 20.5H16'),
  MessageSquare: glyph(
    'M4 3.5H20Q21.5 3.5 21.5 5V15Q21.5 16.5 20 16.5H11L5 21.5V16.5H4Q2.5 16.5 2.5 15V5Q2.5 3.5 4 3.5ZM6.5 8.5H17.5M6.5 12.5H13',
  ),
  Tags: glyph('M2 12L8 5.5H21.5V18.5H8ZM9 10.5H17.5M9 14.5H14'),
  ArrowUp: glyph('M12 2L21 12H16V21.5H8V12H3Z'),
  ArrowDown: glyph('M12 22L21 12H16V2.5H8V12H3Z'),
  Ruler: glyph(
    'M1 16.5L16.5 1 23 7.5 7.5 23ZM5 12.5L7 14.5M8 9.5L11.5 13M11.5 6L13.5 8M14.5 3L18 6.5',
  ),
  MoveVertical: glyph(
    'M2.5 2.5H21.5M2.5 21.5H21.5M12.5 3V21M8 7L12.5 2.5 17 7M8 17L12.5 21.5 17 17',
  ),
  MoveHorizontal: glyph(
    'M2.5 2.5V21.5M21.5 2.5V21.5M3 12.5H21M7 8L2.5 12.5 7 17M17 8L21.5 12.5 17 17',
  ),
  PencilRuler: glyph(
    'M2.5 8V21.5H16M8 3H21V16M7 12.5H17.5M12.5 7V17.5M5.5 21.5V19M9.5 21.5V19M21 7H18.5M21 11H18.5',
  ),

  Shapes: glyph('M12 1.5L17.5 10.5H6.5ZM2.5 14.5H10.5V22.5H2.5Z', [18.5, 18.5, 4.25]),
  Magnet: glyph(
    'M4.5 20.5V10a7.5 7.5 0 0 1 15 0V20.5H15.5V10a3.5 3.5 0 0 0-7 0V20.5ZM4.5 16.5H8.5M15.5 16.5H19.5',
  ),
  PencilLine: glyph(
    'M2.5 16.5L16 3C18.5.5 23.5 5.5 21 8L7.5 21.5H2.5ZM13.5 5.5L18.5 10.5M2.5 16.5L7.5 21.5M12.5 21.5H22',
  ),
  Trash2: glyph('M2.5 5.5H21.5M5 5.5L6.5 21.5H17.5L19 5.5M8.5 5.5L9.5 2.5H14.5L15.5 5.5'),
  ChartCandlestick: glyph(
    'M4.5 5.5H9.5V18.5H4.5ZM7 2V5.5M7 18.5V22M14.5 9.5H19.5V15.5H14.5ZM17 5.5V9.5M17 15.5V19.5',
  ),
  Parentheses: glyph(
    'M2 10L8 4 13 8 21.5 1.5M2.5 21.5V16.5H6.5V21.5ZM10 21.5V13H14V21.5ZM17.5 21.5V10H21.5V21.5Z',
  ),
  OrderFlow: glyph(
    'M12.5 2V22M12.5 4.5H18.5V8.5H21.5V12.5H17.5V16.5H19.5V20.5H12.5M12.5 4.5H8.5V8.5H4.5V12.5H2.5V16.5H7.5V20.5H12.5M4.5 8.5H18.5M4.5 12.5H17.5M7.5 16.5H17.5',
  ),
}
