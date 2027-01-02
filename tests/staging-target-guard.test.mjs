import test from "node:test";
import assert from "node:assert/strict";
import { assertStagingTarget } from "./staging-target-guard.mjs";

const validEnv = {
  FIXMYSTAY_TEST_ENVIRONMENT: "staging",
  FIXMYSTAY_STAGING_PROJECT_REF: "abcdefghijklmnopqrst",
  FIXMYSTAY_PRODUCTION_PROJECT_REF: "uvwxyzabcdefghijklmn",
  SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
};

test("accepts an explicitly isolated HTTPS staging project", () => {
  assert.doesNotThrow(() => assertStagingTarget(validEnv));
});

test("rejects any environment not explicitly marked staging", () => {
  assert.throws(
    () => assertStagingTarget({ ...validEnv, FIXMYSTAY_TEST_ENVIRONMENT: "production" }),
    /must be staging/,
  );
});

test("rejects identical staging and production project references", () => {
  assert.throws(
    () => assertStagingTarget({
      ...validEnv,
      FIXMYSTAY_PRODUCTION_PROJECT_REF: validEnv.FIXMYSTAY_STAGING_PROJECT_REF,
    }),
    /must differ/,
  );
});

test("rejects malformed project references", () => {
  assert.throws(
    () => assertStagingTarget({ ...validEnv, FIXMYSTAY_STAGING_PROJECT_REF: "short" }),
    /valid Supabase project reference/,
  );
});

test("rejects non-HTTPS Supabase URLs", () => {
  assert.throws(
    () => assertStagingTarget({
      ...validEnv,
      SUPABASE_URL: "http://abcdefghijklmnopqrst.supabase.co",
    }),
    /must use HTTPS/,
  );
});

test("rejects a URL that points to a different Supabase project", () => {
  assert.throws(
    () => assertStagingTarget({
      ...validEnv,
      SUPABASE_URL: "https://uvwxyzabcdefghijklmn.supabase.co",
    }),
    /does not match the explicitly configured staging project/,
  );
});

test("rejects Supabase URLs with paths or query parameters", () => {
  assert.throws(
    () => assertStagingTarget({ ...validEnv, SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co/rest/v1" }),
    /without a path/,
  );
  assert.throws(
    () => assertStagingTarget({ ...validEnv, SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co?apikey=secret" }),
    /must not contain query parameters/,
  );
});

test("rejects Supabase URLs with embedded credentials", () => {
  assert.throws(
    () => assertStagingTarget({ ...validEnv, SUPABASE_URL: "https://user:pass@abcdefghijklmnopqrst.supabase.co" }),
    /embedded credentials/,
  );
});
