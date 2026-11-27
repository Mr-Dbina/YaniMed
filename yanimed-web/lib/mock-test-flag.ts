export function isMockTestEnabled(
  env: Readonly<Record<string, string | undefined>> = {
    MOCK_TEST_ENABLED: process.env.MOCK_TEST_ENABLED,
    NEXT_PUBLIC_MOCK_TEST_ENABLED: process.env.NEXT_PUBLIC_MOCK_TEST_ENABLED,
  },
): boolean {
  return (
    env.MOCK_TEST_ENABLED === "true" ||
    env.NEXT_PUBLIC_MOCK_TEST_ENABLED === "true"
  );
}
