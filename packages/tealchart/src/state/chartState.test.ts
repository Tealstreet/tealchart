import type { TealchartKeyValueStorage } from '../transformer/storageSaveLoadAdapter';
import type { ResolutionString } from '../types';

import { afterEach, describe, expect, it } from 'vitest';

import {
  AVAILABLE_TIMEFRAMES,
  clearChartStoreCache,
  DEFAULT_CHART_SETTINGS,
  DEFAULT_CHART_UI_PREFERENCES,
  DEFAULT_FAVORITE_TIMEFRAME_VALUES,
  filterTimeframesBySupportedResolutions,
  formatPriceWithPrecision,
  getChartStore,
  getDecimalPlacesFromPrecision,
  getDefaultFavoriteTimeframeValues,
  getResolutionLabel,
  resolutionToMs,
  TIMEFRAME_GROUPS,
} from './chartState';

function createMemoryStorage(
  initial: Record<string, string> = {},
): TealchartKeyValueStorage & { values: Map<string, string> } {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

describe('chartState', () => {
  afterEach(() => {
    clearChartStoreCache();
  });

  describe('resolutionToMs', () => {
    it('converts minute resolutions without suffix', () => {
      expect(resolutionToMs('1' as ResolutionString)).toBe(60 * 1000);
      expect(resolutionToMs('5' as ResolutionString)).toBe(5 * 60 * 1000);
      expect(resolutionToMs('15' as ResolutionString)).toBe(15 * 60 * 1000);
      expect(resolutionToMs('30' as ResolutionString)).toBe(30 * 60 * 1000);
      expect(resolutionToMs('60' as ResolutionString)).toBe(60 * 60 * 1000);
    });

    it('converts lowercase minute suffixes from host timeframe strings', () => {
      expect(resolutionToMs('1m' as ResolutionString)).toBe(60 * 1000);
      expect(resolutionToMs('5m' as ResolutionString)).toBe(5 * 60 * 1000);
    });

    it('converts hourly resolutions', () => {
      expect(resolutionToMs('1H' as ResolutionString)).toBe(60 * 60 * 1000);
      expect(resolutionToMs('4H' as ResolutionString)).toBe(4 * 60 * 60 * 1000);
      expect(resolutionToMs('240' as ResolutionString)).toBe(4 * 60 * 60 * 1000); // 240 minutes = 4 hours
    });

    it('converts daily resolutions', () => {
      expect(resolutionToMs('1D' as ResolutionString)).toBe(24 * 60 * 60 * 1000);
      expect(resolutionToMs('D' as ResolutionString)).toBe(24 * 60 * 60 * 1000);
    });

    it('converts weekly resolutions', () => {
      expect(resolutionToMs('1W' as ResolutionString)).toBe(7 * 24 * 60 * 60 * 1000);
      expect(resolutionToMs('W' as ResolutionString)).toBe(7 * 24 * 60 * 60 * 1000);
    });

    it('converts monthly resolutions', () => {
      expect(resolutionToMs('1M' as ResolutionString)).toBe(30 * 24 * 60 * 60 * 1000);
    });

    it('converts second resolutions', () => {
      expect(resolutionToMs('1S' as ResolutionString)).toBe(1000);
      expect(resolutionToMs('30S' as ResolutionString)).toBe(30 * 1000);
    });

    it('handles lowercase suffixes', () => {
      expect(resolutionToMs('1h' as ResolutionString)).toBe(60 * 60 * 1000);
      expect(resolutionToMs('1d' as ResolutionString)).toBe(24 * 60 * 60 * 1000);
    });

    it('defaults to minutes for unknown suffixes', () => {
      expect(resolutionToMs('5X' as ResolutionString)).toBe(5 * 60 * 1000);
    });
  });

  describe('getResolutionLabel', () => {
    it('returns short label for known resolutions', () => {
      expect(getResolutionLabel('1' as ResolutionString)).toBe('1m');
      expect(getResolutionLabel('5' as ResolutionString)).toBe('5m');
      expect(getResolutionLabel('15' as ResolutionString)).toBe('15m');
      expect(getResolutionLabel('60' as ResolutionString)).toBe('1h');
      expect(getResolutionLabel('120' as ResolutionString)).toBe('2h');
      expect(getResolutionLabel('240' as ResolutionString)).toBe('4h');
      expect(getResolutionLabel('1D' as ResolutionString)).toBe('1D');
      expect(getResolutionLabel('1W' as ResolutionString)).toBe('1W');
      expect(getResolutionLabel('1M' as ResolutionString)).toBe('1M');
    });

    it('labels custom resolutions by their unit (TEAL-847)', () => {
      expect(getResolutionLabel('999' as ResolutionString)).toBe('999m');
      expect(getResolutionLabel('45' as ResolutionString)).toBe('45m');
      expect(getResolutionLabel('180' as ResolutionString)).toBe('3h');
      expect(getResolutionLabel('10S' as ResolutionString)).toBe('10s');
      expect(getResolutionLabel('2D' as ResolutionString)).toBe('2D');
      expect(getResolutionLabel('D' as ResolutionString)).toBe('1D');
      expect(getResolutionLabel('S' as ResolutionString)).toBe('1s');
      expect(getResolutionLabel('3M' as ResolutionString)).toBe('3M');
    });

    it('returns raw resolution for unrecognised values', () => {
      expect(getResolutionLabel('unknown' as ResolutionString)).toBe('unknown');
    });
  });

  describe('getDecimalPlacesFromPrecision', () => {
    it('returns correct decimal places for common precisions', () => {
      expect(getDecimalPlacesFromPrecision(0.01)).toBe(2);
      expect(getDecimalPlacesFromPrecision(0.001)).toBe(3);
      expect(getDecimalPlacesFromPrecision(0.0001)).toBe(4);
      expect(getDecimalPlacesFromPrecision(0.00001)).toBe(5);
      expect(getDecimalPlacesFromPrecision(0.1)).toBe(1);
    });

    it('returns 0 for precision >= 1', () => {
      expect(getDecimalPlacesFromPrecision(1)).toBe(0);
      expect(getDecimalPlacesFromPrecision(10)).toBe(0);
      expect(getDecimalPlacesFromPrecision(100)).toBe(0);
    });

    it('returns 2 for invalid precision values', () => {
      expect(getDecimalPlacesFromPrecision(0)).toBe(2);
      expect(getDecimalPlacesFromPrecision(-1)).toBe(2);
      expect(getDecimalPlacesFromPrecision(Infinity)).toBe(2);
      expect(getDecimalPlacesFromPrecision(NaN)).toBe(2);
    });

    it('handles scientific notation', () => {
      expect(getDecimalPlacesFromPrecision(1e-8)).toBe(8);
      expect(getDecimalPlacesFromPrecision(1e-5)).toBe(5);
    });
  });

  describe('formatPriceWithPrecision', () => {
    it('formats price with correct decimal places', () => {
      expect(formatPriceWithPrecision(50000, 0.01)).toBe('50,000.00');
      expect(formatPriceWithPrecision(50000.5, 0.1)).toBe('50,000.5');
      expect(formatPriceWithPrecision(50000.123, 0.001)).toBe('50,000.123');
    });

    it('pads with zeros when needed', () => {
      expect(formatPriceWithPrecision(50000, 0.001)).toBe('50,000.000');
    });

    it('handles whole numbers with 0 precision', () => {
      expect(formatPriceWithPrecision(50000, 1)).toBe('50,000');
    });

    it('handles small numbers', () => {
      expect(formatPriceWithPrecision(0.00001234, 0.00000001)).toBe('0.00001234');
    });
  });

  describe('DEFAULT_CHART_SETTINGS', () => {
    it('has expected default values', () => {
      expect(DEFAULT_CHART_SETTINGS.interval).toBe('60');
      expect(DEFAULT_CHART_SETTINGS.symbol).toBe('BTCUSDT');
      expect(DEFAULT_CHART_SETTINGS.showVolume).toBe(true);
      expect(DEFAULT_CHART_SETTINGS.volumeHeight).toBe(0.2);
      expect(DEFAULT_CHART_SETTINGS.chartType).toBe('candle');
      expect(DEFAULT_CHART_SETTINGS.autoScale).toBe(true);
      expect(DEFAULT_CHART_SETTINGS.indicators).toEqual([]);
    });
  });

  describe('AVAILABLE_TIMEFRAMES', () => {
    it('matches the TradingView-compatible exchange resolution ladder', () => {
      const values = AVAILABLE_TIMEFRAMES.map((tf) => tf.value);
      expect(values).toEqual([
        '1S',
        '5S',
        '15S',
        '30S',
        '1',
        '3',
        '5',
        '15',
        '30',
        '60',
        '120',
        '240',
        '360',
        '480',
        '720',
        '1D',
        '3D',
        '1W',
        '1M',
      ]);
    });

    it('has matching labels for each timeframe', () => {
      for (const tf of AVAILABLE_TIMEFRAMES) {
        expect(tf.label).toBeTruthy();
        expect(tf.shortLabel).toBeTruthy();
        expect(TIMEFRAME_GROUPS.map((group) => group.value)).toContain(tf.group);
      }
    });

    it('marks TradingView-style top-bar favorites', () => {
      expect(DEFAULT_FAVORITE_TIMEFRAME_VALUES).toEqual(['1', '3', '5', '15', '30', '60', '120', '240']);
    });

    it('filters by supported resolutions with a full-list fallback', () => {
      expect(filterTimeframesBySupportedResolutions(['1', '60']).map((tf) => tf.value)).toEqual(['1', '60']);
      expect(filterTimeframesBySupportedResolutions(['999']).map((tf) => tf.value)).toEqual(
        AVAILABLE_TIMEFRAMES.map((tf) => tf.value),
      );
    });

    it('derives supported default favorites and falls back to all supported values', () => {
      expect(getDefaultFavoriteTimeframeValues(['1', '60', '1D'])).toEqual(['1', '60']);
      expect(getDefaultFavoriteTimeframeValues(['1D', '1W'])).toEqual(['1D', '1W']);
    });
  });

  describe('chart UI preferences', () => {
    it('defaults sidebar preferences for charts without storage', () => {
      const chartStore = getChartStore('ui-default', { uiPreferencesStorage: null });

      expect(chartStore.uiPreferences.get()).toEqual(DEFAULT_CHART_UI_PREFERENCES);
    });

    it('accepts platform-specific sidebar preference defaults', () => {
      const chartStore = getChartStore('ui-native-default', {
        uiPreferencesStorage: null,
        defaultUiPreferences: { leftToolRailCollapsed: true },
      });

      expect(chartStore.uiPreferences.get()).toEqual({
        ...DEFAULT_CHART_UI_PREFERENCES,
        leftToolRailCollapsed: true,
      });
    });

    it('persists sidebar preferences through the supplied key/value storage', () => {
      const storage = createMemoryStorage();
      getChartStore('ui-persisted', { uiPreferencesStorage: storage }).uiPreferences.setKey(
        'leftToolRailCollapsed',
        true,
      );

      clearChartStoreCache();

      expect(getChartStore('ui-persisted', { uiPreferencesStorage: storage }).uiPreferences.get()).toEqual({
        ...DEFAULT_CHART_UI_PREFERENCES,
        leftToolRailCollapsed: true,
      });
    });

    it('binds sidebar preference storage when a cached chart store receives storage later', () => {
      const storage = createMemoryStorage({
        'tealstreet:tealchart:ui-late-storage:ui-preferences': JSON.stringify({ leftToolRailCollapsed: true }),
      });

      expect(getChartStore('ui-late-storage', { uiPreferencesStorage: null }).uiPreferences.get()).toEqual(
        DEFAULT_CHART_UI_PREFERENCES,
      );

      expect(getChartStore('ui-late-storage', { uiPreferencesStorage: storage }).uiPreferences.get()).toEqual({
        ...DEFAULT_CHART_UI_PREFERENCES,
        leftToolRailCollapsed: true,
      });
    });

    it('lets stored sidebar preferences override platform defaults', () => {
      const storage = createMemoryStorage({
        'tealstreet:tealchart:ui-native-stored-default:ui-preferences': JSON.stringify({
          leftToolRailCollapsed: false,
        }),
      });

      expect(
        getChartStore('ui-native-stored-default', {
          uiPreferencesStorage: storage,
          defaultUiPreferences: { leftToolRailCollapsed: true },
        }).uiPreferences.get(),
      ).toEqual({ ...DEFAULT_CHART_UI_PREFERENCES, leftToolRailCollapsed: false });
    });

    it('does not let late storage overwrite sidebar preferences changed before storage was bound', () => {
      const storage = createMemoryStorage({
        'tealstreet:tealchart:ui-late-local-change:ui-preferences': JSON.stringify({
          leftToolRailCollapsed: false,
        }),
      });
      const chartStore = getChartStore('ui-late-local-change', { uiPreferencesStorage: null });

      chartStore.uiPreferences.setKey('leftToolRailCollapsed', true);

      expect(getChartStore('ui-late-local-change', { uiPreferencesStorage: storage }).uiPreferences.get()).toEqual({
        ...DEFAULT_CHART_UI_PREFERENCES,
        leftToolRailCollapsed: true,
      });
      expect(storage.values.get('tealstreet:tealchart:ui-late-local-change:ui-preferences')).toBe(
        JSON.stringify({ ...DEFAULT_CHART_UI_PREFERENCES, leftToolRailCollapsed: true }),
      );
    });

    it('hydrates async sidebar preferences without immediately overwriting storage defaults', async () => {
      const writes: string[] = [];
      const storage: TealchartKeyValueStorage = {
        getItem: async () => JSON.stringify({ leftToolRailCollapsed: true }),
        setItem: async (_key, value) => {
          writes.push(value);
        },
        removeItem: async () => undefined,
      };

      const chartStore = getChartStore('ui-async', { uiPreferencesStorage: storage });
      expect(chartStore.uiPreferences.get()).toEqual(DEFAULT_CHART_UI_PREFERENCES);

      await Promise.resolve();

      expect(chartStore.uiPreferences.get()).toEqual({ ...DEFAULT_CHART_UI_PREFERENCES, leftToolRailCollapsed: true });
      expect(writes).toEqual([]);
    });

    it('persists favorite timeframes in chart UI preferences', () => {
      const storage = createMemoryStorage();
      getChartStore('ui-timeframe-favorites', { uiPreferencesStorage: storage }).uiPreferences.setKey(
        'favoriteTimeframeValues',
        ['15', '60', '1D'] as ResolutionString[],
      );

      clearChartStoreCache();

      expect(getChartStore('ui-timeframe-favorites', { uiPreferencesStorage: storage }).uiPreferences.get()).toEqual({
        leftToolRailCollapsed: false,
        rightSidebarCollapsed: false,
        favoriteTimeframeValues: ['15', '60', '1D'],
      });
    });
    it('persists the right sidebar independently and normalizes invalid or missing saved values', () => {
      const storage = createMemoryStorage();
      const chart = getChartStore('ui-right-sidebar', { uiPreferencesStorage: storage });
      chart.uiPreferences.setKey('rightSidebarCollapsed', true);
      clearChartStoreCache();
      expect(getChartStore('ui-right-sidebar', { uiPreferencesStorage: storage }).uiPreferences.get()).toEqual({
        ...DEFAULT_CHART_UI_PREFERENCES,
        rightSidebarCollapsed: true,
      });
      for (const invalid of ['yes', 1, null, undefined]) {
        const key = `ui-right-invalid-${String(invalid)}`;
        storage.values.set(
          `tealstreet:tealchart:${key}:ui-preferences`,
          JSON.stringify({ rightSidebarCollapsed: invalid }),
        );
        expect(getChartStore(key, { uiPreferencesStorage: storage }).uiPreferences.get().rightSidebarCollapsed).toBe(
          false,
        );
      }
    });
    it('starts its keys with the storage prefix a host sets', () => {
      const storage = createMemoryStorage();
      const chart = getChartStore('ui-prefix', { uiPreferencesStorage: storage, storagePrefix: 'acme' });
      chart.uiPreferences.setKey('leftToolRailCollapsed', true);
      expect([...storage.values.keys()]).toEqual(['acme:ui-prefix:ui-preferences']);
      expect(localStorage.getItem('acme:ui-prefix:layout')).not.toBeNull();
      expect(localStorage.getItem('tealstreet:tealchart:ui-prefix:layout')).toBeNull();
    });
    it('hydrates an async right sidebar preference without overwriting it with the default', async () => {
      const writes: string[] = [];
      const storage: TealchartKeyValueStorage = {
        getItem: async () => JSON.stringify({ rightSidebarCollapsed: true }),
        setItem: async (_key, value) => {
          writes.push(value);
        },
        removeItem: async () => undefined,
      };
      const chart = getChartStore('ui-right-async', { uiPreferencesStorage: storage });
      expect(chart.uiPreferences.get().rightSidebarCollapsed).toBe(false);
      await Promise.resolve();
      expect(chart.uiPreferences.get()).toEqual({ ...DEFAULT_CHART_UI_PREFERENCES, rightSidebarCollapsed: true });
      expect(writes).toEqual([]);
    });
  });
});
