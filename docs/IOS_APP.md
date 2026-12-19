# The iPhone app

The iPhone app is the same game as the website. [Capacitor](https://capacitorjs.com) wraps the
built `dist/` folder in a native iOS app (`ios/App`), so every change to the game reaches both.
The app adds:

- **Real vibration.** Stomps, hits, geoducks, power-ups, checkpoints and bosses use the iPhone's
  Taptic Engine (`@capacitor/haptics`, see `src/core/haptics.ts`). The website can only tick on
  iPhone, because iPhone browsers don't let web pages vibrate.
- **Landscape only, full screen.** There's no status bar, and the home bar fades out. A swipe from
  a screen edge needs a second swipe, so a thumb sliding off the d-pad doesn't leave the game.
- **Saves that survive.** Every save is also copied to the app's own storage
  (`@capacitor/preferences`) and restored if iOS ever clears the web view's storage
  (`src/native/app.ts`).
- **Pause when you leave.** iOS tells the game when the app goes to the background, and a level in
  progress pauses.
- **Sound with the ring switch on silent**, the same as the website. Other apps' audio pauses while
  you play.
- **Everything bundled.** The app never goes online, and there's no service worker.

The bundle ID is `io.github.spencertownleysys.jimothy`, the display name is **Jimothy**, and it
runs on iOS 16 or later.

## How the app gets built

Nobody needs a Mac. GitHub builds the app on its own Macs (`.github/workflows/ios.yml`):

- **Every pull request** that touches the game builds the app for the iOS simulator, without
  signing it. If the app can't build, the check goes red.
- **Run workflow → Send to TestFlight** builds the app, signs it with your App Store Connect API
  key, and uploads it to TestFlight. Each upload's build number is the workflow's run number.

To build locally on a Mac instead: `npm ci`, `npm run build:app` (builds the game, then copies it
into `ios/App`), then open `ios/App/App.xcodeproj` in Xcode. The Capacitor command line needs
Node 24 or newer.

## One-time setup (the owner does this)

### 1. Join the Apple Developer Program
1. Go to <https://developer.apple.com/programs/enroll/> and sign in with your Apple Account.
2. Enroll as an **Individual** ($99 a year). Apple usually approves within a day or two.
3. Once approved, open <https://developer.apple.com/account> and scroll to **Membership details**.
   Copy the **Team ID**, 10 letters and numbers such as `AB12CD34EF`.

### 2. Create the app in App Store Connect
1. Open <https://appstoreconnect.apple.com> → **Apps** → **+** → **New App**.
2. Fill it in:
   - **Platform:** iOS.
   - **Name:** `Jimothy: A Seattle Story`. App Store names must be unique, so add a word if it's
     taken.
   - **Primary language:** English (U.S.).
   - **Bundle ID:** `io.github.spencertownleysys.jimothy`. If it isn't in the list yet, register it
     at <https://developer.apple.com/account/resources/identifiers/add/bundleId>: choose App IDs →
     App → that exact Bundle ID → Continue → Register. Then reload this form.
   - **SKU:** `jimothy`.
   - **User Access:** Full Access.

### 3. Create an App Store Connect API key
1. In App Store Connect, go to **Users and Access** → **Integrations** → **App Store Connect API**
   → **Team Keys**. If asked, request access first.
2. Press **+**. Name the key `GitHub builds` and give it the **Admin** role. Admin is needed so the
   build can create the signing certificate for you. Press **Generate**.
3. Copy the **Issuer ID** shown above the list, and the new key's **Key ID**.
4. **Download API Key** saves a file named `AuthKey_XXXXXXXXXX.p8`. Apple only lets you download it
   once, so keep it somewhere safe.

### 4. Add four secrets to GitHub
On GitHub, open the repository → **Settings** → **Secrets and variables** → **Actions** →
**New repository secret**, and add:

| Name | Value |
|---|---|
| `APPLE_TEAM_ID` | the Team ID from step 1 |
| `ASC_ISSUER_ID` | the Issuer ID from step 3 |
| `ASC_KEY_ID` | the Key ID from step 3 |
| `ASC_KEY_P8` | the whole contents of the `.p8` file: open it in a text editor and copy everything, including the `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----` lines |

Secrets are only readable by the build, never shown again on GitHub, and never in the logs.

### 5. Send the first build to TestFlight
1. On GitHub, open **Actions** → **ios** → **Run workflow**. Leave **Send to TestFlight** ticked
   and press **Run workflow**.
2. After about 15 minutes the run turns green. Apple then processes the build for 5 to 30 minutes.
3. In App Store Connect, open the app → **TestFlight**. If you're asked about export compliance:
   the app uses no encryption, and the build already declares this.
4. Under **Internal Testing**, add yourself as a tester. Install **TestFlight** from the App Store
   on your iPhone and accept the invite. The game then installs like any app.

## Releasing on the App Store

1. In App Store Connect, fill in the version page. Ready-to-paste text is in
   `docs/APP_STORE_LISTING.md`, and screenshots are in `art/appstore/`.
2. **Privacy Policy URL:** <https://spencertownley-sys.github.io/jimothy/privacy/>
3. **App Privacy:** answer **Data Not Collected**.
4. **Age Rating:** answer **None** to everything; the cartoon "violence" is stomping on crows. This
   comes out as 4+.
5. Pick the TestFlight build under **Build**, then **Add for Review** → **Submit**. Review usually
   takes 1 to 3 days.

Before submitting, confirm that the Higgsfield terms on your plan allow using its generated art,
music and sound effects in an app published on the App Store.

## Updating the app

Merge changes to the game as usual; the website updates on its own. To ship them to iPhone, run
**Actions → ios → Run workflow** again. That build appears in TestFlight. To release it, create a
new version in App Store Connect, pick the build, and submit. When the version number should
change (1.0 → 1.1), change `MARKETING_VERSION` in `ios/App/App.xcodeproj/project.pbxproj`.

## Troubleshooting

| What the run says | What to do |
|---|---|
| `Missing repository secret …` | Add the named secret (step 4). |
| `No profiles for 'io.github.spencertownleysys.jimothy' were found` or `Cloud signing permission error` | The API key needs the **Admin** role (step 3). |
| `No suitable application records were found` | Create the app in App Store Connect first (step 2). |
| `This bundle is invalid. The SDK version …` | Apple wants a newer Xcode than the runner has; the workflow uses the newest one on GitHub's Mac. Try again after GitHub updates its runners. |
