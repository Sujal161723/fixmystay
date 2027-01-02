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
  assert.equal(url.origin, `https://${stagingRef}.supabase.co`,
    "Refusing integration test: SUPABASE_URL origin does not match the explicitly configured staging project");
  assert.equal(url.pathname, "/", "SUPABASE_URL must be a project base URL without a path");
  assert.equal(url.search, "", "SUPABASE_URL must not contain query parameters");
  assert.equal(url.hash, "", "SUPABASE_URL must not contain a fragment");
  assert.equal(url.username, "", "SUPABASE_URL must not contain embedded credentials");
  assert.equal(url.password, "", "SUPABASE_URL must not contain embedded credentials");
}
