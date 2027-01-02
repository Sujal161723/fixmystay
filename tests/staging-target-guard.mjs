import assert from "node:assert/strict";

const PROJECT_REF_PATTERN = /^[a-z0-9]{20}$/;

export function assertStagingTarget(env = process.env) {
  assert.equal(env.FIXMYSTAY_TEST_ENVIRONMENT, "staging",
    "Refusing integration test: FIXMYSTAY_TEST_ENVIRONMENT must be staging");

  const stagingRef = env.FIXMYSTAY_STAGING_PROJECT_REF;
  const productionRef = env.FIXMYSTAY_PRODUCTION_PROJECT_REF;
  assert.match(stagingRef ?? "", PROJECT_REF_PATTERN,
    "FIXMYSTAY_STAGING_PROJECT_REF must be a valid Supabase project reference");
  assert.match(productionRef ?? "", PROJECT_REF_PATTERN,
    "FIXMYSTAY_PRODUCTION_PROJECT_REF must be a valid Supabase project reference");
  assert.notEqual(stagingRef, productionRef,
    "Refusing integration test: staging and production project references must differ");

  const url = new URL(env.SUPABASE_URL ?? "");
  assert.equal(url.protocol, "https:", "Staging Supabase URL must use HTTPS");
  assert.equal(url.hostname, `${stagingRef}.supabase.co`,
    "Refusing integration test: SUPABASE_URL does not match the explicitly configured staging project");
}
