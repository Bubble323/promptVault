/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 *
 * The four dialogs that replaced native `window.prompt` / `confirm` / `alert`.
 *
 * They share a module because they share a chunk: each is a few dozen lines, all
 * four import the same `Modal`, and splitting them four ways would mean four
 * requests for what amounts to one screen's worth of markup.
 */

import { AlertCircle } from 'lucide-react';

import { useI18n } from '../i18n/index.tsx';
import { VaultData } from '../types.ts';
import { Modal } from './Modal.tsx';

const cancelButtonClass =
  'px-4 py-2 border border-vault-border text-vault-text-muted hover:text-vault-text rounded-xl transition-all text-[10px] font-mono font-bold tracking-widest uppercase';

/** Replaces `window.prompt('Category Name:')`. */
export function CategoryCreateDialog({
  name,
  onNameChange,
  onCancel,
  onConfirm,
}: {
  name: string;
  onNameChange: (next: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <Modal isOpen={true} onClose={onCancel} title={t('dialogs.newCategory')}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm();
        }}
        className="space-y-5"
      >
        <div>
          <label
            htmlFor="new-category-name"
            className="block text-[10px] font-mono uppercase tracking-widest text-vault-text-muted mb-2"
          >
            {t('dialogs.categoryName')}
          </label>
          <input
            id="new-category-name"
            autoFocus
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            placeholder={t('dialogs.categoryNamePlaceholder')}
            className="w-full bg-vault-bg border border-vault-border rounded-xl px-4 py-2.5 focus:border-vault-accent/50 focus:shadow-[0_0_0_3px_rgba(245,158,11,0.08)] outline-none transition-all font-mono text-sm"
          />
        </div>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onCancel} className={cancelButtonClass}>
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="btn-primary !text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {t('common.create')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Replaces the `confirm()` that used to live inside `Sidebar`. */
export function CategoryDeleteDialog({
  categoryName,
  promptCount,
  onCancel,
  onConfirm,
}: {
  categoryName: string | undefined;
  promptCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <Modal isOpen={true} onClose={onCancel} title={t('dialogs.deleteCategory')}>
      <div className="space-y-5">
        <p className="text-sm text-vault-text-muted leading-relaxed">
          {t('dialogs.deleteCategoryConfirm', {
            category: categoryName ?? t('dialogs.thisCategory'),
            count: promptCount,
            unit: promptCount === 1 ? t('vault.prompt') : t('vault.prompts'),
          })}
        </p>
        <div className="flex justify-end gap-3">
          <button onClick={onCancel} className={cancelButtonClass}>
            {t('common.cancel')}
          </button>
          <button
            onClick={onConfirm}
            className="px-4 py-2 bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 rounded-xl transition-all text-[10px] font-mono font-bold tracking-widest uppercase"
          >
            {t('common.delete')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Replaces `window.confirm` on import. */
export function ImportConfirmDialog({
  incoming,
  onCancel,
  onConfirm,
}: {
  incoming: VaultData;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <Modal isOpen={true} onClose={onCancel} title={t('dialogs.importBackup')}>
      <div className="space-y-5">
        <p className="text-sm text-vault-text-muted leading-relaxed">
          {t('dialogs.importContains', {
            promptCount: incoming.prompts.length,
            promptUnit: incoming.prompts.length === 1 ? t('vault.prompt') : t('vault.prompts'),
            categoryCount: incoming.categories.length,
            categoryUnit: incoming.categories.length === 1 ? t('common.category') : t('vault.categories'),
          })}
        </p>
        <p className="text-xs text-vault-text-muted leading-relaxed">
          {t('dialogs.importMerges')}
        </p>
        <div className="flex justify-end gap-3">
          <button onClick={onCancel} className={cancelButtonClass}>
            {t('common.cancel')}
          </button>
          <button onClick={onConfirm} className="btn-primary !text-[11px]">
            {t('common.import')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Replaces `window.alert('Invalid import file.')`, which said nothing about *why*
 * the file was rejected.
 */
export function ImportErrorDialog({
  problems,
  onClose,
}: {
  problems: string[];
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Modal isOpen={true} onClose={onClose} title={t('dialogs.importFailed')}>
      <div className="space-y-5">
        <p className="text-sm text-vault-text-muted leading-relaxed">
          {t('dialogs.importFailedMessage')}
        </p>
        <ul className="space-y-2">
          {problems.map((problem) => (
            <li
              key={problem}
              className="flex items-start gap-2.5 p-3 bg-red-500/8 border border-red-500/20 rounded-xl"
            >
              <AlertCircle size={14} className="text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="text-xs font-mono text-vault-text-muted leading-relaxed">{problem}</span>
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <button onClick={onClose} className="btn-primary !text-[11px]">
            {t('common.close')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
