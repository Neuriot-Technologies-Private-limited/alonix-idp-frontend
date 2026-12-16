import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, KeyRound, Shield, Sparkles } from 'lucide-react';
import {
  adminService,
  type AiProvider,
  type OrgAiSettings,
  type UpdateOrgAiSettingsInput,
} from '../../services/adminService';
import { useOrgAiSettings } from '../../hooks/queries/admin';
import { useAuthStore } from '../../stores/authStore';
import {
  applyCloudLlmEnabled,
  applyHipaaRegulated,
  applyLocalOnly,
  isCloudProviderBlocked,
  normalizeOrgAiPolicyState,
  type OrgAiPolicyState,
} from '../../utils/orgAiPolicyState';

function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      aria-disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={[
        'relative inline-flex h-5 w-10 shrink-0 items-center rounded-full border transition-all duration-200',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-low',
        disabled ? 'cursor-not-allowed opacity-50' : '',
        checked
          ? 'bg-primary/80 border-primary/70 shadow-[0_0_0_1px_rgba(59,130,246,0.28)]'
          : 'bg-surface-highest/30 border-border/40 hover:bg-surface-highest/45',
      ].join(' ')}
    >
      <span
        className={[
          'pointer-events-none inline-block h-4 w-4 rounded-full border shadow-sm',
          checked ? 'border-primary-foreground/30 bg-primary-foreground' : 'border-white/30 bg-zinc-50',
          'transform transition-transform duration-200 will-change-transform',
          checked ? 'translate-x-5' : 'translate-x-0.5',
        ].join(' ')}
      />
    </button>
  );
}

function keyStatus(settings: OrgAiSettings | undefined, provider: AiProvider) {
  if (!settings) return false;
  if (provider === 'OPENAI') return settings.hasOpenaiKey;
  if (provider === 'ANTHROPIC') return settings.hasAnthropicKey;
  if (provider === 'GEMINI') return settings.hasGeminiKey;
  return settings.hasOpenSourceKey;
}

function formatUpdatedAt(value: string | null | undefined) {
  if (!value) return 'Not updated yet';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return 'Not updated yet';
  return dt.toLocaleString();
}

const PROVIDER_HINTS: Record<AiProvider, { modelPlaceholder: string; help: string }> = {
  OPENAI: {
    modelPlaceholder: 'e.g. gpt-4o-mini',
    help: 'Balanced quality and speed for general enterprise workloads.',
  },
  ANTHROPIC: {
    modelPlaceholder: 'e.g. claude-3-5-sonnet',
    help: 'Strong long-form reasoning and policy-heavy assistant behavior.',
  },
  GEMINI: {
    modelPlaceholder: 'e.g. gemini-1.5-pro',
    help: 'Great multimodal tasks and broad context windows.',
  },
  OPEN_SOURCE: {
    modelPlaceholder: 'e.g. llama3, mistral, custom-model',
    help: 'Optional: specify the model name your open-source endpoint uses.',
  },
};

export const OrgAiSettingsPanel: React.FC = () => {
  const queryClient = useQueryClient();
  const orgId = useAuthStore((s) => s.context?.orgId ?? s.user?.orgId);
  const { data: settings, isLoading, isError, error, refetch } = useOrgAiSettings();
  const [provider, setProvider] = useState<AiProvider>('OPEN_SOURCE');
  const [providerModels, setProviderModels] = useState<Record<AiProvider, string>>({
    OPENAI: '',
    ANTHROPIC: '',
    GEMINI: '',
    OPEN_SOURCE: '',
  });
  const [apiKey, setApiKey] = useState('');
  const [inferenceMode, setInferenceMode] = useState<'LOCAL_ONLY' | 'CLOUD_ALLOWED'>('CLOUD_ALLOWED');
  const [cloudLlmEnabled, setCloudLlmEnabled] = useState(true);
  const [hipaaRegulated, setHipaaRegulated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string>('');
  const effectiveModel = providerModels[provider]?.trim() || 'Not set';
  const effectiveKeyConfigured = keyStatus(settings, provider);

  useEffect(() => {
    if (!settings || saving) return;
    const normalized = normalizeOrgAiPolicyState({
      inferenceMode: settings.inferenceMode === 'LOCAL_ONLY' ? 'LOCAL_ONLY' : 'CLOUD_ALLOWED',
      cloudLlmEnabled: settings.cloudLlmEnabled !== false,
      hipaaRegulated: Boolean(settings.hipaaRegulated),
      provider: settings.provider,
    });
    const fallbackModel = settings.model || '';
    setProviderModels({
      OPENAI:
        settings.providerModels?.OPENAI ??
        (settings.provider === 'OPENAI' ? fallbackModel : ''),
      ANTHROPIC:
        settings.providerModels?.ANTHROPIC ??
        (settings.provider === 'ANTHROPIC' ? fallbackModel : ''),
      GEMINI:
        settings.providerModels?.GEMINI ??
        (settings.provider === 'GEMINI' ? fallbackModel : ''),
      OPEN_SOURCE:
        settings.providerModels?.OPEN_SOURCE ??
        (settings.provider === 'OPEN_SOURCE' ? fallbackModel : ''),
    });
    setApiKey('');
    setInferenceMode(normalized.inferenceMode);
    setCloudLlmEnabled(normalized.cloudLlmEnabled);
    setHipaaRegulated(normalized.hipaaRegulated);
    setProvider(normalized.provider);
  }, [settings, saving]);

  useEffect(() => {
    setApiKey('');
  }, [provider]);

  const policyState = (): OrgAiPolicyState => ({
    inferenceMode,
    cloudLlmEnabled,
    hipaaRegulated,
    provider,
  });

  const applyPolicy = (next: OrgAiPolicyState) => {
    setInferenceMode(next.inferenceMode);
    setCloudLlmEnabled(next.cloudLlmEnabled);
    setHipaaRegulated(next.hipaaRegulated);
    setProvider(next.provider);
  };

  const cloudProvidersBlocked = isCloudProviderBlocked({
    hipaaRegulated,
    inferenceMode,
    cloudLlmEnabled,
  });

  const cacheSavedSettings = (saved: OrgAiSettings) => {
    if (!orgId) return;
    queryClient.setQueryData(['org-ai-settings', orgId], saved);
  };

  const persistOrgAiSettings = async (
    next: UpdateOrgAiSettingsInput & { includeApiKey?: boolean }
  ) => {
    const payload: UpdateOrgAiSettingsInput = {
      provider: next.provider,
      inferenceMode: next.inferenceMode,
      cloudLlmEnabled: next.cloudLlmEnabled,
      hipaaRegulated: next.hipaaRegulated,
    };

    if (next.model !== undefined) {
      payload.model = next.model;
    }

    if (next.includeApiKey && next.provider && next.provider !== 'OPEN_SOURCE' && apiKey.trim()) {
      if (next.provider === 'OPENAI') payload.openaiApiKey = apiKey.trim();
      if (next.provider === 'ANTHROPIC') payload.anthropicApiKey = apiKey.trim();
      if (next.provider === 'GEMINI') payload.geminiApiKey = apiKey.trim();
    }

    const saved = await adminService.updateOrgAiSettings(payload);
    cacheSavedSettings(saved);
    return saved;
  };

  /** Policy toggles persist immediately — refresh must not revert them. */
  const applyAndPersistPolicy = async (next: OrgAiPolicyState) => {
    const previous = policyState();
    applyPolicy(next);
    setSaving(true);
    setStatus('');
    try {
      // Do not send model on policy-only saves — empty/stale local model must not wipe DB.
      await persistOrgAiSettings({
        provider: next.provider,
        inferenceMode: next.inferenceMode,
        cloudLlmEnabled: next.cloudLlmEnabled,
        hipaaRegulated: next.hipaaRegulated,
      });
      setStatus('Policy saved.');
    } catch (err) {
      applyPolicy(previous);
      const e2 = err as { response?: { data?: { message?: string } } };
      setStatus(e2.response?.data?.message || 'Failed to save organization AI settings.');
    } finally {
      setSaving(false);
    }
  };

  const selectAndPersistProvider = async (next: AiProvider) => {
    if (cloudProvidersBlocked && next !== 'OPEN_SOURCE') return;
    if (next === provider) return;
    const previous = policyState();
    setProvider(next);
    setSaving(true);
    setStatus('');
    try {
      await persistOrgAiSettings({
        provider: next,
        inferenceMode,
        cloudLlmEnabled,
        hipaaRegulated,
      });
      setStatus(`Provider set to ${next}.`);
    } catch (err) {
      setProvider(previous.provider);
      const e2 = err as { response?: { data?: { message?: string } } };
      setStatus(e2.response?.data?.message || 'Failed to save organization AI settings.');
    } finally {
      setSaving(false);
    }
  };

  const saveCurrentProvider = async () => {
    setSaving(true);
    setStatus('');
    try {
      await persistOrgAiSettings({
        provider,
        inferenceMode,
        cloudLlmEnabled,
        hipaaRegulated,
        model: providerModels[provider] || '',
        includeApiKey: true,
      });
      setStatus(`Saved to ${provider}. This model/key is used whenever this provider is active.`);
      setApiKey('');
    } catch (err) {
      const e2 = err as { response?: { data?: { message?: string } } };
      setStatus(e2.response?.data?.message || 'Failed to save organization AI settings.');
    } finally {
      setSaving(false);
    }
  };

  const loadErrorMessage =
    (error as { response?: { data?: { message?: string } }; message?: string } | null)?.response?.data
      ?.message ||
    (error as { message?: string } | null)?.message ||
    'Failed to load organization AI settings.';

  return (
    <section className="relative min-w-0 w-full overflow-hidden rounded-3xl border border-border/20 bg-surface-lowest p-6 shadow-xl dark:bg-surface-highest/5 sm:p-8">
      <div className="absolute top-0 left-0 h-1 w-full bg-gradient-to-r from-info via-violet to-primary" />
      <div className="mb-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[11px] font-black uppercase tracking-[0.2em] text-muted-foreground/50">
            Organization AI Settings
          </h2>
          <span className="inline-flex items-center gap-1 rounded-full border border-border/20 bg-primary/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-primary">
            <Shield className="h-3 w-3" />
            Encrypted at rest
          </span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Configure one organization-level provider policy. Chat requests use this selection and key for all
          members.
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground/80">
          Switching provider applies its saved model and key to all AI actions: ingest, extract, classify, and
          chat.
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground/80">
          Last updated: {formatUpdatedAt(settings?.updatedAt)}
        </p>
        {hipaaRegulated && (
          <p className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-900 dark:text-rose-100">
            HIPAA regulated profile: cloud LLMs are disabled until BAAs are in place. Only local/open-source
            inference is allowed. Enable only when processing PHI and BAAs are not yet signed.
          </p>
        )}
        {(inferenceMode === 'LOCAL_ONLY' || !cloudLlmEnabled) && (
          <p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">
            Regulated mode: document content is processed only on your configured local/open-source endpoint.
            Third-party cloud LLMs (OpenAI, Anthropic, Gemini) are blocked for this organization.
          </p>
        )}
        {cloudLlmEnabled && inferenceMode === 'CLOUD_ALLOWED' && provider !== 'OPEN_SOURCE' && (
          <p className="mt-3 rounded-lg border border-border/30 bg-surface-highest/10 px-3 py-2 text-xs text-muted-foreground">
            Cloud LLM enabled: prompts and document excerpts may be sent to the selected provider under their
            DPA. Review your provider&apos;s data processing agreement before enabling.
          </p>
        )}
        <p className="mt-1 break-words text-[11px] text-muted-foreground/85">
          Effective runtime config: <span className="font-semibold text-foreground">{provider}</span> · model{' '}
          <span className="font-semibold text-foreground">{effectiveModel}</span>
          {' · '}
          key{' '}
          <span
            className={[
              'inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider',
              effectiveKeyConfigured
                ? 'border-primary/30 bg-primary/10 text-primary'
                : 'border-border/30 bg-surface-highest/10 text-muted-foreground',
            ].join(' ')}
          >
            {effectiveKeyConfigured ? 'saved' : 'missing'}
          </span>
        </p>
      </div>

      {isError ? (
        <div className="mb-5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <p>{loadErrorMessage}</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-2 text-xs font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="min-w-0 rounded-xl border border-border/20 bg-surface-low p-4 dark:bg-surface-highest/10">
          <p className="text-sm font-bold text-foreground">HIPAA regulated (PHI)</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Forces local-only inference until provider BAAs are executed.
          </p>
          <div className="mt-3">
            <ToggleSwitch
              checked={hipaaRegulated}
              disabled={saving || isLoading}
              onChange={(on) => {
                void applyAndPersistPolicy(applyHipaaRegulated(on, policyState()));
              }}
            />
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-border/20 bg-surface-low p-4 dark:bg-surface-highest/10">
          <p className="text-sm font-bold text-foreground">Local-only inference</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Block all third-party cloud LLMs for this organization.
          </p>
          <div className="mt-3">
            <ToggleSwitch
              checked={inferenceMode === 'LOCAL_ONLY'}
              disabled={hipaaRegulated || saving || isLoading}
              onChange={(on) => {
                void applyAndPersistPolicy(applyLocalOnly(on, policyState()));
              }}
            />
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-border/20 bg-surface-low p-4 dark:bg-surface-highest/10 sm:col-span-2 lg:col-span-1">
          <p className="text-sm font-bold text-foreground">Allow cloud LLM</p>
          <p className="mt-1 text-xs text-muted-foreground">
            When off, only open-source/local endpoints may be used.
          </p>
          <div className="mt-3">
            <ToggleSwitch
              checked={cloudLlmEnabled}
              disabled={hipaaRegulated || saving || isLoading}
              onChange={(on) => {
                void applyAndPersistPolicy(applyCloudLlmEnabled(on, policyState()));
              }}
            />
          </div>
        </div>
      </div>
      {status ? (
        <p className="mb-4 text-sm text-muted-foreground" role="status">
          {status}
        </p>
      ) : null}

      <div className="mb-5 space-y-3">
        <div
          className={[
            'min-w-0 rounded-xl border bg-surface-low p-4 transition-all dark:bg-surface-highest/10',
            provider === 'OPEN_SOURCE' ? 'border-primary/45 bg-primary/[0.06]' : 'border-border/20',
          ].join(' ')}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">Open Source</p>
              <p className="mt-0.5 text-xs text-muted-foreground/70">
                Default mode. Optionally specify a model name.
              </p>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span>No API key required</span>
              </div>
            </div>
            <ToggleSwitch
              checked={provider === 'OPEN_SOURCE'}
              disabled={saving || isLoading}
              onChange={(next) => {
                if (next) void selectAndPersistProvider('OPEN_SOURCE');
                else if (!cloudProvidersBlocked) void selectAndPersistProvider('OPENAI');
              }}
            />
          </div>
          {provider === 'OPEN_SOURCE' && !isLoading ? (
            <div className="mt-3 space-y-3">
              <label className="flex flex-col gap-1.5 rounded-xl border border-border/20 bg-surface-high/10 px-4 py-3 dark:bg-surface-high/5">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
                  Model (optional)
                </span>
                <input
                  value={providerModels.OPEN_SOURCE}
                  onChange={(e) =>
                    setProviderModels((prev) => ({ ...prev, OPEN_SOURCE: e.target.value }))
                  }
                  placeholder={PROVIDER_HINTS.OPEN_SOURCE.modelPlaceholder}
                  className="min-w-0 rounded-xl border border-border/20 bg-surface-high/10 px-3 py-2 text-sm"
                />
                <span className="text-[11px] text-muted-foreground">{PROVIDER_HINTS.OPEN_SOURCE.help}</span>
              </label>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveCurrentProvider()}
                className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
              >
                {saving ? 'Saving…' : 'Save AI Settings'}
              </button>
            </div>
          ) : null}
        </div>

        {(['OPENAI', 'ANTHROPIC', 'GEMINI'] as const).map((p) => {
          const active = provider === p;
          const configured = keyStatus(settings, p);
          const modelForProvider = providerModels[p] || '';
          const title =
            p === 'OPENAI' ? 'OpenAI API Key' : p === 'ANTHROPIC' ? 'Anthropic API Key' : 'Gemini API Key';
          const help =
            p === 'OPENAI'
              ? 'You can put in your OpenAI key to use OpenAI models at cost.'
              : p === 'ANTHROPIC'
                ? 'You can put in your Anthropic key to use Claude at cost.'
                : 'You can put in your Google key to use Gemini at cost.';

          return (
            <div
              key={p}
              className={[
                'min-w-0 rounded-xl border bg-surface-low p-4 transition-all dark:bg-surface-highest/10',
                active ? 'border-primary/45 bg-primary/[0.06]' : 'border-border/20',
              ].join(' ')}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground">{title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground/70">{help}</p>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                    {configured ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span>Key saved</span>
                      </>
                    ) : (
                      <>
                        <KeyRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                        <span>No key</span>
                      </>
                    )}
                  </div>
                </div>
                <ToggleSwitch
                  checked={active}
                  disabled={cloudProvidersBlocked || saving || isLoading}
                  onChange={(next) => {
                    if (next) void selectAndPersistProvider(p);
                    else void selectAndPersistProvider('OPEN_SOURCE');
                  }}
                />
              </div>

              {active && !isLoading ? (
                <div className="mt-3 space-y-3">
                  <label className="flex flex-col gap-1.5 rounded-xl border border-border/20 bg-surface-high/10 px-4 py-3 dark:bg-surface-high/5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
                      Model
                    </span>
                    <input
                      value={modelForProvider}
                      onChange={(e) =>
                        setProviderModels((prev) => ({
                          ...prev,
                          [p]: e.target.value,
                        }))
                      }
                      placeholder={PROVIDER_HINTS[p].modelPlaceholder}
                      className="min-w-0 rounded-xl border border-border/20 bg-surface-high/10 px-3 py-2 text-sm"
                    />
                    <span className="text-[11px] text-muted-foreground">{PROVIDER_HINTS[p].help}</span>
                  </label>

                  <label className="flex flex-col gap-1.5 rounded-xl border border-border/20 bg-surface-high/10 px-4 py-3 dark:bg-surface-high/5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
                      {title}
                    </span>
                    <input
                      type="password"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder={configured ? 'Saved key exists (enter to rotate)' : 'Enter API key'}
                      className="min-w-0 rounded-xl border border-border/20 bg-surface-high/10 px-3 py-2 text-sm"
                    />
                    <span className="text-[11px] text-muted-foreground">
                      {configured
                        ? 'A key is already stored for this provider.'
                        : 'No key stored yet for this provider.'}
                    </span>
                  </label>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveCurrentProvider()}
                    className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                  >
                    {saving ? 'Saving…' : 'Save AI Settings'}
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {isLoading ? <div className="mb-4 text-sm text-muted-foreground">Loading AI settings…</div> : null}

      <div className="rounded-xl border border-border/20 bg-surface-lowest px-3 py-3 dark:bg-surface-highest/10">
        <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground/75">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          Governance Notes
        </p>
        <ul className="mt-2 space-y-1 text-[11px] text-muted-foreground">
          <li>Policy and provider toggles save immediately.</li>
          <li>API keys are write-only in UI (not returned back after save).</li>
          <li>Leaving API key blank keeps existing key unchanged.</li>
          <li>Use Save AI Settings to persist model name and API key changes.</li>
        </ul>
      </div>
    </section>
  );
};

export default OrgAiSettingsPanel;
