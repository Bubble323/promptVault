/**
 * @project PromptVault (https://github.com/SagarBiswas-MultiHAT/promptVault)
 * @author Sagar Biswas (@SagarBiswas-MultiHAT) <https://multihat.dev>
 * @copyright Copyright (c) 2026 Sagar Biswas (MultiHAT)
 * @license SPDX-License-Identifier: Apache-2.0
 *
 * Vault Protocol Settings: the PIN, cloud sync, backup/restore, a summary of
 * what the storage layer actually is, and the display language.
 *
 * `lazy()`-loaded by `App`, and it imports `Modal` statically. That combination is
 * what keeps the modal machinery out of the initial chunk while letting the bundler
 * hoist `Modal` into a chunk shared with every other dialog - the same net effect
 * as the previous arrangement, where `App` lazily imported `Modal` itself.
 */

import { ChangeEvent } from 'react';
import { Cloud, Command, Download, Github, Keyboard, Languages, LogOut, Mail, RefreshCcw, ShieldCheck, Upload, User } from 'lucide-react';

import { APP_VERSION, SCHEMA_VERSION } from '../constants.ts';
import { useI18n } from '../i18n/index.tsx';
import { SUPPORTED_LOCALES, type SupportedLocale } from '../i18n/locales.ts';
import type { CloudSyncController } from '../hooks/useCloudSync.ts';
import { formatTimestamp } from '../utils/vault.ts';
import { Modal } from './Modal.tsx';

export interface SettingsModalProps {
  onClose: () => void;
  hasPin: boolean;
  /** Opens the PIN screen in "confirm to remove" mode. */
  onRemoveLock: () => void;
  onCreatePin: () => void;
  onImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onExport: () => void;
  sync: CloudSyncController;
  /** Opens the Protocol Shortcuts modal (used on mobile where the floating button is hidden). */
  onOpenShortcuts: () => void;
}

export function SettingsModal({
  onClose,
  hasPin,
  onRemoveLock,
  onCreatePin,
  onImport,
  onExport,
  sync,
  onOpenShortcuts,
}: SettingsModalProps) {
  const { locale, setLocale, t } = useI18n();

  const localeLabel = (candidate: SupportedLocale) =>
    candidate === 'en' ? t('settings.english') : t('settings.chineseSimplified');

  return (
    <Modal isOpen={true} onClose={onClose} title={t('settings.title')}>
      <div className="space-y-8">
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-vault-accent font-mono uppercase tracking-widest text-[10px] font-bold">
            <ShieldCheck size={14} />
            <span>{t('settings.vaultEncryption')}</span>
          </div>
          <div className="p-6 bg-vault-bg/50 border border-vault-border rounded-2xl flex items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-medium">{hasPin ? t('settings.removeEncryption') : t('settings.encryptVault')}</p>
              <p className="text-xs text-vault-text-muted font-mono">
                {hasPin ? t('settings.removeEncryptionHint') : t('settings.encryptVaultHint')}
              </p>
            </div>
            {hasPin ? (
              <button
                onClick={onRemoveLock}
                className="px-4 py-2 border border-red-500/30 text-red-500 hover:bg-red-500 hover:text-white rounded-lg text-[10px] font-mono tracking-widest uppercase transition-all"
              >
                {t('settings.removeEncryption')}
              </button>
            ) : (
              <button
                onClick={onCreatePin}
                className="px-4 py-2 bg-vault-accent text-vault-bg rounded-lg text-[10px] font-mono font-bold tracking-widest uppercase transition-all"
              >
                {t('settings.encryptVault')}
              </button>
            )}
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2 text-vault-accent-blue font-mono uppercase tracking-widest text-[10px] font-bold">
            <Languages size={14} />
            <span>{t('settings.language')}</span>
          </div>
          <div className="p-6 bg-vault-bg/50 border border-vault-border rounded-2xl flex items-center justify-between gap-4">
            <p className="text-xs text-vault-text-muted font-mono">{t('settings.languageHint')}</p>
            <div className="flex items-center gap-1">
              {SUPPORTED_LOCALES.map((candidate) => (
                <button
                  key={candidate}
                  onClick={() => setLocale(candidate)}
                  className={`px-3 py-1.5 rounded-lg text-[10px] font-mono font-bold tracking-widest uppercase transition-all ${
                    locale === candidate
                      ? 'bg-vault-accent text-vault-bg'
                      : 'border border-vault-border text-vault-text-muted hover:text-vault-text hover:border-vault-text-muted'
                  }`}
                >
                  {localeLabel(candidate)}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2 text-vault-accent-blue font-mono uppercase tracking-widest text-[10px] font-bold">
            <Cloud size={14} />
            <span>{t('settings.cloudSync')}</span>
          </div>
          <div className="p-6 bg-vault-bg/50 border border-vault-border rounded-2xl space-y-4">
            {!sync.configured ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t('settings.supabaseNotConfigured')}</p>
                <p className="text-xs text-vault-text-muted font-mono">
                  {t('settings.supabaseNotConfiguredHint')}
                </p>
              </div>
            ) : !sync.ready ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t('settings.checkingSignIn')}</p>
                <p className="text-xs text-vault-text-muted font-mono">{t('settings.checkingSignInHint')}</p>
              </div>
            ) : sync.session ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-vault-panel-bright border border-vault-border flex items-center justify-center">
                      <User size={16} className="text-vault-text-muted" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium">{t('settings.signedIn')}</p>
                      <p className="text-xs text-vault-text-muted font-mono">{sync.session.user.email || t('settings.unknownUser')}</p>
                    </div>
                  </div>
                  <button
                    onClick={sync.signOut}
                    className="px-4 py-2 border border-vault-border text-vault-text-muted hover:text-vault-text hover:border-vault-text-muted rounded-lg text-[10px] font-mono font-bold tracking-widest uppercase transition-all flex items-center gap-2"
                  >
                    <LogOut size={12} />
                    {t('settings.signOut')}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg border border-vault-border bg-vault-panel-bright/40">
                    <p className="text-[9px] font-mono text-vault-text-muted uppercase tracking-widest">{t('settings.syncStatus')}</p>
                    <p aria-live="polite" aria-atomic="true" className={`text-sm font-semibold ${sync.status === 'error' ? 'text-red-400' : sync.status === 'syncing' ? 'text-vault-accent-blue' : 'text-vault-text'}`}>
                      {sync.status === 'syncing' ? t('settings.syncing') : sync.status === 'error' ? t('settings.error') : t('settings.idle')}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-vault-border bg-vault-panel-bright/40">
                    <p className="text-[9px] font-mono text-vault-text-muted uppercase tracking-widest">{t('settings.lastSynced')}</p>
                    <p aria-live="polite" aria-atomic="true" className="text-sm font-semibold text-vault-text">{formatTimestamp(sync.lastSyncedAt, { locale })}</p>
                  </div>
                </div>

                {sync.error && (
                  <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-mono">
                    {sync.error}
                  </div>
                )}

                <div className="flex items-center justify-center">
                  <button
                    onClick={sync.syncNow}
                    className="px-4 py-2 bg-vault-accent-blue text-vault-bg rounded-lg text-[10px] font-mono font-bold tracking-widest uppercase transition-all flex items-center gap-2"
                  >
                    <RefreshCcw size={12} />
                    {t('settings.syncNow')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1">
                  <p className="text-sm font-medium">{t('settings.signInToSync')}</p>
                  <p className="text-xs text-vault-text-muted font-mono">{t('settings.signInToSyncHint')}</p>
                </div>
                <div className="grid grid-cols-1 gap-3">
                  <button
                    onClick={sync.signIn}
                    className="px-4 py-2 border border-vault-border text-vault-text-muted hover:text-vault-text hover:border-vault-text-muted rounded-lg text-[10px] font-mono font-bold tracking-widest uppercase transition-all flex items-center justify-center gap-2"
                  >
                    <span
                      className="w-4 h-4 rounded-full"
                      style={{ background: 'conic-gradient(#4285F4 0deg 90deg, #34A853 90deg 180deg, #FBBC05 180deg 270deg, #EA4335 270deg 360deg)' }}
                    />
                    {t('settings.continueWithGoogle')}
                  </button>
                </div>

                {sync.error && (
                  <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-mono">
                    {sync.error}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2 text-vault-accent font-mono uppercase tracking-widest text-[10px] font-bold">
            <Download size={14} />
            <span>{t('settings.dataManagement')}</span>
          </div>
          <div className="p-6 bg-vault-bg/50 border border-vault-border rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-medium">{t('settings.backupRestore')}</p>
              <p className="text-xs text-vault-text-muted font-mono">{t('settings.backupRestoreHint')}</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <label className="cursor-pointer px-4 py-2 border border-vault-border text-vault-text-muted hover:text-vault-text hover:border-vault-text-muted rounded-lg text-[10px] font-mono font-bold tracking-widest uppercase transition-all flex items-center gap-2">
                <Upload size={14} /> {t('common.import')}
                <input type="file" accept=".json" onChange={onImport} className="hidden" />
              </label>
              <button
                onClick={onExport}
                className="px-4 py-2 bg-vault-border text-vault-text hover:bg-vault-accent hover:text-vault-bg rounded-lg text-[10px] font-mono font-bold tracking-widest uppercase transition-all flex items-center gap-2"
              >
                <Download size={14} /> {t('common.export')}
              </button>
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2 text-vault-accent-blue font-mono uppercase tracking-widest text-[10px] font-bold">
            <Command size={14} />
            <span>{t('settings.architectureDetails')}</span>
          </div>
          <div className="p-6 bg-vault-bg/50 border border-vault-border rounded-2xl space-y-4">
            <div className="flex justify-between items-center text-xs">
              <span className="text-vault-text-muted font-mono">{t('settings.appVersion')}</span>
              <span className="font-mono text-vault-accent-blue">{APP_VERSION}</span>
            </div>
            <div className="flex justify-between items-center text-xs">
              <span className="text-vault-text-muted font-mono">{t('settings.schemaVersion')}</span>
              <span className="font-mono text-vault-text-muted">{SCHEMA_VERSION}</span>
            </div>
            <div className="flex justify-between items-center text-xs">
              <span className="text-vault-text-muted font-mono">{t('settings.storageEngine')}</span>
              <span className="font-mono">{t('settings.storageEngineValue')}</span>
            </div>
            <div className="flex justify-between items-center text-xs">
              <span className="text-vault-text-muted font-mono">{t('settings.encryption')}</span>
              <span className="font-mono opacity-50 italic">{hasPin ? t('settings.encryptionAesGcm') : t('settings.notEnabled')}</span>
            </div>

            {/* Mobile-only shortcuts entry - desktop uses the floating ? button */}
            <div className="pt-2 border-t border-vault-border/50">
              <button
                onClick={() => { onClose(); onOpenShortcuts(); }}
                className="w-full flex items-center justify-between text-xs py-1 group"
              >
                <span className="text-vault-text-muted font-mono">{t('settings.protocolShortcuts')}</span>
                <span className="flex items-center gap-1.5 text-vault-text-muted group-hover:text-vault-accent transition-colors">
                  <Keyboard size={12} />
                  <span className="font-mono text-[10px] uppercase tracking-widest">{t('common.view')}</span>
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* About & Attribution */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-vault-text-muted font-mono uppercase tracking-widest text-[10px] font-bold">
            <span>{t('settings.aboutLicense')}</span>
          </div>
          <div className="p-6 bg-vault-bg/50 border border-vault-border rounded-2xl space-y-3">
            <a
              href="https://multihat.dev"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between text-xs group"
            >
              <span className="text-vault-text-muted font-mono">{t('settings.author')}</span>
              <span className="flex items-center gap-1.5 text-vault-text-muted group-hover:text-vault-accent transition-colors font-mono">
                <User size={12} />
                {t('settings.authorValue')}
              </span>
            </a>
            <div className="border-t border-vault-border/50" />
            <a
              href="mailto:sagarbiswas@multihat.dev"
              className="flex items-center justify-between text-xs group"
            >
              <span className="text-vault-text-muted font-mono">{t('settings.contact')}</span>
              <span className="flex items-center gap-1.5 text-vault-text-muted group-hover:text-vault-accent transition-colors font-mono">
                <Mail size={12} />
                sagarbiswas@multihat.dev
              </span>
            </a>
            <div className="border-t border-vault-border/50" />
            <a
              href="https://github.com/SagarBiswas-MultiHAT/promptVault"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between text-xs group"
            >
              <span className="text-vault-text-muted font-mono">{t('settings.canonicalSource')}</span>
              <span className="flex items-center gap-1.5 text-vault-text-muted group-hover:text-vault-accent transition-colors font-mono">
                <Github size={12} />
                {t('settings.canonicalSourceValue')}
              </span>
            </a>
            <div className="border-t border-vault-border/50" />
            <div className="flex items-center justify-between text-xs">
              <span className="text-vault-text-muted font-mono">{t('settings.license')}</span>
              <a
                href="https://github.com/SagarBiswas-MultiHAT/promptVault/blob/main/LICENSE"
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-emerald-400 hover:text-emerald-300 transition-colors text-[11px]"
              >
                {t('settings.licenseValue')}
              </a>
            </div>
            <div className="border-t border-vault-border/50" />
            <div className="flex items-center justify-between text-xs">
              <span className="text-vault-text-muted font-mono">{t('settings.privacyPolicy')}</span>
              <a
                href="https://github.com/SagarBiswas-MultiHAT/promptVault/blob/main/PRIVACY.md"
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-vault-accent hover:underline transition-colors text-[11px]"
              >
                {t('settings.privacyPolicyValue')}
              </a>
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}
