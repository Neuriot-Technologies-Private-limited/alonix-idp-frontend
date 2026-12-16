import type { AiProvider } from '../services/adminService';

export type InferenceMode = 'LOCAL_ONLY' | 'CLOUD_ALLOWED';

export type OrgAiPolicyState = {
  inferenceMode: InferenceMode;
  cloudLlmEnabled: boolean;
  hipaaRegulated: boolean;
  provider: AiProvider;
};

/** Local-only and Allow-cloud are inverses for this product. */
export function applyLocalOnly(on: boolean, prev: OrgAiPolicyState): OrgAiPolicyState {
  if (prev.hipaaRegulated) return prev;
  if (on) {
    return {
      ...prev,
      inferenceMode: 'LOCAL_ONLY',
      cloudLlmEnabled: false,
      provider: 'OPEN_SOURCE',
    };
  }
  return {
    ...prev,
    inferenceMode: 'CLOUD_ALLOWED',
    cloudLlmEnabled: true,
  };
}

export function applyCloudLlmEnabled(on: boolean, prev: OrgAiPolicyState): OrgAiPolicyState {
  if (prev.hipaaRegulated) return prev;
  if (!on) {
    return {
      ...prev,
      inferenceMode: 'LOCAL_ONLY',
      cloudLlmEnabled: false,
      provider: 'OPEN_SOURCE',
    };
  }
  return {
    ...prev,
    inferenceMode: 'CLOUD_ALLOWED',
    cloudLlmEnabled: true,
  };
}

export function applyHipaaRegulated(on: boolean, prev: OrgAiPolicyState): OrgAiPolicyState {
  if (on) {
    return {
      ...prev,
      hipaaRegulated: true,
      inferenceMode: 'LOCAL_ONLY',
      cloudLlmEnabled: false,
      provider: 'OPEN_SOURCE',
    };
  }
  return {
    ...prev,
    hipaaRegulated: false,
  };
}

export function isCloudProviderBlocked(state: Pick<
  OrgAiPolicyState,
  'hipaaRegulated' | 'inferenceMode' | 'cloudLlmEnabled'
>): boolean {
  return (
    state.hipaaRegulated ||
    state.inferenceMode === 'LOCAL_ONLY' ||
    !state.cloudLlmEnabled
  );
}

/** Repair legacy/inconsistent rows so Local-only and Allow-cloud stay inverses. */
export function normalizeOrgAiPolicyState(state: OrgAiPolicyState): OrgAiPolicyState {
  if (state.hipaaRegulated) {
    return applyHipaaRegulated(true, state);
  }
  if (state.inferenceMode === 'LOCAL_ONLY' || !state.cloudLlmEnabled) {
    return applyLocalOnly(true, state);
  }
  return {
    ...state,
    inferenceMode: 'CLOUD_ALLOWED',
    cloudLlmEnabled: true,
  };
}
