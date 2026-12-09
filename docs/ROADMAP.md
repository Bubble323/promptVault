# PromptVault — Architecture Audit & 3-Milestone Roadmap

| Metadata | Details |
| :--- | :--- |
| **Document Type** | Architecture audit, defect triage, and parallel execution blueprint |
| **Audited Revision** | `96de3e7` (`main`) — package version `2.2.1`, vault schema `2.0.0` |
| **Audit Date** | 2026-12-09 |
| **Scope** | `src/`, `server/`, `tests/`, `package.json`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts` |
| **Role** | Principal Software Architect & Milestone Gatekeeper |
| **Status** | Binding for Milestones 1–3. Changes to this file require gatekeeper review. |

### Baseline Health (measured at audit time, Node `v22.23.5`)

| Gate | Command | Result |
| :--- | :--- | :--- |
| Type safety | `npm run typecheck` (4 projects: client, server, node configs, tests) | ✅ Pass |
| Unit tests (host locale `en-US`) | `npm run test` | ✅ **81 / 81** passed, 11 files |
| Unit tests (host locale `zh-CN`) | `LC_ALL=zh_CN.UTF-8 npx vitest run tests/unit/vault.test.ts` | ❌ **1 failed**: `expected '2分钟前' to be '2 minutes ago'` |
| Production build | `npm run build` | ✅ Pass |

---

## 1. Architecture & Security Data Flow

### 1.1 Module Responsibility Map

#### `src/` — React 19 SPA (offline-first client)

| Module | Responsibility | Key Notes |
| :--- | :--- | :--- |
| `main.tsx`, `App.tsx` | Bootstraps the app and composes hooks with the layout. Lazy-loads `StatsDashboard`, `AiAssistantWidget`, and `PinLock`. | **`App.tsx:201` returns `<PinLock>` early while locked**, so every component in the unlocked tree (including the AI widget) is unmounted on lock and its state is discarded. |
| `utils/crypto.ts` | WebCrypto envelope: PBKDF2-SHA-256 KEK derivation, AES-256-GCM DEK wrapping, payload encryption, envelope type guard. | Pure, no DOM; tested in the Node environment. |
| `utils/vault.ts` | Pure vault helpers: validation (`isValidVaultData`, `describeVaultProblems`), repair (`sanitize*`), `formatTimestamp`, `extractVariables`, search/sort selectors. | **Contains the locale-coupling defect (§2).** |
| `utils/storage.ts` | Fault-tolerant `localStorage` I/O. Separates `quota` failures from `unavailable` ones and never throws. | 13 unit tests. |
| `utils/merge.ts` | Last-Write-Wins vault merge with 30-day tombstone retention. | Used by import and by cloud sync. |
| `utils/supabase.ts` | Optional Supabase client. It is `null` when the `VITE_SUPABASE_*` variables are unset. | Build-time env; the anon key is public by design. |
| `hooks/useVault.ts` | Vault state machine: load, persist (versioned writes), `protect`, `unlock`, `recover`, `lock`, `removeProtection`, plus prompt and category CRUD. | Holds the DEK in `keyRef` (non-extractable `CryptoKey`) and the envelope in `envelopeRef`. |
| `hooks/useCloudSync.ts` | Push and pull against the Supabase `vaults` table, conflict merge, status reporting. | Enabled only while unlocked (`App.tsx:53`). |
| `hooks/useSyncMeta.ts`, `useOverlays.ts`, `useKeyboardShortcuts.ts`, `useMediaQuery.ts`, `useMotion.ts`, `useLazyModule.ts`, `useOnlineStatus.ts` | UI infrastructure: sync bookkeeping, modal stack, shortcuts, responsive and motion helpers, idle-time module loading. | Contain no security logic. |
| `components/*` | Presentation. `PinLock` (create, unlock, and recover flows), `AiAssistantWidget` (Librarian UI), `SettingsModal` (sync and protection controls), and others. | All user-facing strings are **hard-coded English**. There is no i18n layer. |
| `constants.ts`, `types.ts` | Storage keys, the initial vault, the schema version, and domain types. | `LOCAL_STORAGE_KEY = 'prompt-vault-data'`. |

#### `server/` — Express AI proxy (keys never reach the browser)

| Module | Responsibility |
| :--- | :--- |
| `index.ts` | Wiring only: compression, security headers, CORS, logging, a 1 MB JSON body limit, the rate limiter on `/api`, the SPA static fallback in production, graceful shutdown. |
| `config.ts` | Every tunable, resolved **once at import time** (`dotenv` with no override). Contains the Gemini key pool, Groq key, models, timeouts, limits, and `validateConfig()`, which fails fast in production. |
| `routes.ts` | `POST /api/suggest` (with input validation and clamping in `parseSuggestBody`) and `GET /api/health`. |
| `suggest.ts` | Pipeline: cache, provider chain, JSON extraction (one repair retry), normalization. Also owns per-slot circuit breakers, in-flight dedupe, and the closed-vocabulary failure classification for `/api/health`. |
| `providers/gemini.ts` | Gemini `generateContent` adapter. Uses the `x-goog-api-key` header, structured output with automatic downgrade, and truncation and block detection. |
| `providers/groq.ts` | Groq adapter for the **OpenAI-compatible `/chat/completions`** endpoint, with `json_object` mode, input truncation, and `finish_reason: length` detection. |
| `providers/http.ts` | `fetchWithDeadline` (`AbortSignal.timeout`, which maps to `ProviderError`) and `readErrorBody` (truncated to 500 characters). |
| `prompts/{analyze,improve,shared}.ts` | Prompt builders, JSON schemas, the user-prompt delimiter wrapper, and the repair notice. |
| `normalize.ts`, `json.ts`, `cache.ts` | Response normalization (the real contract), tolerant JSON extraction, and a TTL+LRU response cache with in-flight coalescing. |
| `errors.ts` | `HttpError` (client-safe message), `UpstreamError` (502), `ProviderError` (internal, carries the upstream status). |
| `middleware/*` | CSP and security headers (CSP in production only), CORS allowlist, per-IP token-bucket rate limit (30 req/min), request logging, and the JSON error handler. |

#### `tests/` — Verification

| Suite | Files | Tests | Environment |
| :--- | :--- | ---: | :--- |
| Server cache | `cache.test.ts` | 12 | node |
| Crypto envelope | `crypto.test.ts` | 4 | node |
| JSON extraction | `json.test.ts` | 9 | node |
| Merge / tombstones | `merge.test.ts` | 3 | node |
| Response normalization | `normalize.test.ts` | 15 | node |
| PIN lock UI | `PinLock.test.tsx` | 5 | jsdom |
| Prompt builders | `prompts.test.ts` | 10 | node |
| Storage I/O | `storage.test.ts` | 13 | node / stubbed |
| Media query hook | `useMediaQuery.test.tsx` | 8 | jsdom |
| Lock zeroing | `useVault.test.tsx` | 1 | jsdom |
| Timestamp formatting | `vault.test.ts` | 1 | node |
| **Total (baseline)** | **11 files** | **81** | |
| E2E (Playwright, not in `npm run test`) | `tests/e2e/{lock,ui,vault}.spec.ts` | — | Chromium |

**Coverage gaps the roadmap closes:** nothing tests `server/suggest.ts`, `server/providers/*`, `server/routes.ts`, or `server/config.ts` today, and there are no i18n tests.

### 1.2 Offline-First Encryption Pipeline

**Primitives** (`src/utils/crypto.ts`):

| Parameter | Value |
| :--- | :--- |
| KDF | PBKDF2-SHA-256, `PBKDF2_ITERATIONS = 600_000`, 16-byte random salt per wrapper |
| Wrapping cipher | AES-256-GCM, 12-byte random IV per wrapper |
| Data encryption key (DEK) | 32 random bytes from `crypto.getRandomValues`, imported as a **non-extractable** `CryptoKey` |
| Payload cipher | AES-256-GCM, fresh 12-byte IV on **every** write (`updateEncryptedVault`) |
| Recovery key | 32 random bytes rendered as 64 hex characters. Shown once and never stored. |
| Envelope | `{ schemaVersion: '2.0.0', encryption: { version: 1, algorithm, kdf, iterations, mode, primary, recovery, payload } }` |

```mermaid
flowchart TD
    subgraph Protect["protect(secret, mode) — useVault.ts"]
        A[random 32-byte DEK] --> B[importKey non-extractable]
        S1[PIN / passphrase] --> K1["PBKDF2 600k + salt₁ → KEK₁"]
        R[random recovery key<br/>64 hex chars] --> K2["PBKDF2 600k + salt₂ → KEK₂"]
        A --> W1["AES-GCM(KEK₁, iv₁) → primary wrapper"]
        A --> W2["AES-GCM(KEK₂, iv₂) → recovery wrapper"]
        K1 --> W1
        K2 --> W2
        V[VaultData JSON] --> P["AES-GCM(DEK, iv₃) → payload"]
        B --> P
    end
    W1 & W2 & P --> E[(localStorage<br/>prompt-vault-data)]
    E --> U{"unlock(secret) or recover(key)"}
    U -->|"derive KEK, unwrap DEK, decrypt payload"| M["keyRef = DEK<br/>data = sanitizeVault(plaintext)"]
    M -->|"every edit → updateEncryptedVault (new IV)"| E
    M -->|"lock()"| L["keyRef = null<br/>data = dataRef = INITIAL_DATA<br/>(only theme preserved)<br/>App renders PinLock only"]
```

**Lifecycle trace:**

1. **Load** (`loadInitialVault`): raw `localStorage` is read and run through `isEncryptedVault`. If it is an envelope, the app starts **locked** with `INITIAL_DATA` in memory. Otherwise it loads the plaintext v1 vault through `sanitizeVault`.
2. **Protect** (`createEncryptedVault`): the primary wrapper, the recovery wrapper, and the payload are computed in parallel. The envelope is written **before** in-memory state is switched, so a failed write leaves the plaintext vault intact.
3. **Unlock / Recover**: the KEK is derived and the DEK is unwrapped. A GCM auth-tag failure means a wrong secret and returns `false`; no oracle beyond that. The payload is decrypted and sanitized, then the DEK is installed into `keyRef`.
4. **Persist**: every `data` change re-encrypts with a fresh IV. `writeVersion` drops stale async encryptions so an older WebCrypto result can never overwrite a newer edit.
5. **Lock** (`useVault.ts` `lock`): drops the `CryptoKey` reference, replaces both React state and `dataRef` with `INITIAL_DATA` (only `isDarkMode` survives), and `App` unmounts the whole unlocked tree. Verified by `useVault.test.tsx` (*"zeroes decrypted prompts from React state and dataRef immediately upon manual lock"*).

**Audit findings — encryption boundary** (for information only; out of scope for M1–M3 unless a milestone touches the file):

| ID | Severity | Finding | Recommendation |
| :--- | :--- | :--- | :--- |
| SEC-1 | Medium | "Zeroing on lock" works at the **reference level**. JS strings are immutable, so decrypted plaintext stays in the heap until GC. Raw DEK bytes are never wiped either: `rawKey` in `createEncryptedVault` and `raw` in `unwrapKey`. | Best effort: call `rawKey.fill(0)` and `new Uint8Array(raw).fill(0)` after import. In the threat model, describe this as reference zeroing, not memory wiping. |
| SEC-2 | Medium | `envelope.encryption.iterations` is **stored but ignored**. `deriveKek` always uses the `PBKDF2_ITERATIONS` constant, so raising the constant later would make every existing vault impossible to unlock. | Derive with `envelope.encryption.iterations` on unlock and use the constant only on create. |
| SEC-3 | High (documentation accuracy) | Cloud sync (`useCloudSync.ts:118–128`) upserts **plaintext** `VaultData` to Supabase, protected by RLS. Local encryption covers data at rest only. `docs/03-architecture/architecture.md` calls this the "Encrypted Satellite Relay". | Correct the docs now. Consider end-to-end encrypted sync (upload the envelope, not the data) as a future milestone. |
| SEC-4 | Low | No auto-lock on idle or `visibilitychange`. Lock is manual only. | Future milestone. |
| SEC-5 | Low | `/api/suggest` returns the slot label `gemini[N]` in `provider`, which tells any caller how many keys the pool holds. | Collapse to `gemini` on the wire (M2, `server/suggest.ts`). |
| SEC-6 | Info | The unlock path accepts 4+ digit PINs while create requires 6+ (`PinLock.tsx:33`). This is legacy compatibility. | Document it. Do not change it in M1–M3. |

### 1.3 AI Librarian Request Flow (Evaluate → Refine)

```mermaid
sequenceDiagram
    autonumber
    participant W as AiAssistantWidget (browser)
    participant X as Express /api (rate limit 30/min/IP)
    participant R as routes.parseSuggestBody
    participant S as suggest.generateSuggestion
    participant C as Response cache (TTL 30m, 200 entries)
    participant G as Gemini key pool gemini[0..n]
    participant Q as Groq (OpenAI-compatible)
    W->>X: POST /api/suggest {prompt, categories, mode:"analyze"|"improve"}
    X->>R: trim; 3 ≤ len ≤ 10 000; ≤ 64 categories / 2 000 chars
    R->>S: {prompt, categories, mode}
    S->>C: resolve(hash(mode, prompt, categories)) — coalesces in-flight duplicates
    C-->>S: miss → produce()
    S->>G: for each slot: skip if cooling down or in flight; else requestGemini (35s deadline)
    G-->>S: 429 → cooldown (retry-after or 60s) · 401/403 → 1h · timeout/5xx → 60s
    S->>Q: if every Gemini slot failed: requestGroq (20s deadline, input ≤ 6 000 chars, max_tokens 1 024)
    Q-->>S: rawText
    S->>S: extractJson → on failure ONE repair retry through the whole chain
    S->>S: normalizeAnalyzeResponse / normalizeImproveResponse (empty improvedPrompt → 502)
    S-->>W: 200 {…result, provider}  |  400 validation · 502 UpstreamError · 503 not configured
```

**Client side** (`AiAssistantWidget.tsx`):

- **Step 1, Evaluate** (`handleEvaluate`, `mode: 'analyze'`): returns a quality score, label, weak spots, improvements, confidence, and suggested title, category, and tags. The response is defensively re-validated client-side.
- **Step 2, Refine** (`handleImprove`, `mode: 'improve'`): runs only on an explicit click and returns `improvedPrompt` plus `improvementsMade`.
- **Step 3, Use improved** (`handleUseImprovedPrompt`): swaps in the improved text and **re-runs Evaluate**.
- **Step 4, Confirm** (`handleConfirm`): resolves the category by name, falling back to `General` and then to the first category, and calls `vault.createPrompt`. That write is then encrypted by the persistence effect when protection is on.

**Trust boundaries:**

- The browser never contacts an AI vendor. The production CSP `connect-src` deliberately omits the providers.
- Keys live only in server env vars and travel in headers (`x-goog-api-key`, `Authorization: Bearer`), never in URLs.
- `/api/health` exposes a **closed failure vocabulary** (`classify()`) and never raw upstream bodies.
- Prompt plaintext *does* leave the device when the user invokes the Librarian. That is the only egress path for vault content other than opt-in Supabase sync.

**Structural limitation relevant to M2:** the provider order is **hard-coded** in `callProviders()`: a Gemini loop, then a Groq `if` block. `getProviderStatus()`, `routes.ts` (`models: { gemini, groq }`), and `validateConfig()` all enumerate the two providers by name. Adding providers without a registry would add another copy-pasted branch in four places.

---

## 2. Baseline Defect Triage — Locale Coupling Bug

### 2.1 Symptom

`tests/unit/vault.test.ts › formatTimestamp › formats recent sync times relatively` passes on `en-US` hosts and fails anywhere else:

```text
$ LC_ALL=zh_CN.UTF-8 npx vitest run tests/unit/vault.test.ts
AssertionError: expected '2分钟前' to be '2 minutes ago'
```

Reproduced on this audit host. `LC_ALL=de_DE.UTF-8` yields `'vor 2 Minuten'`.

### 2.2 Root Cause

```ts
// src/utils/vault.ts — formatTimestamp
const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
```

| # | Cause | Effect |
| :--- | :--- | :--- |
| RC-1 | Passing `undefined` as the locale tells ICU to use the **runtime default locale**. In Node that comes from `LC_ALL` → `LC_MESSAGES` → `LANG`. In browsers it comes from the UI language. | Output depends on the machine. The test asserts English output, so it is non-hermetic. |
| RC-2 | The sentinel strings `'Never'` and `'just now'` are **hard-coded English**, while the relative strings come from ICU in the host locale. | On a non-English browser, users **today** see mixed-language output (`"Never"` next to `"2分钟前"`). |
| RC-3 | `Date.now()` is read implicitly. The test patches it with `vi.setSystemTime` and restores with an inline `vi.useRealTimers()` **after** the assertions. | A failing assertion skips the restore and leaks the mocked clock into later tests in the same file. |
| RC-4 (sibling) | `PromptViewModal.tsx:119` calls `new Date(prompt.createdAt).toLocaleDateString()` with the same implicit locale. | Same coupling with no test coverage. M1 must fix it the same way. |

### 2.3 Fix Specification

**Signature (target, in `src/utils/vault.ts`, owned by M1):**

```ts
export interface FormatTimestampOptions {
  /** BCP 47 tag from the supported set. Defaults to DEFAULT_LOCALE ('en'). Never `undefined` → ICU. */
  locale?: SupportedLocale;
  /** Injectable clock for deterministic tests. Defaults to Date.now(). */
  now?: number;
}

export function formatTimestamp(value: number | null, options?: FormatTimestampOptions): string;
```

**Behavioural contract:**

| Rule | Requirement |
| :--- | :--- |
| R1 — Explicit locale | `Intl.RelativeTimeFormat` is **always** constructed with a concrete tag from `SUPPORTED_LOCALES = ['en', 'zh-CN'] as const`. `undefined` and `navigator.language` are forbidden inside `utils/`. |
| R2 — Deterministic default | If `options.locale` is omitted, use `DEFAULT_LOCALE = 'en'`. Identical inputs must produce identical output on every host. |
| R3 — Localized sentinels | `'Never'` / `'just now'` come from the i18n dictionary for the same locale (`en`: `Never` / `just now`; `zh-CN`: `从未` / `刚刚`). |
| R4 — Injectable clock | `diffMs = value - (options.now ?? Date.now())`. Tests pass `now` explicitly and do not depend on fake timers. |
| R5 — Unchanged thresholds | The 45 s "just now" window, the unit table, `Math.round`, and `numeric: 'auto'` stay byte-for-byte identical, so existing `en` output does not change. |
| R6 — Formatter caching | Cache one `Intl.RelativeTimeFormat` per locale in a module-level `Map` (the component re-renders on every sync tick). |
| R7 — Call sites | `SettingsModal.tsx` passes the active UI locale from the i18n hook. `PromptViewModal.tsx` uses `Intl.DateTimeFormat(locale)`. |

**Expected outputs (verified against Node 22 full-ICU):**

| Input (now = `2026-08-27T12:00:00Z`) | `en` | `zh-CN` |
| :--- | :--- | :--- |
| `null` | `Never` | `从未` |
| `now - 10s` | `just now` | `刚刚` |
| `now - 2 min` | `2 minutes ago` | `2分钟前` |
| `now + 1 day` | `tomorrow` | `明天` |

---

## 3. Three-Milestone Parallel Execution Blueprint

### 3.0 Parallelization Model

```mermaid
gantt
    dateFormat  X
    axisFormat  %s
    section Server
    M2 Multi-provider AI (server-only)   :m2, 0, 3
    section Client
    M1 i18n + locale fix                 :m1, 0, 3
    M3 Dev Utility Drawer (self-contained):m3, 0, 3
    M3 rebase onto M1, seam edits        :m3b, after m1, 1
```

- **M2 is server-only.** It shares zero files with M1 or M3 and can merge in any order.
- **M1 and M3 are both client-side.** Merge order is fixed: **M1 merges first.** M3 builds its feature in an isolated directory, then rebases onto M1 and makes a small number of pre-declared **seam edits** (§3.4).
- One Git worktree and branch per milestone, all branched from the same `main` commit:
  `Bubble323/M1-i18n`, `Bubble323/M2-ai-providers`, `Bubble323/M3-dev-drawer`.
- **No milestone may add a runtime dependency** (`dependencies` in `package.json`) without written gatekeeper approval in its PR. `package.json` and `package-lock.json` are **unowned and frozen** for all three milestones.

### 3.1 File Ownership Matrix

Legend: **O** = owns (may create, modify, or delete) · **S** = seam edit only (the exact lines declared in §3.4) · **—** = must not touch

| Path | M1 i18n | M2 AI | M3 Drawer |
| :--- | :---: | :---: | :---: |
| `src/i18n/**` (new) | **O** | — | S (namespace registration only) |
| `src/utils/vault.ts` | **O** | — | — |
| `src/constants.ts` | **O** (adds `LOCALE_STORAGE_KEY`) | — | — |
| `src/main.tsx` | **O** (provider mount) | — | — |
| `src/App.tsx` | **O** | — | S (lazy import + mount) |
| `src/components/**` (all existing files) | **O** | — | S (`AppHeader.tsx`: one toolbar button) |
| `src/hooks/useKeyboardShortcuts.ts`, `src/components/ShortcutsModal.tsx` | **O** | — | S (one shortcut entry each) |
| `src/features/devtools/**` (new) | — | — | **O** |
| `src/utils/devtools/**` (new) | — | — | **O** |
| `src/utils/crypto.ts`, `storage.ts`, `merge.ts`, `supabase.ts` | — | — | — |
| `src/hooks/useVault.ts`, `useCloudSync.ts`, `useSyncMeta.ts` | — | — | — |
| `src/types.ts` | — | — | — |
| `server/**` | — | **O** | — |
| `.env.example` | — | **O** | — |
| `docs/05-api/api-spec.md`, `docs/05-api/openapi.yaml` | — | **O** | — |
| `index.html` | **O** (`<html lang>` only) | — | — |
| `tests/unit/vault.test.ts` | **O** | — | — |
| `tests/unit/i18n*.test.ts(x)` (new) | **O** | — | — |
| `tests/unit/providers*.test.ts`, `suggest.test.ts`, `routes.test.ts`, `config.test.ts` (new) | — | **O** | — |
| `tests/unit/devtools*.test.ts(x)` (new) | — | — | **O** |
| All other existing `tests/unit/*.test.*` (81-test baseline) | — | — | — |
| `tests/e2e/**` | **O** (selector updates if text changes) | — | — |
| `CHANGELOG.md` | S (one `### Added` entry) | S (one entry) | S (one entry) |
| `package.json`, `package-lock.json`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts` | — | — | — |
| `server/middleware/security.ts` (CSP) | — | — (**CSP must not change**) | — |

Any edit outside a milestone's **O** or **S** cells is a **hard rejection** (§4.3) unless the PR description lists it under "Cross-boundary edits" with justification and gets gatekeeper sign-off.

---

### 3.2 Milestone 1 — Bilingual i18n (`en` / `zh-CN`) & Locale Bug Fix

**Goal:** Every user-facing string renders in English or Simplified Chinese, the choice is persistent, and no utility depends on the host OS locale.

**Scope:**

1. **Type-safe i18n core** in `src/i18n/`, with zero new dependencies:
   - `locales.ts`: `SUPPORTED_LOCALES = ['en', 'zh-CN'] as const`, `type SupportedLocale`, `DEFAULT_LOCALE = 'en'`, `isSupportedLocale()` guard, `resolveInitialLocale(stored, navigatorLanguages)`, which maps any `zh*` to `zh-CN` and everything else to `en`.
   - `messages/en.ts` is the **source of truth**, declared `as const`. `messages/zh-CN.ts` is typed `satisfies Messages`, where `Messages` is derived from `en`. A missing or extra key is a **compile error**.
   - `t(key, params?)` with dot-path keys typed as a union derived from the dictionary (`MessageKey`). Interpolation takes the form `{name}`. Only string replacement is allowed, never HTML.
   - `I18nProvider` and `useI18n()` (React context) expose `{ locale, setLocale, t, formatRelative, formatDate }`.
   - Namespaced dictionaries (`common`, `app`, `vault`, `lock`, `settings`, `librarian`, …) are collected in `messages/index.ts`. This is the registry M3 adds its namespace to (§3.4).
2. **Locale persistence outside the encrypted vault:** store the choice under a new `LOCALE_STORAGE_KEY = 'prompt-vault-locale'` through `utils/storage.ts`.
   - *Rationale:* the lock screen must be localized **before** decryption, so the locale cannot live inside `VaultData`. Keeping it out also avoids a vault schema bump and a sync payload change.
3. **Locale bug fix** exactly as specified in §2.3, including `PromptViewModal` date formatting.
4. **String extraction** from every component in `src/components/**` and `App.tsx`, plus a language switcher in `SettingsModal`. `document.documentElement.lang` follows the active locale.
5. **Server-originated text:** AI Librarian results (`weakSpots`, `improvedPrompt`) and server error messages stay in English in M1. The `/api/suggest` contract is unchanged. Response localization is a follow-up.

**Acceptance criteria:**

| ID | Criterion | Verified by |
| :--- | :--- | :--- |
| M1-AC1 | `formatTimestamp` meets §2.3 rules R1–R7. Both `en` and `zh-CN` are tested for `null`, just-now, past minutes, future day, and past month/year. | `tests/unit/vault.test.ts` (rewritten using `now` injection, no fake timers) |
| M1-AC2 | **The full suite passes under three host locales.** | `npm run test`, `LC_ALL=zh_CN.UTF-8 npm run test`, `LC_ALL=de_DE.UTF-8 npm run test` |
| M1-AC3 | `zh-CN` dictionary parity is enforced at compile time, and a runtime test asserts identical key sets and identical `{param}` placeholders per key. | `npm run typecheck`, `tests/unit/i18n.test.ts` |
| M1-AC4 | `resolveInitialLocale` covers stored valid/invalid values, `zh-TW` and `zh-HK` → `zh-CN`, `fr` → `en`, and an empty navigator → `en`. | `tests/unit/i18n.test.ts` |
| M1-AC5 | The locale switch persists across reloads and **works on the lock screen** before unlock. | `tests/unit/i18n-provider.test.tsx` (jsdom), manual check |
| M1-AC6 | No `undefined` locale argument and no `navigator.language` inside `src/utils/**`. | `grep -rnE "Intl\.[A-Za-z]+\(undefined\|toLocale(Date\|Time)?String\(\)" src/` returns empty |
| M1-AC7 | No user-visible English literal remains in JSX under `src/components/**` (aria-labels and titles included). | PR review, plus `zh-CN` screenshots attached to the PR |
| M1-AC8 | Vault schema stays `2.0.0`. `VaultData` and the sync payload are unchanged. | Diff review: `src/types.ts` untouched |

---

### 3.3 Milestone 2 — Multi-Provider AI Librarian (`OpenAI` & `DeepSeek`)

**Goal:** Replace the hard-coded Gemini → Groq chain with a declarative provider registry, and add OpenAI (plus any OpenAI-compatible endpoint) and DeepSeek as first-class providers with the same reliability guarantees.

**Scope:**

1. **Provider abstraction** (`server/providers/types.ts`):
   ```ts
   export interface AiProvider {
     readonly id: string;               // 'gemini' | 'groq' | 'openai' | 'deepseek' — wire-safe label
     readonly slots: readonly string[]; // one per API key, e.g. ['gemini[0]','gemini[1]']; internal only
     isConfigured(): boolean;
     request(slot: string, promptText: string, schema: unknown): Promise<string>; // throws ProviderError
     readonly model: string;
   }
   ```
2. **Shared OpenAI-compatible adapter:** extract `server/providers/openaiCompatible.ts` from today's `groq.ts`. It is parameterized by `{ id, baseUrl, apiKey, model, timeoutMs, maxOutputTokens, maxPromptChars?, jsonMode }`. Groq, OpenAI, and DeepSeek become thin configurations of it. Groq behaviour must not change (truncation and the `1_024` token cap are preserved).
3. **New providers** (all keys server-side only):

   | Provider | Env vars | Endpoint | Notes |
   | :--- | :--- | :--- | :--- |
   | OpenAI / compatible | `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL` (default `https://api.openai.com/v1`), `OPENAI_TIMEOUT_MS` | `POST {base}/chat/completions` | `OPENAI_BASE_URL` makes any OpenAI-compatible gateway usable. Uses `response_format: {type:'json_object'}`. If the configured model rejects `max_tokens` (newer reasoning models expect `max_completion_tokens`), handle it with a one-shot downgrade, the same pattern as Gemini's structured-output fallback. |
   | DeepSeek | `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL`, `DEEPSEEK_BASE_URL` (default `https://api.deepseek.com`), `DEEPSEEK_TIMEOUT_MS` | `POST {base}/chat/completions` | OpenAI-compatible with `json_object` support. Read only `message.content`. Any `reasoning_content` field must be **ignored**, never concatenated into the output. |

   Default model names live in `config.ts` and must be overridable by env. Do not hard-code model IDs anywhere else.
4. **Provider order:** `AI_PROVIDER_ORDER` (comma-separated, default `gemini,groq,openai,deepseek`). Unknown IDs are a startup warning in development and a **fatal** error in production. Unconfigured providers are skipped silently.
5. **Generalize the reliability machinery** in `suggest.ts` so it applies per slot to *every* provider: circuit breaker (429 → retry-after or 60 s, 401/403 → 1 h, timeout/5xx → 60 s), in-flight dedupe, and `recordFailure`. Extend `classify()` so it recognizes OpenAI and DeepSeek auth and quota messages (`insufficient_quota` maps to `rate_limited`, as does DeepSeek's HTTP `402` insufficient-balance response).
6. **Wire hygiene (SEC-5):** the `provider` field in `/api/suggest` responses is the provider `id` only (`gemini`, never `gemini[2]`). Slot detail stays in logs and `/api/health`.
7. **Health and config:** `GET /api/health` reports `models` and `providers` generically from the registry. `validateConfig()` accepts *any* configured provider as satisfying "at least one key".
8. **Docs:** update `.env.example`, `docs/05-api/api-spec.md`, and `openapi.yaml` (health schema).

**Constraints:**

- The client (`src/**`) is **not** touched. `AiAssistantWidget.formatProvider` already falls through to the raw ID and renders it with CSS `uppercase`, so `openai` and `deepseek` display correctly as-is. A polished label map is M1's file and a follow-up.
- The CSP is **not** touched. Providers are reached server-side only.
- No SDK dependencies (`openai`, etc.). Use the existing `fetchWithDeadline`.

**Acceptance criteria:**

| ID | Criterion | Verified by |
| :--- | :--- | :--- |
| M2-AC1 | Each adapter is unit-tested with a stubbed `fetch` (`vi.stubGlobal`) for: a successful JSON body; request shape (URL, `Authorization: Bearer`, model, `response_format`, token cap); HTTP 401/429/500 mapped to `ProviderError` with the status; timeout mapped to `timed out`; `finish_reason: 'length'` mapped to `truncated`; empty content mapped to `empty response`; DeepSeek `reasoning_content` ignored. | `tests/unit/providers.test.ts` |
| M2-AC2 | Chain semantics: order follows `AI_PROVIDER_ORDER`; a rate-limited slot is skipped without a network call; every provider failing yields `UpstreamError` (502); none configured yields `HttpError(503)`; the JSON repair retry still runs exactly once. | `tests/unit/suggest.test.ts` |
| M2-AC3 | Config parsing is tested with `vi.stubEnv` + `vi.resetModules()` + dynamic `import()`, because `config.ts` resolves at import time. Covers defaults, base-URL override, and invalid timeouts falling back. | `tests/unit/config.test.ts` |
| M2-AC4 | **Secret hygiene:** no test snapshot, log line, `ProviderError.message`, `/api/health` field, or client response contains an API key. A test injects a sentinel key such as `sk-TEST-SENTINEL` and asserts it never appears in any thrown message or health output. | `tests/unit/providers.test.ts`, `suggest.test.ts` |
| M2-AC5 | The existing Gemini and Groq behaviour is unchanged: `prompts.test.ts`, `normalize.test.ts`, `json.test.ts`, and `cache.test.ts` pass **unmodified**. | `npm run test` |
| M2-AC6 | `/api/suggest` never returns a slot index in `provider`. | `tests/unit/suggest.test.ts` or `routes.test.ts` |
| M2-AC7 | No provider key or URL is reachable from the client bundle. | `npm run build && ! grep -rE "OPENAI_API_KEY\|DEEPSEEK_API_KEY\|api\.deepseek\.com\|api\.openai\.com" dist/` |

---

### 3.4 Milestone 3 — Developer Utility Drawer & UX Polish

**Goal:** Add an offline-first side drawer with three pure, local utilities: **Code Snippet Formatter**, **Prompt Token Estimator**, and **JSON Validator**. It must make zero network calls and introduce zero XSS surface.

**Scope:**

1. **Pure logic** in `src/utils/devtools/`, with no React and no DOM, so it is unit-testable in Node:
   - `formatSnippet.ts`: normalizes line endings to `\n`, converts tabs to N spaces, strips trailing whitespace, removes common indentation (dedent), trims leading and trailing blank lines, and optionally wraps the result in a Markdown fence with a language tag. The fence length must exceed any backtick run already in the content. Pretty-printing a JSON input reuses `validateJson`. **No** bundled language formatter (Prettier and similar libraries are rejected on bundle size and dependency grounds).
   - `estimateTokens.ts`: a deterministic heuristic, **clearly labelled as an estimate** in the UI. CJK ideographs, kana, and Hangul count ≈ 1 token per character. Other text counts ≈ `ceil(chars / 4)`, blended with a word-based lower bound. Returns `{ tokens, characters, words, lines }`. No tokenizer vocabulary downloads.
   - `validateJson.ts`: returns `{ ok: true, value, pretty } | { ok: false, message, line, column }`. Line and column are **computed from the input**, not scraped from engine-specific `SyntaxError` text, because V8, SpiderMonkey, and JSC messages differ. Enforce an input size cap (for example 1 MB) to avoid freezing the UI.
2. **UI** in `src/features/devtools/`: `DevUtilityDrawer.tsx` with three tabs, lazy-loaded via `React.lazy` like `AiAssistantWidget`, and keyboard-accessible (focus trap, `Esc` closes, ARIA tablist). Strings come from a `devtools` i18n namespace in both `en` and `zh-CN`.
3. **Seam edits** (M3's only permitted touches outside its own directories), applied **after rebasing onto M1**:

   | File | Permitted edit |
   | :--- | :--- |
   | `src/App.tsx` | One `lazy()` import, one `useState` for drawer visibility, one `<Suspense><DevUtilityDrawer/></Suspense>` mount **inside the unlocked tree** (never in the `isLocked` branch). |
   | `src/components/AppHeader.tsx` | One toolbar button plus its prop. |
   | `src/hooks/useKeyboardShortcuts.ts`, `src/components/ShortcutsModal.tsx` | One shortcut binding and its help entry. |
   | `src/i18n/messages/index.ts` | One import line and one registry entry for the `devtools` namespace. Dictionary files live in `src/features/devtools/messages/{en,zh-CN}.ts`. |

**Zero-XSS / CSP boundary (non-negotiable):**

| Rule | Requirement |
| :--- | :--- |
| X1 | Render all user input and output as **React text nodes** or `<textarea value>` only. **Forbidden:** `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`. |
| X2 | **Forbidden:** `eval`, `new Function`, string `setTimeout`/`setInterval`, dynamic `import()` of user data, and `JSON.parse` revivers that execute anything. |
| X3 | No syntax highlighting built by concatenating HTML strings. If highlighting is added, it must emit React elements from a token array. |
| X4 | **No network:** no `fetch`, `XMLHttpRequest`, `WebSocket`, or `navigator.sendBeacon` in `src/features/devtools/**` or `src/utils/devtools/**`. The production CSP (`server/middleware/security.ts`) is unchanged. |
| X5 | No new `<script>`, `<style>` element, or inline event-handler attribute. Use Tailwind classes only. |
| X6 | Copy-to-clipboard goes through `navigator.clipboard.writeText` only, with a visible failure state when the API is unavailable. |
| X7 | **Lock boundary:** drawer content may contain pasted secrets, so it is **never persisted** (no `localStorage`) and is destroyed on lock, because the drawer mounts only inside the unlocked tree. |

**Acceptance criteria:**

| ID | Criterion | Verified by |
| :--- | :--- | :--- |
| M3-AC1 | `formatSnippet`: CRLF, tabs, mixed indentation, trailing whitespace, content containing a backtick fence (the wrapping fence grows), and empty input. | `tests/unit/devtools-format.test.ts` |
| M3-AC2 | `estimateTokens`: empty input = 0; pure English, pure Chinese, and mixed inputs fall within documented bounds; output is deterministic; 1 MB input completes in < 50 ms. | `tests/unit/devtools-tokens.test.ts` |
| M3-AC3 | `validateJson`: valid input pretty-prints; invalid input reports a correct 1-based line and column for errors on the first line, mid-document, and at EOF (unterminated); the size cap is enforced; a `__proto__` key does not pollute prototypes. | `tests/unit/devtools-json.test.ts` |
| M3-AC4 | The drawer renders `<img src=x onerror=alert(1)>` and `</textarea><script>` as **inert text**: the DOM contains no `img` or `script` element. | `tests/unit/devtools-drawer.test.tsx` (jsdom) |
| M3-AC5 | The drawer is unmounted, and its state gone, after `vault.lock()`. | `tests/unit/devtools-drawer.test.tsx` or the `tests/e2e/lock.spec.ts` extension (an M1-owned file, so coordinate) |
| M3-AC6 | Static scan is clean: `grep -rnE "dangerouslySetInnerHTML\|innerHTML\|eval\(\|new Function\|fetch\(\|XMLHttpRequest\|sendBeacon\|localStorage" src/features/devtools src/utils/devtools` returns empty. | CI / reviewer |
| M3-AC7 | The drawer chunk is code-split, so the initial `index-*.js` grows by ≤ 2 kB gzip. | `npm run build` output compared with baseline (`index` ≈ 20.4 kB gzip) |
| M3-AC8 | Both locales fully cover the `devtools` namespace (compile-time parity via M1's `Messages` type). | `npm run typecheck` |

---

## 4. Milestone Gatekeeper Checklist (Definition of Done)

### 4.1 Mandatory Verification Commands

Every milestone PR must paste the output tail of each command into the PR description, run from a clean install (`npm ci`) on the milestone branch rebased onto current `main`:

```bash
npm ci
npm run typecheck                       # all 4 TS projects, zero errors
npm run test                            # full Vitest suite, 0 failed, 0 skipped
LC_ALL=zh_CN.UTF-8 npm run test         # locale-hermeticity gate (mandatory from M1 onward)
LC_ALL=de_DE.UTF-8 npm run test         # third-locale control
npm run build                           # production bundle builds
git diff --name-only origin/main...HEAD # must match the milestone's ownership cells in §3.1
```

Strongly recommended: `npm run test:e2e` for M1 and M3, since both change UI text and layout.

### 4.2 Definition of Done (all must be ✅)

- [ ] All §4.1 commands pass. The test count is **≥ 81 + the new tests**, and the PR states both numbers.
- [ ] Every acceptance criterion for the milestone (M1-ACx / M2-ACx / M3-ACx) is ticked in the PR with a pointer to the proving test or command.
- [ ] `git diff --name-only` contains **only** files the milestone owns (**O**) or has declared seams for (**S**) in §3.1.
- [ ] No new entry in `dependencies` or `devDependencies`, and no lockfile churn, unless gatekeeper approval is linked.
- [ ] New pure logic has unit tests in the Node environment. Components that need a DOM opt in with `// @vitest-environment jsdom`.
- [ ] Tests are hermetic: no reliance on host locale, timezone, wall clock (inject `now`), network, or real API keys. They use `vi.stubGlobal` / `vi.stubEnv`, which `vitest.config.ts` auto-restores.
- [ ] `CHANGELOG.md` has one entry under *Unreleased* and the relevant `docs/` are updated.
- [ ] Commit messages follow Conventional Commits (`feat(i18n): …`, `feat(ai): …`, `feat(devtools): …`).

### 4.3 Hard Rejection Criteria (any one blocks merge)

| # | Rejection Trigger | Detection |
| :--- | :--- | :--- |
| HR-1 | **Any regression in the 81 baseline tests**: a failure, deletion, `.skip`, `.todo`, weakened assertion, or modification of a baseline test file the milestone does not own. The crypto (`crypto.test.ts`), storage (`storage.test.ts`), lock zeroing (`useVault.test.tsx`), and merge suites are **immutable** for M1–M3. The only exception: M1 may rewrite `vault.test.ts`, provided it still asserts `'2 minutes ago'`, `'tomorrow'`, and `'Never'` for `en`. | Test count diff; `git diff origin/main -- tests/unit/` |
| HR-2 | **Any change to the encryption pipeline**: `src/utils/crypto.ts`, `src/hooks/useVault.ts`, envelope shape, `PBKDF2_ITERATIONS`, or vault schema version. These need a dedicated, separately reviewed security PR. | Path diff |
| HR-3 | **Secret leakage**: an API key or credential in source, tests, fixtures, logs, error messages, `/api/health`, client responses, or the `dist/` bundle; any `VITE_`-prefixed AI key; a committed `.env`; a key in a URL query string. | Review; `grep -rE "sk-[A-Za-z0-9]{16,}\|AIza[0-9A-Za-z_-]{20,}\|gsk_[A-Za-z0-9]{20,}" . --exclude-dir=node_modules`; bundle grep (M2-AC7) |
| HR-4 | **Undocumented cross-boundary edit**: a touched file outside the milestone's ownership cells that is not listed under "Cross-boundary edits" with justification. | `git diff --name-only` checked against §3.1 |
| HR-5 | **CSP or XSS regression**: any change to `server/middleware/security.ts` directives, any new `dangerouslySetInnerHTML` or `innerHTML` sink, any `eval` / `new Function`, or any new browser-side network destination. | Static grep (M3-AC6, extended to `src/`) |
| HR-6 | **Locale coupling reintroduced**: any `Intl.*(undefined, …)`, argument-less `toLocale*String()`, or `navigator.language` read inside `src/utils/**`; or any suite failing under `LC_ALL=zh_CN.UTF-8`. | M1-AC6 grep; §4.1 locale runs |
| HR-7 | **Vault or sync contract drift**: changes to `VaultData`, `SCHEMA_VERSION`, `LOCAL_STORAGE_KEY`, or the Supabase payload shape. | Path diff on `src/types.ts`, `src/constants.ts`, `src/hooks/useCloudSync.ts` |
| HR-8 | **Typecheck or build failure**, or new `// @ts-ignore` / `// @ts-expect-error` / `any` without a justifying comment. | §4.1 commands; grep |

### 4.4 Merge Protocol

1. M2 may merge whenever it is green, because it is independent of M1 and M3.
2. M1 merges before M3.
3. M3 rebases onto post-M1 `main`, applies only its §3.4 seam edits, re-runs §4.1, and merges.
4. After each merge, the gatekeeper re-runs §4.1 on `main` and updates the baseline test count in this document.
