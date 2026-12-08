# Releasing the customer app (Google Play and App Store)

The app is built and submitted with Expo Application Services (EAS). Build profiles are in `apps/mobile/customer-app/eas.json`.

## What the business needs first

| Item | Where | Notes |
|---|---|---|
| Google Play developer account | play.google.com/console | US$25 once. A new personal account must run a closed test with at least 12 testers for 14 days before production; an organisation account (needs a D-U-N-S number) avoids this. |
| Apple Developer Program | developer.apple.com | US$99 a year. Enrol as an organisation (needs a D-U-N-S number); verification takes a few days. |
| Expo account | expo.dev | Free tier is enough to start; builds queue longer. |
| App name, icon (1024×1024), feature graphic (1024×500), 4–8 phone screenshots | | Screenshots from the staging app. |
| Privacy policy URL | e.g. `https://<domain>/privacy` | Required by both stores. Must say what is collected (below) and how to delete an account. |
| Firebase project with Android and iOS apps | console.firebase.google.com | `google-services.json` and `GoogleService-Info.plist` for push notifications; an APNs key uploaded to Firebase. |
| Bundle IDs | e.g. `in.yourbakery.app` | Can't be changed after the first release. |

## Data the app collects (for the Play "Data safety" form and Apple "App Privacy")

- Name, phone number, email (account), delivery addresses and pinned location (delivery), order history, wishlist, device push token, reward points.
- Payments are handled by Razorpay; card and UPI details never reach our servers.
- No advertising IDs, no tracking across other companies' apps, no data sold.
- Customers can delete their account in the app (Account → My profile → Delete my account) and on the website (Account → Security). Google Play also asks for a web link for deletion: use `https://<domain>/account/security`. Personal details are erased; orders and invoices are kept without contact details for GST.

## One-time setup

```bash
cd apps/mobile/customer-app
npx eas-cli login
npx eas-cli init                      # creates the EAS project; put its id in EAS_PROJECT_ID
```

In expo.dev → project → Environment variables, for `preview` (staging) and `production`:
`EXPO_PUBLIC_API_URL=https://api.<domain>/api/v1`, `EXPO_PUBLIC_STORE_NAME`, `EXPO_PUBLIC_RAZORPAY_KEY_ID` (the public key id only), `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `EAS_PROJECT_ID`, and the Firebase files as file variables (`GOOGLE_SERVICES_JSON`).

## Build and test

```bash
npx eas-cli build --profile preview --platform android   # APK for testers, points at staging
npx eas-cli build --profile preview --platform ios       # internal distribution (register test iPhones first)
```

Before each store release, run the Maestro flows against the preview build on a phone or emulator:

```bash
maestro test -e APP_ID=<bundle id> -e EMAIL=<test customer> -e PASSWORD=... -e PRODUCT="<in-stock product>" .maestro
```

Then the manual checks: sign up with a real OTP, place a Razorpay test-mode UPI order, receive the push for "order ready", TalkBack / VoiceOver on the checkout.

## Release

```bash
npx eas-cli build --profile production --platform all
npx eas-cli submit --profile production --platform android   # to the Play internal track as a draft
npx eas-cli submit --profile production --platform ios       # to TestFlight
```

Promote internal → closed → production in the Play Console, and submit the TestFlight build for App Review. First reviews take 1–3 days on Apple and a few hours to a few days on Google. Version numbers go up automatically.

## Fixes after release

JavaScript-only fixes go out without a store review:

```bash
npx eas-cli update --channel production --message "Fix cart total rounding"
```

Installed apps pick it up on the next launch. Anything that changes native code, permissions or the Expo SDK needs a new store build with a higher version (`version` in `app.config.ts`).
