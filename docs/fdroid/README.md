# CyberJuke on F-Droid

CyberJuke is [on F-Droid](https://f-droid.org/packages/io.github.iamandelib.cyberjuke): accepted on 25 December 2026 ([fdroiddata !51856](https://gitlab.com/fdroid/fdroiddata/-/merge_requests/51856)), live since 28 December with 1.8.8.

F-Droid builds from [its own copy of the recipe](https://gitlab.com/fdroid/fdroiddata/-/blob/master/metadata/io.github.iamandelib.cyberjuke.yml), and its bot adds each new version there. [`io.github.iamandelib.cyberjuke.yml`](io.github.iamandelib.cyberjuke.yml) is the reference copy, as accepted (1.8.6): the versions in it don't need updating, but the workflows read the signing key and the app's details from it. It is modelled on Voyager's Capacitor recipe: on the buildserver's default JDK (21), F-Droid installs Debian's `nodejs` and `npm` (from forky, at the F-Droid reviewers' request), builds the web app, runs `cap sync`, then builds `android/app` with Gradle. GitHub's workflows build with Node 24.24.0; the reproducible check below proves Debian's Node gives the same APK. `Binaries` and `AllowedAPKSigningKeys` let F-Droid ship the GitHub-signed APK when its own build matches it.

The store listing (title, descriptions, icon, feature graphic, screenshots, per-version changelogs) comes from [`fastlane/metadata/android/en-US/`](../../fastlane/metadata/android/en-US) in this repository. F-Droid reads it from the tagged commit, so nothing about the listing goes in the recipe.

## Each release

1. **Publish it** with the Release workflow (Actions → Release). It tags the commit `v<version>`, with a matching `fastlane/.../changelogs/<versionCode>.txt`.
2. **Check the build is reproducible:** run **Actions → Reproducible build check** on the tag twice, as it is and with `debian_node: forky` (the Node.js the recipe installs). It rebuilds the tag unsigned, as F-Droid does, and compares it with the signed APK. To do the same by hand:
   ```bash
   git clone https://github.com/IamAndelib/CyberJuke && cd CyberJuke && git checkout v<version>
   npm ci --ignore-scripts && npm run build && npx cap sync android --deployment
   cd android && ./gradlew assembleRelease
   pipx run apksigcopier==1.1.1 compare CyberJuke-<version>.apk --unsigned app/build/outputs/apk/release/*.apk
   ```
   `apksigcopier` calls `apksigner`, so put the SDK build-tools on `PATH` first; `diffoscope` shows what differs. Use a JDK 21 (CI uses Temurin; the F-Droid buildserver uses Debian's OpenJDK, which the check doesn't cover).

Nothing goes to F-Droid by hand: its bot notices the tag, F-Droid builds it, and publishes the GitHub-signed APK, within a few days, once its build matches. If it doesn't match, F-Droid skips that version.

Keep the release signing key safe: F-Droid users can only update with APKs signed by the key in `AllowedAPKSigningKeys` (the release certificate's SHA-256).

## Changing the recipe

New build steps, another Node.js or JDK, categories or anti-features need a merge request to fdroiddata. Change the copy here too, and lint it, if you have `fdroidserver`, in an fdroiddata checkout:

```bash
cp docs/fdroid/io.github.iamandelib.cyberjuke.yml ../fdroiddata/metadata/
cd ../fdroiddata
fdroid readmeta && fdroid rewritemeta io.github.iamandelib.cyberjuke && fdroid lint io.github.iamandelib.cyberjuke
fdroid build -v -l io.github.iamandelib.cyberjuke   # needs the Android SDK
```

## Things F-Droid's scanner checks that are already handled

- The app's own update check (Settings → Updates, github.com's latest-release page) never runs when F-Droid or another F-Droid client installed the app (detected from the installer package); those installs update through F-Droid.
- No Google Play Services, Firebase SDK or `google-services` plugin (Cyberspace's API is plain HTTPS).
- No dependency-metadata block in the APK (`dependenciesInfo` is off in `android/app/build.gradle`).
- No prebuilt binaries in the repository besides the official Gradle wrapper JAR (its checksum is validated in CI).
- The version is literal in `android/app/build.gradle` (`versionCode`/`versionName`), so `AutoUpdateMode: Version` can pick up new tags.
