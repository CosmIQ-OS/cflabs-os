import { describe, expect, it } from "vitest";
import {
  buildOnboardingPrompt,
  detectNoGstinIntent,
  evaluateOnboardingState,
  MAX_ONBOARDING_ATTEMPTS,
  normalizeGstin,
  normalizePhoneE164,
  validateDisplayName,
  validateEmail,
  validateGstin,
} from "./domain";

describe("Seam 1: Onboarding Pure Domain Validators & Evaluator", () => {
  it("test_validateGstin_validWithWhitespaceAndLowercase_normalizesAndPasses", () => {
    expect(normalizeGstin("  27aapfu0939f1zv  ")).toBe("27AAPFU0939F1ZV");
    expect(validateGstin("  27aapfu0939f1zv ")).toEqual({
      valid: true,
      normalized: "27AAPFU0939F1ZV",
    });
    expect(validateGstin("32AAACF1234A1ZO")).toEqual({
      valid: true,
      normalized: "32AAACF1234A1ZO",
    });
  });

  it("test_validateGstin_invalidChecksumOrFormat_rejectsWithClearError", () => {
    // Bad mod-36 checksum (last char P instead of O)
    const badChecksum = validateGstin("32AAACF1234A1ZP");
    expect(badChecksum.valid).toBe(false);
    expect(badChecksum.normalized).toBeNull();
    expect(badChecksum.error).toMatch(/checksum|valid 15-character/i);

    // Wrong length / structure
    const tooShort = validateGstin("27AAPFU0939F1");
    expect(tooShort.valid).toBe(false);
    expect(tooShort.normalized).toBeNull();

    // Invalid state code 00
    const badState = validateGstin("00AAPFU0939F1ZV");
    expect(badState.valid).toBe(false);
  });

  it("test_normalizePhoneE164_indianAndInternationalFormats_normalizesOrRejects", () => {
    expect(normalizePhoneE164("98765 43210")).toEqual({
      valid: true,
      normalized: "+919876543210",
    });
    expect(normalizePhoneE164("91-98765-43210")).toEqual({
      valid: true,
      normalized: "+919876543210",
    });
    expect(normalizePhoneE164("+91 (987) 654-3210")).toEqual({
      valid: true,
      normalized: "+919876543210",
    });
    expect(normalizePhoneE164("+14155552671")).toEqual({
      valid: true,
      normalized: "+14155552671",
    });
    expect(normalizePhoneE164("12345").valid).toBe(false);
  });

  it("test_validateEmail_validAndInvalidInputs_normalizesOrRejects", () => {
    expect(validateEmail("  Priya.Menon@SpiceExports.IN ")).toEqual({
      valid: true,
      normalized: "priya.menon@spiceexports.in",
    });
    expect(validateEmail("not-an-email").valid).toBe(false);
    expect(validateEmail("user@localhost").valid).toBe(false);
  });

  it("test_validateDisplayName_placeholdersAndShortStrings_rejects", () => {
    expect(validateDisplayName("  Kochi Agro Exports  ", "Company Name")).toEqual({
      valid: true,
      normalized: "Kochi Agro Exports",
    });
    expect(validateDisplayName("Unconfirmed Prospect", "Company Name").valid).toBe(false);
    expect(validateDisplayName("Website Visitor", "Contact Person").valid).toBe(false);
    expect(validateDisplayName("A", "Contact Person").valid).toBe(false);
    expect(validateDisplayName("+919876543210", "Contact Person").valid).toBe(false);
    expect(validateDisplayName("buyer@example.com", "Contact Person").valid).toBe(false);
  });

  it("test_detectNoGstinIntent_unregisteredPhrases_detectsAccurately", () => {
    expect(detectNoGstinIntent("We are unregistered and don't have a GSTIN")).toBe(true);
    expect(detectNoGstinIntent("No GST number yet, we are a new startup")).toBe(true);
    expect(detectNoGstinIntent("I do not have GST")).toBe(true);
    expect(detectNoGstinIntent("Our GSTIN is 27AAPFU0939F1ZV")).toBe(false);
    expect(detectNoGstinIntent("I need spice testing for black pepper")).toBe(false);
  });

  it("test_evaluateOnboardingState_registeredAndUnregisteredFlows_reportsMissingAndCompletion", () => {
    expect(MAX_ONBOARDING_ATTEMPTS).toBe(3);

    const partial = evaluateOnboardingState({
      draft: {
        phoneE164: "9876543210",
        companyName: "Unconfirmed Prospect",
      },
      unregisteredFlow: false,
    });
    expect(partial.isComplete).toBe(false);
    expect(partial.mergedDraft.phoneE164).toBe("+919876543210");
    expect(partial.missingFields).toEqual([
      "gstinText",
      "companyName",
      "contactName",
      "email",
    ]);

    const completeRegistered = evaluateOnboardingState({
      draft: {
        gstinText: "27aapfu0939f1zv",
        companyName: "Kochi Agro Exports",
        contactName: "Priya Menon",
        phoneE164: "9876543210",
        email: "Priya@KochiAgro.in",
      },
      unregisteredFlow: false,
    });
    expect(completeRegistered.isComplete).toBe(true);
    expect(completeRegistered.missingFields).toEqual([]);
    expect(completeRegistered.invalidFields).toEqual({});
    expect(completeRegistered.mergedDraft).toEqual({
      gstinText: "27AAPFU0939F1ZV",
      companyName: "Kochi Agro Exports",
      contactName: "Priya Menon",
      phoneE164: "+919876543210",
      email: "priya@kochiagro.in",
    });

    const completeUnregistered = evaluateOnboardingState({
      draft: {
        companyName: "Waynad Farms",
        contactName: "Ravi Kumar",
        phoneE164: "+919876543210",
        email: "ravi@waynadfarms.in",
      },
      unregisteredFlow: true,
    });
    expect(completeUnregistered.isComplete).toBe(true);
    expect(completeUnregistered.missingFields).toEqual([]);
  });

  it("test_buildOnboardingPrompt_missingFieldsAndInvalidGstin_formatsSingleConciseMessage", () => {
    const evaluation = evaluateOnboardingState({
      draft: {
        gstinText: "32AAACF1234A1ZP", // bad checksum
        phoneE164: "+919876543210",
      },
      unregisteredFlow: false,
    });

    const prompt = buildOnboardingPrompt({
      labName: "Malabar Spice Analytical Labs",
      evaluation,
      unregisteredFlow: false,
      openingEnquiryAcknowledged: true,
      invalidGstinAttempted: true,
    });

    expect(prompt).toContain("Malabar Spice Analytical Labs");
    expect(prompt).toContain("GST");
    expect(prompt).toContain("Company Name");
    expect(prompt).toContain("Contact Person");
    expect(prompt).toContain("Email Address");
    expect(prompt).not.toContain("Phone Number"); // already pre-filled
    expect(prompt).toMatch(/do not have a GSTIN|unregistered/i);
  });
});
