// The reference window ends before the first candle of the formation. A long
// body covers at least 60% of both its own range and the reference mean range.
// Price comparisons use the same scale on every bar of a multi-bar pattern.
function valid({ open, close, high, low }) {
  return (
    Number.isFinite(open) &&
    Number.isFinite(close) &&
    Number.isFinite(high) &&
    Number.isFinite(low) &&
    low <= Math.min(open, close) &&
    high >= Math.max(open, close)
  )
}

function candle(bar, sign, avg) {
  if (!valid(bar)) return null
  const o = sign * bar.open
  const c = sign * bar.close
  const h = sign * (sign > 0 ? bar.high : bar.low)
  const l = sign * (sign > 0 ? bar.low : bar.high)
  const top = Math.max(o, c)
  const bot = Math.min(o, c)
  const body = top - bot
  const range = h - l
  return {
    o,
    c,
    h,
    l,
    top,
    bot,
    body,
    range,
    mid: (o + c) / 2,
    upper: h - top,
    lower: bot - l,
    color: Math.sign(c - o),
    doji: range > 0 && body <= 0.1 * range,
    long: body > 0 && body >= 0.6 * Math.max(range, avg),
    small: body <= 0.4 * avg,
  }
}

// A paired setup is evaluated once, as if its signal were positive. For
// a negative signal we reflect price about zero, so highs become lows.
// One-sided historical formations retain their actual price geometry.
function define({ trend = 0, only = 0, guide = '', reference = true }) {
  const scale = reference ? 'Reference is the mean range of the four preceding bars.' : ''
  return (id, name, size, help, test) => ({
    id,
    name,
    histogram: true,
    levels: [0],
    help: [help, guide, scale].filter(Boolean).join(' '),
    calc(t) {
      if (t.i + 1 < size + (reference ? 4 : 0)) return NaN
      let avg = 0
      if (reference) {
        for (let k = size; k < size + 4; k++) {
          const prior = t.b(k)
          if (!valid(prior)) return NaN
          avg += (prior.high - prior.low) / 4
        }
      }
      const prior = reference ? t.b(size) : null
      const direction = trend && trend * Math.sign(prior.close - t.b(size + 3).close)
      const sign = only || !direction ? 1 : direction
      const bars = []
      for (let k = size - 1; k >= 0; k--) {
        const bar = candle(t.b(k), sign, avg)
        if (!bar) return NaN
        bars.push(bar)
      }
      if (trend && (!direction || (only && direction !== only))) return 0
      const result = test(bars, avg, sign, prior)
      return trend ? (result ? direction : 0) : result
    },
  })
}
const reversal = define({
  trend: -1,
  guide: 'Sign opposes the change across the prior four closes.',
})
const continuation = define({
  trend: 1,
  guide: 'Sign follows the change across the prior four closes.',
})
const bottom = define({
  trend: -1,
  only: 1,
  guide: '+1 after a decline across the prior four closes.',
})
const top = define({ trend: -1, only: -1, guide: '−1 after a rise across the prior four closes.' })
const decline = define({
  trend: 1,
  only: -1,
  guide: '−1 during a decline across the prior four closes.',
})
const direct = define({})
const unscaled = define({ reference: false })

const up = (a) => a.color === 1 && !a.doji
const down = (a) => a.color === -1 && !a.doji
const white = (a) => a.long && up(a)
const black = (a) => a.long && down(a)
const near = (x, y, avg) => Math.abs(x - y) <= 0.1 * avg
const inside = (a, b) => b.h < a.h && b.l > a.l
const outside = (a, b) => b.h > a.h && b.l < a.l
const harami = (a, b) => black(a) && b.small && b.top < a.o && b.bot > a.c && b.body < a.body / 2
const engulfs = (a, b) => down(a) && up(b) && b.o <= a.c && b.c >= a.o && b.body > a.body
const bare = (a) => a.long && Math.max(a.lower, a.upper) <= 0.05 * a.range
const dragonfly = (a) => a.doji && a.upper <= 0.05 * a.range
const longLegs = (a, avg) =>
  a.doji && Math.min(a.upper, a.lower) >= 0.4 * avg && Math.min(a.upper, a.lower) > 0
const spinner = (a) => !a.doji && a.body > 0 && Math.min(a.upper, a.lower) > a.body
const hammer = (a, inverted) =>
  a.body > 0 &&
  !a.doji &&
  (inverted ? a.upper : a.lower) >= 2 * a.body &&
  (inverted ? a.lower : a.upper) <= 0.1 * a.range
const star = (a, b, c) => black(a) && b.top < a.c && white(c) && c.o > b.top && c.c > a.mid
const soldiers = (a, b, c) =>
  white(a) &&
  white(b) &&
  white(c) &&
  b.o >= a.o &&
  b.o <= a.c &&
  c.o >= b.o &&
  c.o <= b.c &&
  c.c > b.c &&
  b.c > a.c &&
  [a, b, c].every((x) => x.upper <= 0.15 * x.range)
const neck = (a, b) => black(a) && up(b) && b.o < a.l
const crows = (a, b, c) => white(a) && down(b) && b.c > a.c && down(c)
const threeMethods = (a, b, c, d, e) =>
  white(a) &&
  [b, c, d].every((x) => x.small && x.range > 0 && x.body < a.body / 2) &&
  b.c > c.c &&
  c.c > d.c &&
  white(e) &&
  e.c > a.h

export default [
  // Single candles. Indecision shapes use the preceding move to label a
  // potential turn. Directional line studies use the actual body color.
  reversal(
    'doji',
    'Doji',
    1,
    'Open and close are within 10% of a nonzero range. Indecision alone does not confirm a turn.',
    ([a]) => a.doji,
  ),
  reversal(
    'dragonfly-gravestone',
    'Dragonfly / Gravestone Doji',
    1,
    'A doji near the high after a decline or near the low after a rise. The short wick is at most 5% of range.',
    ([a]) => dragonfly(a),
  ),
  bottom(
    'takuri',
    'Takuri',
    1,
    'Dragonfly doji with a lower wick at least 1.5 times the reference range.',
    ([a], avg) => dragonfly(a) && a.lower >= 1.5 * avg,
  ),
  reversal(
    'long-legged-doji',
    'Long-Legged Doji',
    1,
    'A doji with both shadows at least 40% of the reference range.',
    ([a], avg) => longLegs(a, avg),
  ),
  reversal(
    'rickshaw-man',
    'Rickshaw Man',
    1,
    'Long-legged doji centered on the range midpoint with a tolerance of 5% of range.',
    ([a], avg) => longLegs(a, avg) && Math.abs(a.mid - (a.l + a.h) / 2) <= 0.05 * a.range,
  ),
  unscaled(
    'four-price-doji',
    'Four-Price Doji',
    2,
    'All four prices coincide beyond the preceding candle. +1 above its high, −1 below its low. Repeated flat bars are ignored.',
    ([a, b]) => (b.range === 0 && a.range > 0 ? (b.c > a.h ? 1 : b.c < a.l ? -1 : 0) : 0),
  ),
  unscaled(
    'spinning-top',
    'Spinning Top',
    1,
    'Both wicks exceed the body. Excludes doji. +1 for a positive body, −1 for a negative body.',
    ([a]) => (spinner(a) ? a.color : 0),
  ),
  reversal(
    'high-wave',
    'High Wave',
    1,
    'Both wicks exceed twice the non-doji body and reach 60% of the reference range. A warning of indecision.',
    ([a], avg) =>
      spinner(a) &&
      Math.min(a.lower, a.upper) > 2 * a.body &&
      Math.min(a.lower, a.upper) >= 0.6 * avg,
  ),
  direct(
    'short-line',
    'Short Line',
    1,
    'Compact non-doji within 60% of the reference range, each shadow at most 25% of that reference. Sign follows body color.',
    ([a], avg) =>
      !a.doji && a.range <= 0.6 * avg && Math.max(a.upper, a.lower) <= 0.25 * avg ? a.color : 0,
  ),
  direct(
    'long-line',
    'Long Line',
    1,
    'Body reaches the reference range with neither wick over 25% of that reference. Sign follows body color.',
    ([a], avg) =>
      a.long && a.body >= avg && Math.max(a.upper, a.lower) <= 0.25 * avg ? a.color : 0,
  ),
  direct(
    'marubozu',
    'Marubozu',
    1,
    'Body reaches 60% of reference, with each shadow at most 5% of its own range. +1 up, −1 down.',
    ([a]) => (bare(a) ? a.color : 0),
  ),
  direct(
    'closing-marubozu',
    'Closing Marubozu',
    1,
    'Long body with a visible opening wick and a closing wick no longer than 5% of range. Sign follows body color.',
    ([a]) =>
      a.long &&
      (a.color > 0 ? a.upper : a.lower) <= 0.05 * a.range &&
      (a.color > 0 ? a.lower : a.upper) > 0.05 * a.range
        ? a.color
        : 0,
  ),
  reversal(
    'belt-hold',
    'Belt Hold',
    1,
    'The reversal body covers at least 60% of its range and reference. It opens within 5% of its extreme and closes in the opposite quarter.',
    ([a]) => white(a) && a.lower <= 0.05 * a.range && a.upper <= 0.25 * a.range,
  ),
  reversal(
    'hammer-hanging-man',
    'Hammer / Hanging Man',
    1,
    'Lower wick at least twice the body, upper wick at most 10% of range. Hammer after a fall, hanging man after a rise.',
    ([a], avg, sign) => hammer(a, sign < 0),
  ),
  reversal(
    'inverted-hammer',
    'Inverted Hammer / Shooting Star',
    1,
    'Upper wick at least twice the body, lower wick at most 10% of range. Inverted hammer after a fall, shooting star after a rise.',
    ([a], avg, sign) => hammer(a, sign > 0),
  ),

  // Two-candle formations.
  reversal(
    'engulfing',
    'Engulfing',
    2,
    'A larger opposite body covers the first body. One edge may coincide. Wicks need not be engulfed.',
    ([a, b]) => engulfs(a, b),
  ),
  reversal(
    'last-engulfing',
    'Last Engulfing Top / Bottom',
    2,
    'A small countertrend body is engulfed back in the direction of the trend. Warns of possible exhaustion.',
    ([a, b]) => a.small && up(a) && black(b) && b.o >= a.c && b.c <= a.o && b.body > a.body,
  ),
  reversal(
    'harami',
    'Harami',
    2,
    'An opposite body up to 40% of reference fits strictly inside a long body and is less than half its size. Excludes crosses.',
    ([a, b]) => harami(a, b) && up(b),
  ),
  reversal(
    'harami-cross',
    'Harami Cross',
    2,
    'A doji body lies strictly inside the prior long body. Shadows can extend outside.',
    ([a, b]) => harami(a, b) && b.doji,
  ),
  reversal(
    'homing-pigeon',
    'Homing Pigeon / Descending Hawk',
    2,
    'A short body sits inside a long one of the same color. Both follow the preceding trend.',
    ([a, b]) => harami(a, b) && down(b),
  ),
  reversal(
    'piercing',
    'Piercing Line / Dark Cloud Cover',
    2,
    'The second candle opens beyond the first extreme, then closes past halfway into the long body without fully retracing it.',
    ([a, b]) => neck(a, b) && b.c > a.mid && b.c < a.o,
  ),
  reversal(
    'counterattack',
    'Counterattack Lines',
    2,
    'Two opposing long bodies. The second gaps open beyond the first range and returns within 10% of the reference range of the first close.',
    ([a, b], avg) => neck(a, b) && white(b) && near(a.c, b.c, avg),
  ),
  reversal(
    'matching-low',
    'Matching Low / High',
    2,
    'Two candles in the trend direction close within 10% of the reference range of one another after the second opens back inside the first body.',
    ([a, b], avg) => black(a) && down(b) && b.o > a.c && b.o < a.o && near(a.c, b.c, avg),
  ),
  reversal(
    'tweezers',
    'Tweezer Bottom / Top',
    2,
    'Opposite candles reject nearly equal lows or highs. Extremes must agree within 10% of the reference range.',
    ([a, b], avg) => down(a) && up(b) && near(a.l, b.l, avg),
  ),
  continuation(
    'separating-lines',
    'Separating Lines',
    2,
    'An opposite candle and a long trend candle share an opening price within 10% of the reference range. The second opens near its extreme.',
    ([a, b], avg) => down(a) && white(b) && near(a.o, b.o, avg) && b.lower <= 0.05 * b.range,
  ),
  direct(
    'kicking',
    'Kicking',
    2,
    'Opposite marubozu separated by a full range gap. Sign follows the second candle.',
    ([a, b]) =>
      bare(a) && bare(b) && a.color !== b.color && (b.color > 0 ? b.l > a.h : b.h < a.l)
        ? b.color
        : 0,
  ),
  reversal(
    'doji-star',
    'Doji Star',
    2,
    'A doji body gaps away from a long trend body. Signals on the doji itself.',
    ([a, b]) => black(a) && b.doji && b.top < a.c,
  ),
  reversal(
    'stomach',
    'Above / Below the Stomach',
    2,
    'After a long trend candle, a reversal opens inside its body beyond the midpoint and closes past its open.',
    ([a, b]) => black(a) && up(b) && b.o > a.mid && b.o < a.o && b.c > a.o,
  ),
  reversal(
    'one-soldier',
    'One White Soldier / One Black Crow',
    2,
    'The opposite candle opens within the half of the first body nearest its close and breaks the entire first range on a closing basis.',
    ([a, b]) => down(a) && white(b) && b.o > a.c && b.o <= a.mid && b.c > a.h,
  ),
  decline(
    'on-neck',
    'On-Neck Line',
    2,
    'A bounce opens below a long down candle and closes near its low without entering its body. Tolerance is 10% of reference range.',
    ([a, b], avg) => neck(a, b) && b.c <= a.c && near(a.l, b.c, avg),
  ),
  decline(
    'in-neck',
    'In-Neck Line',
    2,
    'A bounce opens below a long down candle and closes just inside its body, by at most 10% of reference range.',
    ([a, b], avg) => neck(a, b) && b.c > a.c && near(a.c, b.c, avg) && b.c < a.mid,
  ),
  decline(
    'thrusting',
    'Thrusting Line',
    2,
    'An open below a long down candle recovers more than 10% of reference range into its body but falls short of its midpoint.',
    ([a, b], avg) => neck(a, b) && b.c > a.c + 0.1 * avg && b.c < a.mid,
  ),

  // Star families are separated by the middle candle and the type of gap.
  reversal(
    'morning-evening-star',
    'Morning / Evening Star',
    3,
    'A non-doji body up to 40% of reference gaps away. A long opposing body gaps back and closes beyond the first midpoint.',
    ([a, b, c]) => star(a, b, c) && b.small && !b.doji && b.body > 0,
  ),
  reversal(
    'morning-evening-doji-star',
    'Morning / Evening Doji Star',
    3,
    'A doji body gaps away, then a long opposite candle opens beyond it and retraces over half the first body.',
    ([a, b, c]) => star(a, b, c) && b.doji,
  ),
  reversal(
    'abandoned-baby',
    'Abandoned Baby',
    3,
    'A doji is completely isolated by two gaps, shadows included. The final long candle recovers over half the first body.',
    ([a, b, c]) => star(a, b, c) && b.doji && b.h < a.l && b.h < c.l,
  ),
  reversal(
    'tristar',
    'Tri-Star',
    3,
    'Three doji. The middle body gaps beyond both others at the end of a move.',
    ([a, b, c]) => a.doji && b.doji && c.doji && b.top < Math.min(a.bot, c.bot),
  ),
  continuation(
    'doji-sandwich',
    'Doji Sandwich',
    3,
    'A doji pauses near the close of a long trend candle. A second long trend candle closes beyond both highs or both lows.',
    ([a, b, c], avg) =>
      white(a) && b.doji && near(b.mid, a.c, avg) && white(c) && c.c > Math.max(a.h, b.h),
  ),

  // Three-line reversals and continuations.
  reversal(
    'three-inside',
    'Three Inside Up / Down',
    3,
    'A harami is confirmed by another reversal candle closing beyond the first open.',
    ([a, b, c]) => harami(a, b) && up(b) && up(c) && c.c > a.o,
  ),
  reversal(
    'three-outside',
    'Three Outside Up / Down',
    3,
    'A body engulfing reversal is confirmed by a further close in the new direction.',
    ([a, b, c]) => engulfs(a, b) && up(c) && c.c > b.c,
  ),
  reversal(
    'soldiers-crows',
    'Three White Soldiers / Black Crows',
    3,
    'Three long bodies step away from a turn. Each opens inside the last body, advances the close and ends within 15% of its extreme.',
    ([a, b, c]) => soldiers(a, b, c),
  ),
  top(
    'identical-three-crows',
    'Identical Three Crows',
    3,
    'Three long declines close near their lows. Each new open matches the previous close within 10% of reference range.',
    ([a, b, c], avg) =>
      [a, b, c].every((x) => black(x) && x.lower <= 0.15 * x.range) &&
      near(a.c, b.o, avg) &&
      near(b.c, c.o, avg) &&
      a.c > b.c &&
      b.c > c.c,
  ),
  top(
    'advance-block',
    'Advance Block',
    3,
    'Three advances open inside preceding bodies but lose strength. Bodies shrink and upper shadows lengthen after a long first candle.',
    ([a, b, c]) =>
      white(a) &&
      up(b) &&
      up(c) &&
      b.o > a.o &&
      b.o < a.c &&
      c.o > b.o &&
      c.o < b.c &&
      a.c < b.c &&
      b.c < c.c &&
      a.body > b.body &&
      b.body > c.body &&
      a.upper < b.upper &&
      b.upper < c.upper,
  ),
  top(
    'stalled-pattern',
    'Stalled Pattern',
    3,
    'Also called Deliberation. Two long advances are followed by a small up body opening near the second close and making only a slight further gain.',
    ([a, b, c]) =>
      white(a) &&
      white(b) &&
      b.o > a.o &&
      b.o <= a.c &&
      b.c > a.c &&
      b.upper <= 0.15 * b.range &&
      up(c) &&
      c.small &&
      Math.abs(c.o - b.c) <= 0.2 * b.body &&
      c.c > b.c &&
      c.c - b.c <= 0.4 * b.body,
  ),
  bottom(
    'three-stars-south',
    'Three Stars in the South',
    3,
    'A long down candle with a long lower shadow, a second decline holding above its low, then a small black body with tiny wicks inside the second range.',
    ([a, b, c], avg) =>
      down(a) &&
      a.body >= 0.6 * avg &&
      a.lower >= 0.5 * a.body &&
      down(b) &&
      b.body < a.body &&
      b.o > a.c &&
      b.o < a.o &&
      b.c < a.c &&
      b.l > a.l &&
      down(c) &&
      c.small &&
      Math.max(c.upper, c.lower) <= 0.1 * c.range &&
      inside(b, c),
  ),
  bottom(
    'unique-three-river',
    'Unique Three River Bottom',
    3,
    'A second black body sits inside the first but prints a lower low. A small white candle opens below the second close and above its low.',
    ([a, b, c]) =>
      black(a) &&
      down(b) &&
      b.o < a.o &&
      b.c > a.c &&
      b.l < a.l &&
      up(c) &&
      c.small &&
      c.o < b.c &&
      c.o > b.l,
  ),
  bottom(
    'stick-sandwich',
    'Stick Sandwich',
    3,
    'Two down candles close at the same floor within 10% of reference range. A rising candle between them stays above that floor.',
    ([a, b, c], avg) =>
      down(a) && up(b) && b.l > a.c && down(c) && c.o > b.c && near(a.c, c.c, avg),
  ),
  top(
    'two-crows',
    'Two Crows',
    3,
    'An up body is followed by a gapped-up down body. The next down candle opens inside the second body and closes inside the first.',
    ([a, b, c]) => crows(a, b, c) && c.o < b.o && c.o > b.c && c.c < a.c && c.c > a.o,
  ),
  top(
    'upside-gap-two-crows',
    'Upside Gap Two Crows',
    3,
    'Two down bodies stay above a long advance. The last body engulfs the small middle body without closing the gap.',
    ([a, b, c]) => crows(a, b, c) && b.small && c.o > b.o && c.c < b.c && c.c > a.c,
  ),
  continuation(
    'tasuki-gap',
    'Tasuki Gap',
    3,
    'Two trend bodies gap apart. An opposite candle opens inside the second body and closes partway into the gap.',
    ([a, b, c]) =>
      up(a) && up(b) && b.o > a.c && down(c) && c.o > b.o && c.o < b.c && c.c < b.o && c.c > a.c,
  ),
  continuation(
    'gap-three-methods',
    'Upside / Downside Gap Three Methods',
    3,
    'After two trend bodies gap apart, an opposite candle opens inside the second body and closes back inside the first.',
    ([a, b, c]) =>
      up(a) && up(b) && b.o > a.c && down(c) && c.o > b.o && c.o < b.c && c.c < a.c && c.c > a.o,
  ),
  continuation(
    'side-by-side-white',
    'Gap Side-by-Side White Lines',
    3,
    'Two rising bodies remain across a body gap from a trend candle. Their opens and body sizes match within 10% of reference range.',
    ([a, b, c], avg, sign) =>
      up(a) &&
      b.color === sign &&
      c.color === sign &&
      !b.doji &&
      !c.doji &&
      Math.min(b.bot, c.bot) > a.c &&
      near(b.o, c.o, avg) &&
      near(b.body, c.body, avg),
  ),
  reversal(
    'squeeze-alert',
    'Squeeze Alert',
    3,
    'A trend candle is followed by two successive inside bars. A potential turn is flagged on the second contraction.',
    ([a, b, c]) => down(a) && inside(a, b) && inside(b, c) && c.range > 0,
  ),

  // Longer Sakata and continuation setups.
  continuation(
    'three-line-strike',
    'Three-Line Strike',
    4,
    'Three trend bodies step forward. A single opposite body opens at or beyond the third close and erases all three. Uses the traditional continuation sign.',
    ([a, b, c, d]) =>
      up(a) &&
      up(b) &&
      up(c) &&
      b.o >= a.o &&
      b.o <= a.c &&
      c.o >= b.o &&
      c.o <= b.c &&
      a.c < b.c &&
      b.c < c.c &&
      down(d) &&
      d.o >= c.c &&
      d.c < a.o,
  ),
  bottom(
    'concealing-baby-swallow',
    'Concealing Baby Swallow',
    4,
    'Two black marubozu precede a lower down body whose upper shadow enters the prior body. A fourth down candle engulfs the entire third range.',
    ([a, b, c, d]) =>
      bare(a) &&
      bare(b) &&
      down(a) &&
      down(b) &&
      b.c < a.c &&
      down(c) &&
      c.o < b.c &&
      c.h > b.c &&
      down(d) &&
      d.o >= c.h &&
      d.c <= c.l,
  ),
  reversal(
    'breakaway',
    'Breakaway',
    5,
    'A long trend candle and a second trend body gap apart. After two more steps to new extremes, the fifth body reverses and closes within the gap.',
    ([a, b, c, d, e]) =>
      black(a) &&
      down(b) &&
      b.o < a.c &&
      c.l < b.l &&
      c.h < b.h &&
      down(d) &&
      d.l < c.l &&
      d.h < c.h &&
      up(e) &&
      e.c > b.o &&
      e.c < a.c,
  ),
  reversal(
    'ladder',
    'Ladder Bottom / Top',
    5,
    'Three trend candles make successive opens and closes. The fourth has a long opening wick. The fifth gaps back and closes beyond the fourth range.',
    ([a, b, c, d, e]) =>
      down(a) &&
      down(b) &&
      down(c) &&
      a.o > b.o &&
      b.o > c.o &&
      a.c > b.c &&
      b.c > c.c &&
      down(d) &&
      d.c < c.c &&
      d.upper >= d.body &&
      up(e) &&
      e.o > d.o &&
      e.c > d.h,
  ),
  continuation(
    'three-methods',
    'Rising / Falling Three Methods',
    5,
    'Three small pullback candles remain within the first long range. A long resumption candle closes past that range.',
    ([a, b, c, d, e]) =>
      threeMethods(a, b, c, d, e) && [b, c, d].every((x) => inside(a, x) && down(x)) && e.o >= d.c,
  ),
  continuation(
    'mat-hold',
    'Mat Hold',
    5,
    'A small countertrend body gaps beyond a long body. Two more small candles retrace into its outer half, then a long move clears the whole formation.',
    ([a, b, c, d, e]) =>
      threeMethods(a, b, c, d, e) &&
      down(b) &&
      b.c > a.c &&
      Math.min(c.bot, d.bot) > a.mid &&
      d.bot < a.c &&
      e.o >= d.c &&
      e.c > Math.max(b.h, c.h, d.h),
  ),
  reversal(
    'tower',
    'Tower Bottom / Top',
    5,
    'Long opposite candles flank three compact bodies clustered near the first close. The final candle breaks out of their range.',
    ([a, b, c, d, e]) =>
      black(a) &&
      [b, c, d].every(
        (x) =>
          x.small && x.range > 0 && x.top < a.mid && x.bot >= a.c - a.body / 2 && x.range < a.body,
      ) &&
      white(e) &&
      e.c > Math.max(b.h, c.h, d.h) &&
      e.c > a.mid,
  ),
  continuation(
    'gapping-play',
    'High / Low Price Gapping Play',
    5,
    'Three small candles hold the outer half of a long trend candle. A further trend candle gaps clear of the entire shelf.',
    ([a, b, c, d, e]) =>
      white(a) &&
      [b, c, d].every((x) => x.small && x.range > 0 && x.l > a.mid && x.h < a.h + a.body / 2) &&
      up(e) &&
      e.l > Math.max(a.h, b.h, c.h, d.h),
  ),
  reversal(
    'three-gaps',
    'Three Gaps (San Ku)',
    4,
    'Three successive full-range gaps in the same direction warn of exhaustion on the fourth candle.',
    ([a, b, c, d]) => b.h < a.l && c.h < b.l && d.h < c.l && [a, b, c, d].every((x) => x.range > 0),
  ),
  reversal(
    'new-price-lines',
    'Eight New Price Lines',
    8,
    'Eight consecutive lower lows or higher highs warn of exhaustion. The first is measured against its predecessor.',
    (bars, avg, sign, prior) =>
      bars[0].l < (sign > 0 ? prior.low : -prior.high) &&
      bars.every((x, i) => x.range > 0 && (!i || x.l < bars[i - 1].l)),
  ),
  reversal(
    'fry-pan',
    'Fry Pan Bottom / Dumpling Top',
    7,
    'Five compact bodies round out a turn between the first trend candle and a full gap in the new direction. Uses a seven-candle arc.',
    ([a, b, c, d, e, f, g]) =>
      down(a) &&
      [b, c, d, e, f].every((x) => x.small && x.range > 0) &&
      a.mid > b.mid &&
      b.mid > c.mid &&
      c.mid > d.mid &&
      d.mid < e.mid &&
      e.mid < f.mid &&
      up(g) &&
      g.l > f.h,
  ),
  // Short price-action formations.
  reversal(
    'key-reversal',
    'Key Reversal',
    2,
    'Price opens beyond the prior close, sets a fresh extreme, then closes past the prior close in the opposite direction.',
    ([a, b]) => b.o < a.c && b.l < a.l && b.c > a.c,
  ),
  reversal(
    'hook-reversal',
    'Hook Reversal',
    2,
    'An inside candle opens in the outer quarter of the preceding range and reverses to close in the opposite quarter.',
    ([a, b]) => inside(a, b) && b.o <= a.l + 0.25 * a.range && b.c >= a.h - 0.25 * a.range,
  ),
  reversal(
    'outside-reversal',
    'Outside Reversal',
    2,
    'The entire range expands on both sides. A reversal body closes beyond the far edge of the first range.',
    ([a, b]) => outside(a, b) && up(b) && b.c > a.h,
  ),
  reversal(
    'railroad-tracks',
    'Railroad Tracks',
    2,
    'Opposite long bodies of similar size reverse nearly the whole move. Opens and opposite closes match within 10% of reference range.',
    ([a, b], avg) => black(a) && white(b) && near(a.o, b.c, avg) && near(a.c, b.o, avg),
  ),
  unscaled(
    'inside-break',
    'Inside Bar Breakout',
    3,
    'After an inside bar, +1 on a close above the mother bar or −1 on a close below it.',
    ([a, b, c]) => (inside(a, b) ? (c.c > a.h ? 1 : c.c < a.l ? -1 : 0) : 0),
  ),
  unscaled(
    'popgun',
    'Popgun',
    3,
    'An inside bar is followed by an outside bar relative to it. Sign follows a close beyond the inside range.',
    ([a, b, c]) => (inside(a, b) && outside(b, c) ? (c.c > b.h ? 1 : c.c < b.l ? -1 : 0) : 0),
  ),
  reversal(
    'three-bar-reversal',
    'Three-Bar Reversal',
    3,
    'A second candle extends the trend extreme. A reversal candle holds that extreme and closes through the opposite edges of both prior bars.',
    ([a, b, c]) => down(a) && b.l < a.l && c.l > b.l && up(c) && c.c > Math.max(a.h, b.h),
  ),
  direct(
    'three-bar-play',
    'Three-Bar Play',
    3,
    'A long ignition bar at least one reference range tall, a narrow pause in its outer half, then a close beyond both. Sign follows the breakout.',
    ([a, b, c], avg) => {
      if (!a.long || a.range < avg || b.range > a.range / 2) return 0
      if (up(a) && b.l >= a.mid && b.h <= a.h + 0.1 * a.range && c.c > Math.max(a.h, b.h)) return 1
      if (down(a) && b.h <= a.mid && b.l >= a.l - 0.1 * a.range && c.c < Math.min(a.l, b.l))
        return -1
      return 0
    },
  ),
  reversal(
    'pinocchio',
    'Pinocchio Bar',
    3,
    'A long nose protrudes beyond the first candle. The body stays inside its range. A close through the short end confirms on the third candle.',
    ([a, b, c]) =>
      hammer(b, false) && b.l < a.l && b.bot > a.l && b.top < a.h && c.l > b.l && c.c > b.h,
  ),
  unscaled(
    'fakey',
    'Fakey',
    3,
    'After an inside bar, a one-sided break of the mother bar fails. A close back through the inside range signals in the recovery direction.',
    ([a, b, c]) => {
      if (!inside(a, b) || c.c <= a.l || c.c >= a.h) return 0
      if (c.l < a.l && c.h <= a.h && c.c > b.h) return 1
      if (c.h > a.h && c.l >= a.l && c.c < b.l) return -1
      return 0
    },
  ),
  reversal(
    'double-pin',
    'Double Pin Bar',
    2,
    'Consecutive rejection candles have shadows at least twice their bodies pointing into the preceding trend. Their tips agree within 10% of reference range.',
    ([a, b], avg) => hammer(a, false) && hammer(b, false) && near(a.l, b.l, avg),
  ),
  unscaled(
    'strat-322',
    'The Strat 3-2-2 Reversal',
    4,
    'An outside bar is followed by one-sided expansion, then one-sided expansion the other way. Sign follows the last range break.',
    ([a, b, c, d]) => {
      if (!outside(a, b)) return 0
      if (c.l < b.l && c.h <= b.h && d.h > c.h && d.l >= c.l) return 1
      if (c.h > b.h && c.l >= b.l && d.l < c.l && d.h <= c.h) return -1
      return 0
    },
  ),
  reversal(
    'sushi-roll',
    'Sushi Roll',
    10,
    'Five candles establish a range. The next five trade through both edges and finish beyond the edge opposite the prior trend.',
    (bars) => {
      let low = Infinity,
        high = -Infinity,
        secondLow = Infinity
      for (let i = 0; i < 5; i++) {
        low = Math.min(low, bars[i].l)
        high = Math.max(high, bars[i].h)
        secondLow = Math.min(secondLow, bars[i + 5].l)
      }
      return secondLow < low && bars[9].c > high
    },
  ),
  hikkake(false),
  hikkake(true),
]

// Only the first confirming close in the next three candles gets a mark.
// Keep the most recent setup, replacing it if another one completes.
function hikkake(modified) {
  const size = modified ? 4 : 3
  return {
    id: modified ? 'modified-hikkake' : 'hikkake',
    name: modified ? 'Modified Hikkake' : 'Hikkake',
    histogram: true,
    levels: [0],
    help:
      (modified
        ? 'Two nested inside bars. The first must close in the outer quarter toward the false break. '
        : 'An inside bar. ') +
      'After a lower high and lower low, +1 on the first close above the last inside high within three bars. Reverse for −1. A new setup replaces the old one.',
    calc(t) {
      const pending = t.prev('setup', null)
      const bars = []
      for (let i = size - 1; i >= 0; i--) bars.push(candle(t.b(i), 1, 0))
      if (bars.includes(null)) {
        t.put('setup', null)
        return NaN
      }
      const [a, b, c] = bars.slice(-3)
      const confirmed = pending && pending.sign * (c.c - pending.level) > 0
      let next = pending && !confirmed && t.i < pending.until ? pending : null
      if (inside(a, b) && (!modified || inside(bars[0], a))) {
        if (c.h < b.h && c.l < b.l && (!modified || a.c <= a.l + 0.25 * a.range)) {
          next = { sign: 1, level: b.h, until: t.i + 3 }
        } else if (c.h > b.h && c.l > b.l && (!modified || a.c >= a.h - 0.25 * a.range)) {
          next = { sign: -1, level: b.l, until: t.i + 3 }
        }
      }
      t.put('setup', next)
      return confirmed ? pending.sign : 0
    },
  }
}
