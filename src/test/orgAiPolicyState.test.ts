import { describe, it, expect } from 'vitest';
import {
  applyLocalOnly,
  applyCloudLlmEnabled,
  applyHipaaRegulated,
  isCloudProviderBlocked,
  normalizeOrgAiPolicyState,
  type OrgAiPolicyState,
} from '../utils/orgAiPolicyState';

const cloudOpen: OrgAiPolicyState = {
  inferenceMode: 'CLOUD_ALLOWED',
  cloudLlmEnabled: true,
  hipaaRegulated: false,
  provider: 'OPENAI',
};

describe('orgAiPolicyState', () => {
  describe('applyLocalOnly', () => {
    it('turns Local-only ON: forces cloud off and OPEN_SOURCE', () => {
      expect(applyLocalOnly(true, cloudOpen)).toEqual({
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: false,
        provider: 'OPEN_SOURCE',
      });
    });

    it('turns Local-only OFF: enables cloud and keeps provider', () => {
      const prev: OrgAiPolicyState = {
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: false,
        provider: 'OPEN_SOURCE',
      };
      expect(applyLocalOnly(false, prev)).toEqual({
        inferenceMode: 'CLOUD_ALLOWED',
        cloudLlmEnabled: true,
        hipaaRegulated: false,
        provider: 'OPEN_SOURCE',
      });
    });

    it('is a no-op when HIPAA is already on', () => {
      const prev: OrgAiPolicyState = {
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: true,
        provider: 'OPEN_SOURCE',
      };
      expect(applyLocalOnly(false, prev)).toEqual(prev);
      expect(applyLocalOnly(true, prev)).toEqual(prev);
    });
  });

  describe('applyCloudLlmEnabled', () => {
    it('turns Allow cloud OFF: forces LOCAL_ONLY and OPEN_SOURCE', () => {
      expect(applyCloudLlmEnabled(false, cloudOpen)).toEqual({
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: false,
        provider: 'OPEN_SOURCE',
      });
    });

    it('turns Allow cloud ON: enables CLOUD_ALLOWED', () => {
      const prev: OrgAiPolicyState = {
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: false,
        provider: 'OPEN_SOURCE',
      };
      expect(applyCloudLlmEnabled(true, prev)).toEqual({
        inferenceMode: 'CLOUD_ALLOWED',
        cloudLlmEnabled: true,
        hipaaRegulated: false,
        provider: 'OPEN_SOURCE',
      });
    });

    it('is a no-op when HIPAA is already on', () => {
      const prev: OrgAiPolicyState = {
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: true,
        provider: 'OPEN_SOURCE',
      };
      expect(applyCloudLlmEnabled(true, prev)).toEqual(prev);
      expect(applyCloudLlmEnabled(false, prev)).toEqual(prev);
    });
  });

  describe('applyHipaaRegulated', () => {
    it('turns HIPAA ON: forces LOCAL_ONLY, cloud off, OPEN_SOURCE', () => {
      expect(applyHipaaRegulated(true, cloudOpen)).toEqual({
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: true,
        provider: 'OPEN_SOURCE',
      });
    });

    it('turns HIPAA OFF: leaves local-only/cloud flags as-is', () => {
      const prev: OrgAiPolicyState = {
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: true,
        provider: 'OPEN_SOURCE',
      };
      expect(applyHipaaRegulated(false, prev)).toEqual({
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: false,
        provider: 'OPEN_SOURCE',
      });
    });
  });

  describe('isCloudProviderBlocked', () => {
    it('blocks when HIPAA is on', () => {
      expect(
        isCloudProviderBlocked({
          ...cloudOpen,
          hipaaRegulated: true,
          inferenceMode: 'LOCAL_ONLY',
          cloudLlmEnabled: false,
        })
      ).toBe(true);
    });

    it('blocks when Local-only is on', () => {
      expect(
        isCloudProviderBlocked({
          ...cloudOpen,
          inferenceMode: 'LOCAL_ONLY',
          cloudLlmEnabled: false,
        })
      ).toBe(true);
    });

    it('blocks when cloud LLM is disabled', () => {
      expect(
        isCloudProviderBlocked({
          ...cloudOpen,
          cloudLlmEnabled: false,
        })
      ).toBe(true);
    });

    it('allows when cloud is permitted', () => {
      expect(isCloudProviderBlocked(cloudOpen)).toBe(false);
    });
  });

  describe('inverse consistency', () => {
    it('Local-only ON and Allow cloud OFF produce the same locked state', () => {
      const viaLocal = applyLocalOnly(true, cloudOpen);
      const viaCloud = applyCloudLlmEnabled(false, cloudOpen);
      expect(viaLocal).toEqual(viaCloud);
    });

    it('Local-only OFF and Allow cloud ON produce the same unlocked state', () => {
      const locked: OrgAiPolicyState = {
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: false,
        provider: 'OPEN_SOURCE',
      };
      expect(applyLocalOnly(false, locked)).toEqual(applyCloudLlmEnabled(true, locked));
    });
  });

  describe('normalizeOrgAiPolicyState', () => {
    it('repairs legacy LOCAL_ONLY with cloudLlmEnabled still true', () => {
      expect(
        normalizeOrgAiPolicyState({
          inferenceMode: 'LOCAL_ONLY',
          cloudLlmEnabled: true,
          hipaaRegulated: false,
          provider: 'OPENAI',
        })
      ).toEqual({
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: false,
        provider: 'OPEN_SOURCE',
      });
    });

    it('repairs CLOUD_ALLOWED with cloudLlmEnabled false', () => {
      expect(
        normalizeOrgAiPolicyState({
          inferenceMode: 'CLOUD_ALLOWED',
          cloudLlmEnabled: false,
          hipaaRegulated: false,
          provider: 'ANTHROPIC',
        })
      ).toEqual({
        inferenceMode: 'LOCAL_ONLY',
        cloudLlmEnabled: false,
        hipaaRegulated: false,
        provider: 'OPEN_SOURCE',
      });
    });

    it('leaves consistent cloud-allowed state unchanged', () => {
      expect(normalizeOrgAiPolicyState(cloudOpen)).toEqual(cloudOpen);
    });
  });
});
