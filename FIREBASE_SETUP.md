# Firebase setup for OOTSS

OOTSS follows [Stronger](https://github.com/natoverse/stronger)'s Firebase
pattern: Google sign-in, persistent authentication, Cloud Firestore, and a
private `/users/{firebaseUid}/settings/ootss` document for each user.
Create a **separate Firebase project for OOTSS**. Do not copy Stronger's
configuration or connect OOTSS to Stronger's database.
The document is named `ootss` rather than Stronger's `app` as an additional
safeguard against accidentally overwriting Stronger settings.

## Which console do I use?

These are separate websites, but **the Firebase project and its underlying
Google Cloud project share the same Project ID**. Create the OOTSS project
once in Firebase; do not create a second project when switching to Google
Cloud Console.

| Website | What you do there |
|---|---|
| [Firebase Console](https://console.firebase.google.com/) | Create the project and Firestore database, enable the Google sign-in provider, add authorized domains, publish Firestore rules, register the web app, copy `firebaseConfig`, and inspect saved users/data. |
| [Google Cloud Console](https://console.cloud.google.com/) | Check underlying APIs or manage OAuth test users if needed. Select the same OOTSS Project ID you created in Firebase. |
| [GitHub: natoverse/ootss](https://github.com/natoverse/ootss) | Add repository secrets and run the deployment workflow. |
| [Deployed OOTSS app](https://natoverse.github.io/ootss/) | Sign in, change settings, and verify cloud synchronization. |

**Google sign-in is configured in Firebase Console**, even though the
provider is Google. For this Firebase SDK flow, you do not need to create a
separate OAuth client in Google Cloud Console. Copy the web configuration
from Firebase, not from Google Cloud's **APIs & Services > Credentials** page.

## 1. Firebase Console: create the project and database

1. Open the [Firebase console](https://console.firebase.google.com/).
2. Create a project, for example **OOTSS**. Analytics is not required.
3. Record its **Project ID** in **Project settings > General**.
4. Open **Firestore Database > Create database**.
5. Select **Standard edition**, the database ID **`(default)`**, a suitable
   region, and **Production mode**. Do not select test mode or create a named
   database.

You do not need to create collections or documents manually. The app creates
each user's settings document after sign-in. Firebase Hosting is not needed;
the web app remains on GitHub Pages.

## 2. Firebase Console: enable Google sign-in

1. Stay in **Firebase Console**, with the OOTSS project selected.
2. Open **Build > Authentication > Sign-in method**. If prompted, select
   **Get started** first.
3. Enable **Google**, select a project support email, and save.
4. In **Authentication > Settings > Authorized domains**, add
   **`natoverse.github.io`**.

Enter the hostname only, not `https://natoverse.github.io/ootss/`.
Every user signs in with their own Google account; Firebase supplies the UID.
There is no separate Google Calendar authorization or Google client ID to
configure for this app.

### Google Cloud Console: OAuth test users, if needed

OAuth test users are separate from Firebase Authentication users and Google
Cloud IAM project members. Ordinary app users need **no IAM roles**: they
sign in through the app, and Firestore rules grant access to their own profile.
Do not grant players Owner, Editor, or Firebase Admin access.

If you need to add users to an OAuth application's test list:

1. Open **Google Cloud Console**, with the same OOTSS Project ID selected.
2. Open **Google Auth Platform > Audience**.
3. Under **Test users**, select **Add users**.
4. Enter their Google-account email addresses and select **Save**.

Google documents a standard cap of **100 test users** for an External app in
Testing mode. It also documents an exception for apps requesting only basic
identity scopes (`openid`, email, and profile): users do not need to be on the
test allowlist. OOTSS uses basic Google sign-in without Calendar, Drive, or
other additional Google API scopes. Do not use the OAuth test list as a
reliable invitation-only access restriction for this app.

## 3. Firebase Console: publish the database security rules

1. In **Firebase Console > Build > Firestore Database > Rules**, replace the
   rules with the contents of [`firestore.rules`](firestore.rules) from this
   repository.
2. Select **Publish**.

Publish these rules **before enabling the Firebase-backed deployment**.
They allow authenticated users to access their own settings document and the
shared message boards, validate writes, and deny unrelated database paths.
Guests cannot read or write cloud data. Private settings remain isolated.
Shared messaging also needs the index below.

## Shared messaging setup for existing projects

This uses the **existing OOTSS Firebase project** and the same six GitHub secrets.
Do not create another database, change Google Cloud IAM roles, or add credentials.
All users who can sign in are allowed to participate; there is no invitation list.

1. In **Firebase Console > Build > Firestore Database > Rules**, replace the
   rules with the current [`firestore.rules`](firestore.rules) and **Publish**.
   Keep the private settings rules; do not replace them with an unrestricted
   `allow read, write`.
2. In **Firestore Database > Indexes > Composite**, choose **Add index**:
   **Collection ID** `boardMessages`, **Query scope** `Collection group`,
   field **`kind` Ascending**, field **`createdAt` Descending**. This matches
   [`firestore.indexes.json`](firestore.indexes.json). Wait until it is enabled.
3. Refresh the deployed app and sign in. Open **Messages**, select a cell, and
   send a short message. Another signed-in account should see the post and your
   Google display name; **General Chat** should remain a separate stream.
4. Enable **Layers > Cell Messages** and verify a corner chit appears on that
   cell. Clicking the chit should open its discussion rather than its level popup.
5. Verify that cell-specific messages start behind spoiler bars, even for solved
   puzzles. **Reveal First Sentence** and **Reveal Next Sentence** uncover one
   sentence per click; **Hide Spoiler** hides the whole message again. General
   Chat and the signed-in user's own messages stay visible. Authorship is checked
   by UID, not display name. Closing or switching discussions resets revealed hints.

The app atomically creates an append-only message at
`/boards/{cellAddress}/boardMessages/{messageId}` and updates that board's
directory document. General chat uses `/boards/general/boardMessages`.
Messages contain the sender UID, display name, plain text, and server timestamp.
The directory contains only the map prefix, board kind, last message ID and
update timestamp; per-map directory queries support cell chits without reading
every message. A collection-group query provides the latest cell-message feed.
User settings stay at `/users/{uid}/settings/ootss`.

Firestore rules bind each new message to the authenticated sender's UID and
token display name, require server-generated timestamps and a matching directory
update, and reject edits, deletes, malformed addresses and oversized posts.
Google display names are not unique. Use trusted devices: Firestore's persistent
cache can retain messages after a session ends. Spoiler masking is client-side
presentation, not permission-based access to message bodies.

**GitHub Actions tests the rules but does not deploy rules or indexes to your
Firebase project.** If messaging reports permission denied, publish the updated
rules. If the latest feed reports a missing index, create the index above or use
the Firebase Console link in the error. Cell discussions and general chat use
ordinary collection indexes; the latest feed requires collection-group scope.

## Puzzle solver avatars

Publish the updated `firestore.rules` before deploying solver avatars. Signed-in
players see Google avatars in puzzle details, with full Google display names on
hover. Missing or unavailable photos use initials. Guests must sign in to view
solvers.

The app publishes each signed-in player's display name, Google photo URL, and
solved IDs to `/puzzleSolvers/{uid}`. These are shared with other signed-in
players; email, fog state, and other settings remain private. Existing progress
is published when that player next opens the updated app while signed in.
Solving, unchecking, importing, or resetting progress updates the shared list
atomically with the private save. Solver lists update while a popup is open.
This uses Firestore's default array index; no composite index is needed.

## Puzzle title spoilers

Puzzle titles do not appear on map markers, tooltips, hover previews, or search
result labels. Popup, notebook, and editor titles start hidden; the adjacent eye
button reveals or hides each puzzle's title. `revealedPuzzleTitles` in the active
settings save remembers that choice across these views and page reloads, using
the canonical puzzle ID so alternate entrances share it. Google-account settings
sync the choice to the cloud; guest choices remain browser-local.

## Private puzzle notebooks

Publish the current `firestore.rules` before deploying notebooks. Notes, gallery
descriptors, and drawing lines use `/users/{uid}/notebooks/{encodedPuzzleId}`.
Personal images use separate `notebookImages/{imageId}` documents beneath that
notebook. Only that account can read or change either document type; neither is
published with solver profiles or discussions. Guest notebooks use this browser's
IndexedDB, separately from signed-in notebooks, with no automatic import.

Images are resized to at most 2048 pixels per side and compressed to at most
600 KiB before base64 encoding. Each puzzle allows 40 personal images and 20,000
note characters. Lines are saved separately from image bytes; duplicating an
image flattens its current lines into a new image. Only the selected personal
image is downloaded when needed. The bundled screenshot stays unchanged.

Apply the single-field indexing exemptions in `firestore.indexes.json`: disable
indexes for the `values` map in collection group `notebooks` and for `dataUrl`
in collection group `notebookImages`. Use **Firestore Database > Indexes >
Single field > Add exemption**, including subfields for the map. These payloads
are retrieved by document ID and must not be indexed. Preserve the existing
shared-message composite index. GitHub Actions validates but does not publish
these rules or exemptions.

No Firebase Storage bucket, new credentials, or billing upgrade is needed.
Images still consume the existing project's shared Firestore allowance: the
free tier currently provides 1 GiB stored data, 50,000 reads/day, 20,000
writes/day, 20,000 deletes/day, and 10 GiB/month outbound transfer. These are
project-wide quotas, not unlimited free image hosting; check
[Firestore quotas](https://firebase.google.com/docs/firestore/quotas) and usage
before increasing gallery limits. Notebook errors retain drafts and offer retry;
keep the page open until saves finish. Sign-out waits for pending saves.

### Opt-in community screenshots

Each upload or paste shows a confirmation dialog with sharing **unchecked**.
Keeping it unchecked saves privately as before. Signed-in players can explicitly
share uploaded screenshots with all other signed-in users, for example when a
game update has changed a puzzle. Existing private uploads, notes, drawing lines,
and duplicated solution images are never automatically shared. Guests can upload
only browser-local images; they must sign in to share or view community images.

The editor lists community screenshots alongside personal images, showing the
uploader's Google display name on hover. Metadata is loaded in pages of 20 from
`/puzzleImages/{encodedPuzzleId}/sharedImages/{imageId}`. Image bytes are loaded
only when selected from the paired `sharedImageData/{imageId}` document.
Creation and deletion are atomic. Rules reject impersonation, oversized payloads,
unpaired writes, edits to shared originals, and deletion by anyone but the
uploader. Shared originals are read-only; duplicate one to draw on a private copy.
Removing a shared upload removes it for everyone but preserves existing private
copies. Use **Reload Community Screenshots** to fetch updates.

Publish the updated `firestore.rules` and add the `sharedImageData.dataUrl`
single-field indexing exemption in `firestore.indexes.json` before deploying
this feature. The existing private notebook and image exemptions remain. No new
composite index, Storage bucket, credentials, or billing upgrade is needed.
Community images use the same project's shared free quotas described above.

## Optional: Google Cloud Console API checks

**This optional section uses Google Cloud Console rather than Firebase
Console.** Use it if an error names `SERVICE_DISABLED` or reports
that a required API is disabled.

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Use the project selector at the top to select the **existing OOTSS
   project**. Match its **Project ID** to the one recorded in step 1, not
   just its display name. Do not select Stronger or create another project.
3. Open **APIs & Services > Library**.
4. Search for **Cloud Firestore API** (`firestore.googleapis.com`).
   Open its page and select **Enable** if it is disabled.
5. Repeat for **Identity Toolkit API** (`identitytoolkit.googleapis.com`).
6. Return to **Firebase Console** for the remaining Firebase steps.

## 4. Firebase Console: register the web app

1. In **Firebase Console**, open the project settings gear, then
   **Project settings > General > Your apps**.
2. Select the web icon **`</>`**, name the app **OOTSS**, and register it.
3. Under **SDK setup and configuration**, select **Config**.
4. Copy the six fields from the displayed `firebaseConfig` object.

Use this project's values, not Stronger's:

| Firebase field | OOTSS repository secret |
|---|---|
| `apiKey` | `VITE_FIREBASE_API_KEY` |
| `authDomain` | `VITE_FIREBASE_AUTH_DOMAIN` |
| `projectId` | `VITE_FIREBASE_PROJECT_ID` |
| `storageBucket` | `VITE_FIREBASE_STORAGE_BUCKET` |
| `messagingSenderId` | `VITE_FIREBASE_MESSAGING_SENDER_ID` |
| `appId` | `VITE_FIREBASE_APP_ID` |

## 5. GitHub: configure Actions and deploy

1. Switch to [the natoverse/ootss repository on GitHub](https://github.com/natoverse/ootss).
2. In **Settings > Secrets and variables > Actions**,
   create the six **repository secrets** above.
3. In **Actions > Deploy GitHub Pages**, choose **Run workflow**, with
   **main** selected.
4. Wait for the deployment to succeed, then refresh
   [OOTSS](https://natoverse.github.io/ootss/).

The secret names deliberately match Stronger. OOTSS is a static app, not a
Vite app: its Actions workflow generates `js/firebase_config.js` from these
values when preparing the site. They are intentionally public in the deployed
browser configuration. Authentication and Firestore rules protect the data,
not secrecy of the Firebase web API key.

**Do not add a service-account key, `FIREBASE_USER_ID`, or
`VITE_GOOGLE_CLIENT_ID`.** OOTSS needs none of Stronger's administrative health
sync credentials. Never commit a service-account key or expose one in browser
configuration.

After changing configuration secrets, redeploy; refreshing alone cannot update
the generated configuration. A deployment with only some of the six secrets
fails explicitly instead of enabling a misconfigured client.

## 6. OOTSS app and Firebase Console: verify the new database

1. In the **deployed OOTSS app**, use the top-right **Sign in with Google**
   button.
2. Your Google profile starts with fresh settings unless this account already
   has a cloud save. Guest settings remain untouched in localStorage; there is
   no automatic import.
3. Reveal a screen or change a setting and wait for **Synced**.
4. Switch to **Firebase Console**, select the OOTSS project, and open
   **Build > Firestore Database > Data**. Find
   **users > your Firebase UID > settings > ootss**.
5. Return to **the OOTSS app**. Refresh it, or sign in with the same account
   on another device, and verify the saved state loads.
6. Sign out and verify the browser's original guest state returns.

The document contains `values` (settings fields encoded as JSON strings, as in
Stronger) and a server-generated `updatedAt` timestamp. All map preferences,
completed-level flags, and per-layer fog state belong to that profile.

**Settings > Save Settings** exports whichever profile is active, including
unsynced in-memory changes. **Settings > Load Settings** is an explicit import
into the active guest or signed-in profile. Reset also affects only that profile.
An authenticated profile never silently falls back to guest data if its cloud
document fails to load; retry or explicitly sign out instead.

Authentication remains signed in using Firebase's persistent browser session.
Firestore caches data and pending writes in IndexedDB; this cache is not cleared
automatically between sessions. Use a trusted browser/device. Guest saves still
use localStorage, but signed-in map settings are written only to Firestore.

Writes are coalesced to limit requests. **Saving...** means changes are pending;
**Synced** means the current settings were acknowledged by Firestore. On failure,
the app displays **Sync Error** and retains the current draft for retry or export.
Reconnect and sync pending edits before signing out. Other devices read the
latest profile on refresh; concurrently editing multiple devices can result in
last-write-wins replacement.

## Troubleshooting

| Symptom | What to check |
|---|---|
| Firebase setup is still pending | **GitHub:** add all six secrets to **natoverse/ootss**, rerun Actions, and refresh the app. |
| Sign-in reports an unauthorized domain | **Firebase Console:** add `natoverse.github.io` under **Authentication > Settings > Authorized domains**. |
| Sign-in popup is blocked or closed | Allow the popup for the app and retry sign-in. |
| Sign-in reports that the operation is not allowed | **Firebase Console:** enable the Google provider under **Authentication > Sign-in method**. |
| Authentication API rejects the key | **Firebase Console:** copy all six values from the same OOTSS web app's config. **GitHub:** update the secrets and redeploy. |
| Firestore returns permission denied | **Firebase Console:** publish this repository's rules under **Firestore Database > Rules**, then sign in again. |
| Firestore database is not found | **Firebase Console:** create the Standard **`(default)`** database, not a named database. |
| An error names `SERVICE_DISABLED` | **Google Cloud Console:** select the same OOTSS Project ID, enable the named API under **APIs & Services > Library**, and allow time for activation. |
| Cloud settings cannot load | Retry after checking the database/rules; sign out only if you want to return to the separate guest save. |
| Status stays offline or saving | Reconnect and wait for acknowledgment before signing out; export a JSON backup if needed. |

Official references: [Firebase and Google Cloud project relationship](https://firebase.google.com/docs/projects/learn-more),
[OAuth consent and test users](https://developers.google.com/workspace/guides/configure-oauth-consent),
[OAuth testing limits and identity-scope exception](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview),
[enabling Google Cloud APIs](https://docs.cloud.google.com/service-usage/docs/enable-disable),
[Google sign-in](https://firebase.google.com/docs/auth/web/google-signin),
[Firestore rules](https://firebase.google.com/docs/firestore/security/rules-conditions),
and [offline caching](https://firebase.google.com/docs/firestore/manage-data/enable-offline).
