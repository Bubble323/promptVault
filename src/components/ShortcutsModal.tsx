/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 */

import { Command } from 'lucide-react';

import { devtoolsShellLabels } from '../features/devtools/labels.ts';
import { useI18n } from '../i18n/index.tsx';
import type { MessageKey } from '../i18n/translate.ts';
import { Modal } from './Modal.tsx';

const SHORTCUTS: { label: MessageKey; keys: string[]; uppercase?: boolean }[] = [
  { label: 'shortcuts.spotlight', keys: ['⌘', 'K'] },
  { label: 'shortcuts.newEntry', keys: ['⌘', 'N'] },
  { label: 'shortcuts.closeInterface', keys: ['Esc'], uppercase: true },
  { label: 'shortcuts.toggleManual', keys: ['?'] },
];

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  const { t, locale } = useI18n();
  const entries = [
    ...SHORTCUTS.map(({ label, keys, uppercase }) => ({
      id: label,
      text: t(label),
      keys,
      uppercase,
    })),
    {
      id: 'devtools.toggle',
      text: devtoolsShellLabels[locale].shortcutLabel,
      keys: ['⌘', '.'],
      uppercase: false,
    },
  ];
  return (
    <Modal isOpen={true} onClose={onClose} title={t('shortcuts.title')}>
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-3">
          {entries.map(({ id, text, keys, uppercase }) => (
            <div
              key={id}
              className="flex items-center justify-between p-4 bg-vault-bg border border-vault-border rounded-xl"
            >
              <span className="text-xs font-mono uppercase tracking-widest text-vault-text-muted">{text}</span>
              <div className="flex gap-1">
                {keys.map((key) => (
                  <kbd
                    key={key}
                    className={`px-2 py-1 bg-vault-panel border border-vault-border rounded-md text-[10px] font-mono shadow-sm${uppercase ? ' uppercase' : ''}`}
                  >
                    {key}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 p-4 bg-vault-accent/10 border border-vault-accent/20 rounded-xl">
          <Command size={18} className="text-vault-accent" />
          <p className="text-[10px] font-mono text-vault-text-muted uppercase leading-relaxed">{t('shortcuts.hotkeysActive')}</p>
        </div>
      </div>
    </Modal>
  );
}
