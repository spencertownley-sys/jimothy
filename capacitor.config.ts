import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The iPhone app is the same game the website serves: `npm run build:app` builds `dist/` for the
 * app and `npx cap sync ios` copies it into the Xcode project (ios/App). See docs/IOS_APP.md.
 */
const config: CapacitorConfig = {
  appId: 'io.github.spencertownleysys.jimothy',
  appName: 'Jimothy',
  webDir: 'dist',
  backgroundColor: '#1F3A33',
  ios: {
    // the game draws its own safe-area padding (viewport-fit=cover); the web view fills the screen
    contentInset: 'never',
    scrollEnabled: false,
    allowsLinkPreview: false,
    backgroundColor: '#1F3A33',
    preferredContentMode: 'mobile',
  },
};

export default config;
