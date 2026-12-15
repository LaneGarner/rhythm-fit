// Runs before any module is imported. Tests must never read real backend
// configuration from the developer's shell, so clear every public Expo value.
for (const key of Object.keys(process.env)) {
  if (key.startsWith('EXPO_PUBLIC_')) delete process.env[key];
}
