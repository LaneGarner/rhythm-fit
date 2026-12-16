# Repository Guide

## Scope

- This is an Expo and React Native workout app.
- The app uses React Navigation, Redux Toolkit, NativeWind, and a Supabase client.
- npm is the package manager. Keep `package-lock.json` in sync.
- Make the smallest change that fully solves the task.
- Do not include unrelated rewrites or cleanup.

## Layout

- `App.tsx` and `index.ts` are the application entry points.
- `screens/` contains screens, including `screens/coach/` and `screens/onboarding/`.
- `navigation/` contains tab and stack navigation.
- `components/` contains shared UI and chart, coach, onboarding, and tutorial components.
- `context/` and `WeekContext.tsx` contain React state providers.
- `hooks/` contains reusable application hooks.
- `redux/` contains the store, slices, persistence, and sync middleware.
- `services/` contains API, sync, notification, purchase, and domain services.
- `shared/` contains pure, framework-free logic and the `Activity` types. The backend plans to import it. See "Shared code".
- `utils/`, `config/`, `theme/`, `types/`, and `lib/supabase.ts` contain app-only support code.
- `assets/` contains icons, images, and sounds.
- `tests/` contains 30 `*.test.cjs` Node tests. `docs/` and `feature-specs/` contain project notes.
- `modules/` contains local Expo modules for live activity, timers, and watch workouts.
- `targets/` contains watch app and widget targets.
- `plugins/` contains Expo config plugins.
- Native module or target changes require a new native build for verification.
- No `ios/` or `android/` directory is tracked in Git.

## Shared code

- `shared/` holds pure logic and types used by screens and contexts, and planned for the backend: `Activity` types, dates, supersets, workout sessions and execution, timers, and coach chat helpers.
- Code in `shared/` may import only other `shared/` files and `dayjs`.
- Do not import React, React Native, Expo, AsyncStorage, Supabase, Redux, Node, or DOM APIs there.
- `tests/sharedImports.test.cjs` enforces this. It also type-checks `shared/` without DOM, React Native, or Node globals.
- To allow a new package, add it to `allowedPackages` in that test. Once the backend imports `shared/`, also add it to the backend's dependencies in the same change set.
- Keep components, screens, and contexts thin. Put new pure logic in `shared/` and test it there.
- The backend plans to keep a pinned copy of `shared/` and never edit it by hand. It does not have the sync scripts below yet; the steps are a proposal.
- Once the backend adds those scripts, after a `shared/` change merges to `main`, update the backend copy in a backend branch:
  1. Run `npm run shared:sync -- <path-to-rhythm-fit> <commit>` in the backend. It copies `shared/` at that commit and records the commit and file hashes in `shared/SOURCE.json`.
  2. Run `npm run shared:check -- <path-to-rhythm-fit>` to confirm the copy matches that commit.
  3. Run `npm run build` and the backend tests. A changed shared type fails the build in `lib/sharedContract.ts` until the backend is updated.
  4. Open a backend PR that names the rhythm-fit commit.
- Changes to `Activity` fields also need backend sync and validation review. The backend stores only the fields it maps.

## Setup and Run

- Install dependencies with `npm install`.
- Start Expo with `npm start`.
- Run the iOS local development build with `npm run ios`.
- Run the Android local development build with `npm run android`.
- These scripts call `expo run:ios` and `expo run:android`.
- Run the web app with `npm run web`.
- Do not use Expo Go for testing.
- `npx expo prebuild --clean` is acceptable only when needed because native folders are untracked.
- Never use prebuild to overwrite committed native folders.

## Checks

- Run every check with `npm run ci` (lint, then typecheck, then tests). The GitHub CI workflow runs the same three scripts (`npm run lint`, `npm run typecheck`, `npm test`) as separate steps, and the EAS production gate runs `npm run ci`.
- Lint with `npm run lint` (ESLint with `eslint-config-expo`, `eslint.config.js`). Warnings do not fail CI; errors do.
- Type-check with `npm run typecheck`.
- Check formatting with `npm run format:check`.
- Apply formatting with `npm run format`.
- Run all tests with `npm test`. It runs `npm run test:node` and `npm run test:jest`, and fails if either fails.
- `npm run test:node` runs `tests/*.test.cjs` with Node's built-in `node:test` runner. These tests transpile TypeScript sources with the installed `typescript` package.
- `npm run test:jest` runs Jest (`jest-expo` preset, `jest.config.js`) on `__tests__/**/*.test.ts(x)` only.
- Run repository checks before opening a PR.
- Record exactly what was verified and what was not.

## Code Style

- Keep TypeScript strict.
- Use functional components and hooks.
- Prefer named exports for new code. Many existing files use default exports; keep the file's existing export style unless the task asks for a change.
- Follow Prettier: single quotes, semicolons, two spaces, and ES5 trailing commas.
- Reuse existing components, hooks, utilities, services, and patterns first.
- Add abstractions or dependencies only when existing patterns cannot solve the problem cleanly.
- Keep commits and code changes focused on one feature or fix.

## UX

- Follow Don Norman's principles in new and changed interactions.
- Use clear signifiers and immediate, specific feedback.
- Add constraints and safe defaults.
- Prevent errors where possible and provide a clear recovery path.
- Design idle, loading, success, error, empty, and disabled states.
- Use skeleton loaders for page or content loading.
- Use spinners only inside buttons.

## Accessibility

- Meet WCAG 2.2 AA for new and changed UI.
- Provide correct labels, roles, values, and states.
- Preserve a logical focus order and visible focus behavior.
- Maintain sufficient color contrast.
- Support text scaling and Dynamic Type.
- Respect reduced-motion preferences.
- Use accessible touch target sizes.

## Testing

- Put unit and integration tests in `__tests__/`. Use React Native Testing Library with accessible queries (`getByRole`, `getByLabelText`).
- Reuse the shared fixtures in `__tests__/fixtures/` and the helpers in `__tests__/test-utils/` (store factory built from the real reducer and middleware, render helper, fetch fake).
- `__tests__/setup/jest.setup.ts` mocks AsyncStorage, Supabase (`lib/supabase.ts`), and native modules, and makes any unexpected `fetch` fail, including calls made after a test finishes. Only `fetch` is guarded; `XMLHttpRequest` (used by `services/chatApi.ts`) is not, so mock it in any test that reaches that code. Tests must never call a real backend.
- Add a regression test for every bug fix when practical.
- Add integration tests across components, storage, and services when behavior crosses boundaries.
- Add end-to-end coverage for critical user flows.
- Test mobile UI in the iOS Simulator and Android emulator with local development builds.
- Native module and target changes need a fresh native build.
- Test web UI with Playwright at mobile, tablet, and desktop widths.
- There is no Playwright script, dependency, or configuration in this repository.
- Capture before and after screenshots for visual changes.
- Keep screenshots free of secrets and private data.

## Safety

- Never print, commit, or expose secrets or `.env` values.
- Never change production data.
- Do not run destructive migrations without explicit approval.
- Unless the human explicitly asks, do not change signing, bundle IDs, provisioning, or store configuration.
- Do not run `eas build`, `eas submit`, or `eas update` unless explicitly requested.
- Do not deploy, publish, or submit builds unless explicitly requested.

## Git and PRs

- Create one new branch per task.
- Never push directly to `main`.
- Never force-push, merge, deploy, or publish.
- Prefer larger PRs that bundle several related features over tiny PRs.
- Keep one clear, focused commit per feature.
- Merging to `main` triggers an EAS iOS production build and submission workflow.
- Treat every merge to `main` as a production release action.
- PR descriptions must state what was verified and what was not.
- Include before and after screenshots for visual changes.
