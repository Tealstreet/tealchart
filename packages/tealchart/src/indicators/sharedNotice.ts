/** What the legend says about somebody else's indicator in a shared session, on web and native. */

import type { ChartFailureNoticeTranslations } from '../i18n/types';
import type { IndicatorInstance } from '../state/chartState';

import { getTranslation } from '../i18n/defaults';
import { isUndrawnIndicator } from './indicatorPanes';

export interface SharedNoticeLabel {
  name: string;
  /** Null for an indicator with nothing to explain. */
  notice: string | null;
  /** One that is not drawn here has no settings to open. */
  hasSettings: boolean;
}

const TEXTS = {
  private: 'privateIndicatorNotice',
  notAvailable: 'indicatorNotAvailable',
  defaultSettings: 'indicatorDefaultSettings',
} as const;

export const getSharedNoticeLabel = (
  { name, sharedNotice }: Pick<IndicatorInstance, 'name' | 'sharedNotice'>,
  translations?: ChartFailureNoticeTranslations,
): SharedNoticeLabel => ({
  name: sharedNotice === 'private' ? getTranslation(translations, 'privateIndicator') : name,
  notice: sharedNotice ? getTranslation(translations, TEXTS[sharedNotice]) : null,
  hasSettings: !isUndrawnIndicator({ sharedNotice }),
});
