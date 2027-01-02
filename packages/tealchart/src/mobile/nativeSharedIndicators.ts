/** The native chart's indicators in a shared session. The web chart has the same in `TealchartWidget`. */

import type { SharedIndicatorChart } from '../collab/SharedDrawingSession';
import type { IndicatorInstance } from '../state/chartState';
import type { TealchartApi } from '../TealchartApi';
import type { MobileIndicatorManager } from './MobileIndicatorManager';

import { isSameSharedValue } from '../collab/protocol';
import { getIndicatorById, resolveSavedIndicatorInputs } from '../indicators/builtinIndicators';
import { assignIndicatorPanes, findNumberedPanes, isUndrawnIndicator } from '../indicators/indicatorPanes';

export interface NativeSharedIndicators extends SharedIndicatorChart {
  /** The chart is given indicators, so what it does to them is no edit of the user's. */
  isShowing(): boolean;
  /** For `TealchartApi.addSavedIndicators`, which is an edit. */
  add(indicators: readonly IndicatorInstance[]): void;
}

/** Native draws the scripts that are built in, and none of the indicators drawn without one. */
const findIndicator: SharedIndicatorChart['findIndicator'] = (id) => {
  const indicator = getIndicatorById(id);
  return indicator?.code ? indicator : undefined;
};

/** Hides, shows or removes an indicator by the id the legend has for it. */
export const toggleNativeIndicator = (chartApi: TealchartApi, manager: MobileIndicatorManager | null, id: string): void => {
  const undrawn = manager?.getUndrawnIndicators().find((instance) => instance.id === id);
  if (undrawn) manager!.setUndrawnIndicator({ ...undrawn, isVisible: !undrawn.isVisible });
  else chartApi.toggleStudyVisibility(id);
};
export const removeNativeIndicator = (chartApi: TealchartApi, manager: MobileIndicatorManager | null, id: string): void => {
  if (!manager?.removeUndrawnIndicator(id)) chartApi.removeStudy(id);
};

export const createNativeSharedIndicators = (
  chartApi: TealchartApi,
  manager: MobileIndicatorManager,
): NativeSharedIndicators => {
  let isShowing = false;
  const findActive = (layoutId: string) =>
    manager.getIndicators().find((active) => (active.layoutId ?? active.instanceId) === layoutId);

  const start = (instance: IndicatorInstance): void => {
    if (isUndrawnIndicator(instance)) {
      manager.setUndrawnIndicator(instance);
      return;
    }
    const definition = findIndicator(instance.builtinId);
    if (!definition) return;
    const inputs = resolveSavedIndicatorInputs(definition, instance.inputs);
    const options = { displayName: instance.name, indicatorId: instance.id, paneId: instance.paneId };
    // The manager has it at once. The study that belongs to it is there a moment later.
    void chartApi.createStudy(definition.id, definition.overlay, false, inputs, {}, options).then((study) => {
      if (!study) return;
      const active = manager.getIndicator(study.getId());
      const isVisible = chartApi.getAllStudies().find(({ id }) => id === study.getId())?.isVisible;
      if (!active) chartApi.removeStudy(study.getId());
      else if (isVisible !== active.isVisible) chartApi.toggleStudyVisibility(study.getId());
    });
    const active = findActive(instance.id);
    if (!active) return;
    if (instance.styleOverrides) manager.setSharedStyleOverrides(active.instanceId, instance.styleOverrides);
    manager.setIndicatorVisibility(active.instanceId, instance.isVisible);
  };

  const stop = (layoutId: string): void => {
    if (manager.removeUndrawnIndicator(layoutId)) return;
    const active = findActive(layoutId);
    if (!active) return;
    chartApi.removeStudy(active.instanceId);
    // One whose study is not there yet.
    manager.removeIndicator(active.instanceId);
  };

  const update = (before: IndicatorInstance, after: IndicatorInstance): void => {
    if (isUndrawnIndicator(after) && isUndrawnIndicator(before)) {
      if (!isSameSharedValue(before, after)) manager.setUndrawnIndicator(after);
      return;
    }
    const isOther = before.builtinId !== after.builtinId || isUndrawnIndicator(before) !== isUndrawnIndicator(after);
    // A script keeps a value it was given, so going back to a default takes a new start.
    const isReset = Object.keys(before.inputs).some((key) => !(key in after.inputs));
    const active = findActive(after.id);
    if (isOther || isReset || !active || before.paneId !== after.paneId) {
      stop(after.id);
      start(after);
      return;
    }
    const { instanceId } = active;
    if (!isSameSharedValue(before.inputs, after.inputs)) {
      manager.updateInputs(instanceId, after.inputs);
      chartApi.getStudyById(instanceId)?.setInputs(after.inputs);
    }
    if (!isSameSharedValue(before.styleOverrides ?? [], after.styleOverrides ?? [])) {
      manager.setSharedStyleOverrides(instanceId, after.styleOverrides);
    }
    if (before.isVisible === after.isVisible) return;
    if (chartApi.getStudyById(instanceId)) chartApi.toggleStudyVisibility(instanceId);
    else manager.setIndicatorVisibility(instanceId, after.isVisible);
  };

  return {
    isShowing: () => isShowing,
    add: (indicators) => assignIndicatorPanes(indicators, findIndicator).forEach(start),
    getIndicators: () => manager.getLayoutIndicators(),
    findIndicator,
    onOwnIndicatorsChange: () => {},
    showIndicators: (indicators) => {
      isShowing = true;
      try {
        // Of a layout whose panes cannot be read the chart has a guess, which is not the user's to save.
        const placed = assignIndicatorPanes(indicators, findIndicator);
        const present = assignIndicatorPanes(manager.getLayoutIndicators(), findIndicator);
        const before = new Map(present.map((instance) => [instance.id, instance]));
        const shown = new Set(indicators.map(({ id }) => id));
        for (const id of before.keys()) if (!shown.has(id)) stop(id);
        for (const instance of placed) {
          const known = before.get(instance.id);
          if (known) update(known, instance);
          else start(instance);
        }
        const drawn = indicators.filter((instance) => !isUndrawnIndicator(instance));
        manager.setLoadedLayout(indicators, findNumberedPanes(drawn, getIndicatorById) === 'unknown');
        manager.orderIndicators([...shown], placed.flatMap(({ paneId }) => paneId ?? []));
      } finally {
        isShowing = false;
      }
    },
  };
};
