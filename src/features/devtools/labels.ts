import type { SupportedLocale } from '../../i18n/locales.ts';

/**
 * Minimal eager-loaded labels for shell entry points (AppHeader, ShortcutsModal)
 * so the full `devtools` dictionaries remain code-split inside the lazy drawer chunk.
 */
export interface DevtoolsShellLabels {
  readonly openDrawer: string;
  readonly shortcutLabel: string;
}

export const devtoolsShellLabels: Readonly<Record<SupportedLocale, DevtoolsShellLabels>> = {
  en: {
    openDrawer: 'Developer Utilities',
    shortcutLabel: 'Developer Utilities',
  },
  'zh-CN': {
    openDrawer: '开发者工具箱',
    shortcutLabel: '开发者工具箱',
  },
};
