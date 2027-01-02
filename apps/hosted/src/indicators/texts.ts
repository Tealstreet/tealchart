/** The words for the indicators that come with the chart. They have to be true for the source in the package. */
import type { Indicator } from './types';

/** The group is that of the package, unless there is a better one here. */
type Text = Pick<Indicator, 'shows' | 'reading' | 'title'> & { group?: Indicator['group'] };

export const TEXTS: Record<string, Text> = {
  sma: {
    title: 'Simple Moving Average (SMA)',
    shows:
      'The average closing price of the last candles, 20 of them unless you change it. Every candle counts the same.',
    reading:
      'A price above the line and a rising line are read as an upward trend, and the other way round. A longer length reacts later and gives fewer false turns.',
  },
  ema: {
    title: 'Exponential Moving Average (EMA)',
    shows: 'An average of the closing prices in which the newest candles count most.',
    reading:
      'It is read like the simple moving average, but it turns sooner. That shows a new trend earlier, and it also follows short swings that lead nowhere.',
  },
  wma: {
    title: 'Weighted Moving Average (WMA)',
    shows: 'An average in which each candle counts a little less than the one after it.',
    reading:
      'It stays closer to the price than a simple average of the same length. The slope and the side of the price show the trend.',
  },
  hma: {
    title: 'Hull Moving Average (HMA)',
    shows: 'A combination of several weighted averages that is smooth and still lags very little behind the price.',
    reading:
      'People watch the direction of the line itself: a turn from falling to rising is taken as a possible start of an upward move.',
  },
  supertrend: {
    shows:
      'One line that follows the price at a distance, which grows when the market moves more. It is below the price in an upward trend and above it in a downward one.',
    reading:
      'When a candle closes on the other side of the line, the line changes sides and color. Many use it as a moving place for a stop. In a market without direction it changes sides often.',
  },
  'sma-cross': {
    shows: 'Two simple moving averages, a fast one and a slow one.',
    reading:
      'The fast line above the slow one is read as an upward trend. The moment when they cross is taken as a change of the trend, which has then already begun.',
  },
  'ema-ribbon': {
    shows: 'Five exponential averages at once, over 8, 13, 21, 34 and 55 candles.',
    reading:
      'Lines that spread out in order show a strong trend. Lines that come together and tangle show that it weakens or that there is none.',
  },
  vwap: {
    title: 'Volume Weighted Average Price (VWAP)',
    shows:
      'The average price of the day so far, in which prices with more volume count more. It starts anew each day, at midnight UTC.',
    reading:
      'It is a measure for a fair price of the day: above it, buyers have paid more than the average. It is meant for intervals shorter than a day.',
  },
  'ma-cross-signals': {
    shows: 'A fast and a slow exponential average, with a marker at each candle where they cross.',
    reading:
      'A marker below a candle means that the fast line has crossed upwards, and one above it downwards. The markers say only that, not whether the move will last.',
  },
  'bb-filled': {
    group: 'Volatility',
    shows:
      'Bollinger Bands with a colored area between the upper and the lower band, which makes their width easy to see.',
    reading: 'They are read like Bollinger Bands: a narrow area shows a calm market, a wide one large moves.',
  },
  rsi: {
    title: 'Relative Strength Index (RSI)',
    shows: 'How strong the recent gains are compared with the recent losses, as a number from 0 to 100.',
    reading:
      'Above 70 a market is often called overbought, below 30 oversold. In a strong trend it can stay there for a long time, so many wait until it comes back across the line.',
  },
  macd: {
    title: 'Moving Average Convergence Divergence (MACD)',
    shows:
      'The distance between a fast and a slow exponential average, an average of that distance called the signal line, and the difference between the two as bars.',
    reading:
      'Above zero, the fast average is above the slow one. The MACD line crossing its signal line is read as a change of pace, and shrinking bars show it coming.',
  },
  stochastic: {
    title: 'Stochastic Oscillator',
    shows:
      'Where the last close lies between the lowest low and the highest high of the last candles, as a number from 0 to 100, with a smoothed line next to it.',
    reading:
      'Above 80 the market closes near the top of its range, below 20 near the bottom. People look for the two lines to cross in these zones.',
  },
  momentum: {
    shows: 'The difference between the price now and the price ten candles ago, or as many as you set.',
    reading:
      'Above zero the price is higher than it was then. A line that falls while it is still above zero shows a rise that slows down.',
  },
  cci: {
    title: 'Commodity Channel Index (CCI)',
    shows: 'How far the price is from its average, measured by how far it usually is.',
    reading:
      'Between -100 and 100 the market moves as usual. Beyond that it moves more than usual, which some read as a strong trend and others as a move that has gone too far.',
  },
  adx: {
    title: 'Average Directional Index (ADX)',
    shows:
      'The strength of a trend (ADX), and next to it the strength of the upward (DI+) and of the downward movement (DI-).',
    reading:
      'An ADX above 25 is often taken as a trend, whatever its direction. The direction is that of the higher DI line.',
  },
  roc: {
    title: 'Rate of Change (ROC)',
    shows: 'By how many percent the price has changed in the last 14 candles, or as many as you set.',
    reading:
      'Because it is in percent, markets with very different prices can be compared. The zero line separates gains from losses.',
  },
  sar: {
    shows:
      'Dots that follow the price and come closer the longer a trend lasts: below the price in a rise, above it in a fall.',
    reading:
      'When the price touches the dots, they change sides. Many use them as a moving stop. Without a trend they change sides often.',
  },
  'rsi-signals': {
    shows:
      'The RSI with a marker each time that it leaves the overbought or the oversold zone. You set the limits of both.',
    reading:
      'A marker at the bottom means that the RSI has come back up across the lower limit, and one at the top that it has fallen below the upper one.',
  },
  'macd-signals': {
    shows: 'The MACD with a marker at each crossing of the MACD line and its signal line.',
    reading:
      'A marker at the bottom is a crossing upwards, one at the top a crossing downwards. Crossings far from zero are often given more weight.',
  },
  'bollinger-bands': {
    shows:
      'A moving average with a band above and below it. Their distance is twice the standard deviation of the price, so they widen when the market moves more.',
    reading:
      'Narrow bands show a calm market, which often comes before a large move but does not say in which direction. A price at a band is far from its average, not necessarily about to turn.',
  },
  atr: {
    title: 'Average True Range (ATR)',
    shows:
      'How far the market usually moves within one candle, including gaps between candles. It is in the unit of the price.',
    reading:
      'It says nothing about the direction. People use it to set a stop at a distance that fits the market, such as two times the ATR.',
  },
  'keltner-channels': {
    shows: 'An exponential average with a band above and below it, at a distance of twice the average true range.',
    reading:
      'They look like Bollinger Bands, but change their width more slowly. A close outside of the channel is read as a strong move.',
  },
  'donchian-channels': {
    shows: 'The highest high and the lowest low of the last 20 candles, and the middle between them.',
    reading:
      'A price at the upper line makes a new high for that time. Breakouts from this range are the base of a well-known way to follow trends.',
  },
  'keltner-filled': {
    shows: 'Keltner Channels with a colored area between the upper and the lower line.',
    reading: 'They are read like Keltner Channels. The area makes it easy to see when a candle leaves the channel.',
  },
  obv: {
    title: 'On Balance Volume (OBV)',
    shows:
      'A running total of the volume: that of a candle that closes higher is added, that of one that closes lower is taken away.',
    reading:
      'Only its direction matters, not its value. If it rises while the price does not, some take that as buying that the price does not show yet.',
  },
  'volume-sma': {
    shows:
      'How much was traded in each candle, in green if it closed higher than it opened, with a moving average of the volume.',
    reading:
      'Bars far above the average show that many took part in a move. A move with little volume is often given less weight.',
  },
};
